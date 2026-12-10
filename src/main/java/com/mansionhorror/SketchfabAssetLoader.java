package com.mansionhorror;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.jme3.asset.AssetManager;
import com.jme3.asset.plugins.FileLocator;
import com.jme3.scene.Spatial;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Automated Sketchfab (Data API v3) asset pipeline.
 *
 * <p>On start-up the loader asynchronously searches Sketchfab for the models
 * needed by the game, downloads and extracts the glTF/GLB archives into a local
 * cache and remembers the model file of every {@link Role}. The render thread
 * later asks {@link #loadSpatial(Role, AssetManager)} for a jME {@link Spatial};
 * if anything at all goes wrong (missing token, HTTP error, rate limit, offline
 * machine, corrupt archive, unsupported glTF) the method simply returns
 * {@code null} and the caller builds a high quality procedural equivalent.</p>
 *
 * <p>The pipeline is deliberately defensive: it never throws, it has a hard
 * time budget and it always terminates, so the game starts in any case.</p>
 */
public final class SketchfabAssetLoader {

    /** Every asset the game would like to obtain from Sketchfab. */
    public enum Role {
        STALKER("stalker", new String[]{"creepy monster", "horror creature", "shadow demon"}, 2.25f),
        WARDROBE("wardrobe", new String[]{"antique wardrobe"}, 2.15f),
        TABLE("table", new String[]{"victorian table"}, 0.90f),
        BED("bed", new String[]{"old bed"}, 1.10f),
        CHANDELIER("chandelier", new String[]{"vintage chandelier"}, 1.50f),
        DOOR("door", new String[]{"wooden door"}, 2.40f),
        KEY("key", new String[]{"antique key"}, 0.24f),
        FLASHLIGHT("flashlight", new String[]{"vintage flashlight"}, 0.30f),
        BATTERY("battery", new String[]{"old battery"}, 0.20f);

        public final String folder;
        public final String[] keywords;
        public final float targetHeight;

        Role(String folder, String[] keywords, float targetHeight) {
            this.folder = folder;
            this.keywords = keywords;
            this.targetHeight = targetHeight;
        }
    }

    private static final String API_SEARCH = "https://api.sketchfab.com/v3/search";
    private static final String API_DOWNLOAD = "https://api.sketchfab.com/v3/models/%s/download";

    private final GameConfig config;
    private final Path cacheRoot;
    private final Map<Role, Path> resolved = new EnumMap<>(Role.class);
    private final Set<String> registeredLocators = ConcurrentHashMap.newKeySet();
    private final Set<Role> failedRoles = ConcurrentHashMap.newKeySet();
    private final ExecutorService executor = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "sketchfab-pipeline");
        thread.setDaemon(true);
        return thread;
    });
    private final AtomicBoolean started = new AtomicBoolean(false);

    private volatile boolean finished;
    private volatile boolean online;
    private volatile String status = "Initialising asset pipeline...";
    private volatile int progress;
    private HttpClient http;

    public SketchfabAssetLoader(GameConfig config) {
        this.config = config;
        this.cacheRoot = config.sketchfabCacheDir();
        scanCache();
    }

    // ------------------------------------------------------------- public API

    /** Starts the background download (idempotent). */
    public void prepareAsync() {
        if (!started.compareAndSet(false, true)) {
            return;
        }
        if (!config.sketchfabEnabled()) {
            finish("Sketchfab pipeline disabled - procedural PBR assets only", false);
            return;
        }
        if (!config.hasSketchfabToken()) {
            finish("No Sketchfab API token - procedural PBR assets only", false);
            return;
        }
        executor.submit(this::runPipeline);
    }

    /** Blocking variant used by {@code --prefetch} (CLI / Gradle pre-build). */
    public void prefetchBlocking() {
        prepareAsync();
        long deadline = System.currentTimeMillis() + config.sketchfabTimeoutMs() + 15_000L;
        while (!finished && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(250);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                break;
            }
            System.out.println("[sketchfab] " + progress + "% " + status);
        }
        executor.shutdown();
        try {
            executor.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }

    public boolean isFinished() {
        return finished;
    }

    public boolean isOnline() {
        return online;
    }

    public int progress() {
        return progress;
    }

    public String status() {
        return status;
    }

    public boolean hasRole(Role role) {
        return resolved.containsKey(role);
    }

    public Path modelFile(Role role) {
        return resolved.get(role);
    }

    public String summary() {
        int count = resolved.size();
        return count == 0
                ? "procedural assets"
                : count + "/" + Role.values().length + " Sketchfab models";
    }

    /**
     * Loads the cached glTF/GLB for a role on the render thread.
     *
     * @return the loaded spatial (owned by the caller) or {@code null} when the
     *         role has no usable online model
     */
    public Spatial loadSpatial(Role role, AssetManager assetManager) {
        Path model = resolved.get(role);
        if (model == null || !Files.isReadable(model)) {
            return null;
        }
        try {
            // Sketchfab archives frequently contain a generic name such as
            // "scene.gltf", and the asset manager resolves names across *all*
            // registered roots. Giving every role its own copied file name keeps
            // the nine models from shadowing each other.
            Path unique = ensureUniqueCopy(role, model);
            Path directory = unique.getParent().toAbsolutePath();
            if (registeredLocators.add(directory.toString())) {
                assetManager.registerLocator(directory.toString(), FileLocator.class);
            }
            Spatial spatial = assetManager.loadModel(unique.getFileName().toString());
            if (spatial == null) {
                throw new IOException("loader returned null");
            }
            return spatial;
        } catch (Throwable t) {
            failedRoles.add(role);
            resolved.remove(role);
            System.err.println("[sketchfab] failed to load " + role + " model: " + t);
            return null;
        }
    }

    /**
     * Copies a downloaded model next to itself under a role specific name so the
     * asset manager can never resolve two roles to the same file. Relative
     * texture/buffer references inside the glTF keep working because the copy
     * stays in the original directory.
     */
    private Path ensureUniqueCopy(Role role, Path model) throws IOException {
        String fileName = model.getFileName().toString();
        String lower = fileName.toLowerCase(Locale.ROOT);
        String extension = lower.endsWith(".glb") ? ".glb" : ".gltf";
        String prefix = "mh-" + role.folder.toLowerCase(Locale.ROOT).replace(' ', '-');
        Path target = model.resolveSibling(prefix + extension);
        if (target.equals(model)) {
            return model;
        }
        if (!Files.isRegularFile(target)) {
            Files.copy(model, target, StandardCopyOption.REPLACE_EXISTING);
        }
        return target;
    }

    public void shutdown() {
        executor.shutdownNow();
    }

    // --------------------------------------------------------------- pipeline

    private void runPipeline() {
        long deadline = System.currentTimeMillis() + config.sketchfabTimeoutMs();
        try {
            http = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(6))
                    .followRedirects(HttpClient.Redirect.NORMAL)
                    .build();

            Role[] roles = Role.values();
            int index = 0;
            for (Role role : roles) {
                index++;
                if (System.currentTimeMillis() > deadline) {
                    finish("Time budget reached - procedural assets for the remaining props", true);
                    return;
                }
                if (resolved.containsKey(role)) {
                    progress = Math.round(index * 100f / roles.length);
                    status = "Cached: " + role.folder;
                    continue;
                }
                status = "Searching Sketchfab: " + role.keywords[0];
                progress = Math.round((index - 1) * 100f / roles.length);
                try {
                    Path downloaded = fetchRole(role, deadline);
                    if (downloaded != null) {
                        resolved.put(role, downloaded);
                        online = true;
                    } else {
                        failedRoles.add(role);
                    }
                } catch (RateLimitedException rle) {
                    finish("Sketchfab rate limit hit - procedural assets", true);
                    return;
                } catch (Exception ex) {
                    failedRoles.add(role);
                    System.err.println("[sketchfab] " + role.folder + ": " + ex.getMessage());
                }
                sleepQuietly(320);
            }
            finish(online
                    ? "Sketchfab models ready (" + resolved.size() + "/" + roles.length + ")"
                    : "Sketchfab unavailable - procedural PBR assets", online);
        } catch (Throwable t) {
            finish("Asset pipeline error (" + t.getClass().getSimpleName() + ") - procedural assets", false);
        } finally {
            progress = 100;
            executor.shutdown();
        }
    }

    private Path fetchRole(Role role, long deadline) throws IOException, InterruptedException, RateLimitedException {
        List<Candidate> candidates = search(role);
        for (Candidate candidate : candidates) {
            if (System.currentTimeMillis() > deadline) {
                return null;
            }
            status = "Downloading " + candidate.name;
            try {
                Path model = download(candidate, role);
                if (model != null) {
                    return model;
                }
            } catch (RateLimitedException rle) {
                throw rle;
            } catch (Exception ex) {
                System.err.println("[sketchfab] " + role.folder + "/" + candidate.name + ": " + ex.getMessage());
            }
            sleepQuietly(250);
        }
        return null;
    }

    private List<Candidate> search(Role role) throws IOException, InterruptedException, RateLimitedException {
        List<Candidate> results = new ArrayList<>();
        for (String keyword : role.keywords) {
            String url = API_SEARCH
                    + "?type=models&downloadable=true&sort_by=-likeCount&count="
                    + config.sketchfabResultsPerQuery()
                    + "&q=" + URLEncoder.encode(keyword, StandardCharsets.UTF_8);
            JsonObject json = getJson(url);
            JsonArray array = json.getAsJsonArray("results");
            if (array == null) {
                continue;
            }
            for (JsonElement element : array) {
                JsonObject model = element.getAsJsonObject();
                String uid = optString(model, "uid");
                String name = optString(model, "name");
                if (uid == null) {
                    continue;
                }
                results.add(new Candidate(uid, name == null ? uid : name));
            }
            if (!results.isEmpty()) {
                break;
            }
            sleepQuietly(250);
        }
        return results;
    }

    private Path download(Candidate candidate, Role role) throws IOException, InterruptedException, RateLimitedException {
        String endpoint = String.format(Locale.ROOT, API_DOWNLOAD, candidate.uid);
        JsonObject json = getJson(endpoint);
        String archiveUrl = firstUrl(json, "glb", "gltf", "source");
        if (archiveUrl == null) {
            return null;
        }

        Path roleDir = cacheRoot.resolve(role.folder);
        Files.createDirectories(roleDir);
        Path extractDir = roleDir.resolve("models-" + candidate.uid);
        deleteRecursively(extractDir);
        Files.createDirectories(extractDir);
        Path tempZip = Files.createTempFile(roleDir, "download-", ".zip");
        try {
            downloadFile(archiveUrl, tempZip);
            extractZip(tempZip, extractDir);
        } catch (IOException | InterruptedException | RateLimitedException ex) {
            deleteRecursively(extractDir);
            throw ex;
        } finally {
            Files.deleteIfExists(tempZip);
        }

        Path model = findModelFile(extractDir);
        if (model == null) {
            return null;
        }
        Path relative = roleDir.relativize(model);
        Files.writeString(roleDir.resolve("model.path"), relative.toString().replace('\\', '/'), StandardCharsets.UTF_8);
        Files.writeString(roleDir.resolve("model.meta"), "uid=" + candidate.uid + System.lineSeparator()
                + "name=" + candidate.name + System.lineSeparator()
                + "role=" + role.folder + System.lineSeparator()
                + "source=https://sketchfab.com/models/" + candidate.uid + System.lineSeparator(), StandardCharsets.UTF_8);
        online = true;
        return model;
    }

    private String firstUrl(JsonObject json, String... keys) {
        for (String key : keys) {
            JsonElement element = json.get(key);
            if (element != null && element.isJsonObject()) {
                JsonObject object = element.getAsJsonObject();
                JsonElement url = object.get("url");
                if (url != null && !url.isJsonNull()) {
                    return url.getAsString();
                }
            }
        }
        return null;
    }

    private void extractZip(Path zipFile, Path targetDir) throws IOException {
        String root = targetDir.toAbsolutePath().normalize().toString();
        try (ZipFile zip = new ZipFile(zipFile.toFile())) {
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory()) {
                    continue;
                }
                String name = entry.getName().replace('\\', '/');
                Path out = targetDir.resolve(name).normalize();
                if (!out.toAbsolutePath().startsWith(root)) {
                    continue; // zip-slip protection
                }
                Files.createDirectories(out.getParent());
                try (InputStream in = zip.getInputStream(entry)) {
                    Files.copy(in, out, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
    }

    private Path findModelFile(Path dir) throws IOException {
        List<Path> gltf = new ArrayList<>();
        List<Path> glb = new ArrayList<>();
        try (var stream = Files.walk(dir, 6)) {
            stream.filter(Files::isRegularFile).forEach(path -> {
                String name = path.getFileName().toString().toLowerCase(Locale.ROOT);
                if (name.endsWith(".glb")) {
                    glb.add(path);
                } else if (name.endsWith(".gltf")) {
                    gltf.add(path);
                }
            });
        }
        if (!glb.isEmpty()) {
            return glb.get(0);
        }
        return gltf.isEmpty() ? null : gltf.get(0);
    }

    // ------------------------------------------------------------------- HTTP

    private JsonObject getJson(String url) throws IOException, InterruptedException, RateLimitedException {
        HttpResponse<String> response = send(url, HttpResponse.BodyHandlers.ofString());
        return JsonParser.parseString(response.body()).getAsJsonObject();
    }

    private void downloadFile(String url, Path destination) throws IOException, InterruptedException, RateLimitedException {
        send(url, HttpResponse.BodyHandlers.ofFile(destination,
                java.nio.file.StandardOpenOption.CREATE,
                java.nio.file.StandardOpenOption.WRITE,
                java.nio.file.StandardOpenOption.TRUNCATE_EXISTING));
    }

    private static void deleteRecursively(Path path) {
        if (path == null || !Files.exists(path)) {
            return;
        }
        try (var stream = Files.walk(path)) {
            stream.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {
                    // best effort cleanup
                }
            });
        } catch (IOException ignored) {
            // best effort cleanup
        }
    }

    private <T> HttpResponse<T> send(String url, HttpResponse.BodyHandler<T> handler)
            throws IOException, InterruptedException, RateLimitedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(20))
                .header("Authorization", "Token " + config.sketchfabToken())
                .header("Accept", "application/json")
                .header("User-Agent", "MansionHorror/1.0 (jMonkeyEngine)")
                .GET()
                .build();
        HttpResponse<T> response = http.send(request, handler);
        int code = response.statusCode();
        if (code == 429) {
            throw new RateLimitedException();
        }
        if (code == 401 || code == 403) {
            throw new IOException("invalid Sketchfab token (HTTP " + code + ")");
        }
        if (code < 200 || code >= 300) {
            throw new IOException("HTTP " + code + " for " + url);
        }
        return response;
    }

    // ------------------------------------------------------------------ cache

    private void scanCache() {
        for (Role role : Role.values()) {
            Path roleDir = cacheRoot.resolve(role.folder);
            Path indexPath = roleDir.resolve("model.path");
            if (!Files.isReadable(indexPath)) {
                continue;
            }
            try {
                String relative = Files.readString(indexPath, StandardCharsets.UTF_8).trim();
                if (relative.isEmpty()) {
                    continue;
                }
                Path model = roleDir.resolve(relative).normalize();
                if (Files.isReadable(model)) {
                    resolved.put(role, model);
                }
            } catch (IOException ex) {
                System.err.println("[sketchfab] ignoring corrupt cache for " + role.folder);
            }
        }
        if (!resolved.isEmpty()) {
            online = true;
        }
    }

    private void finish(String message, boolean onlineAssets) {
        status = message;
        online = onlineAssets;
        progress = 100;
        finished = true;
        System.out.println("[sketchfab] " + message);
    }

    private static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }

    private static String optString(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element == null || element.isJsonNull() ? null : element.getAsString();
    }

    @Override
    public String toString() {
        return "SketchfabAssetLoader[online=" + online + ", resolved=" + resolved.size()
                + ", failed=" + failedRoles.size() + ", finished=" + finished + "]";
    }

    private record Candidate(String uid, String name) {
    }

    /** Internal signal: Sketchfab answered with HTTP 429. */
    private static final class RateLimitedException extends Exception {
        RateLimitedException() {
            super("rate limited");
        }
    }
}
