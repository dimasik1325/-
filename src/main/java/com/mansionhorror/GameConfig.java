package com.mansionhorror;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Locale;
import java.util.Properties;

/**
 * Immutable snapshot of the runtime configuration.
 *
 * <p>Values are resolved in this order:</p>
 * <ol>
 *   <li>environment variables (only {@code SKETCHFAB_API_TOKEN} is read from
 *       the environment, as required by the asset pipeline contract),</li>
 *   <li>{@code config.properties} located next to the jar / working directory,</li>
 *   <li>hard coded defaults.</li>
 * </ol>
 *
 * <p>Nothing here is mandatory: the game always starts, even with a completely
 * missing configuration file.</p>
 */
public final class GameConfig {

    /** Environment variable that overrides the token stored in the properties file. */
    public static final String ENV_SKETCHFAB_TOKEN = "SKETCHFAB_API_TOKEN";

    private final Properties properties = new Properties();
    private final Path configFile;
    private final String sketchfabToken;

    private GameConfig(Path configFile) {
        this.configFile = configFile;
        if (configFile != null) {
            try (InputStream in = Files.newInputStream(configFile)) {
                properties.load(in);
            } catch (IOException | RuntimeException ex) {
                System.err.println("[config] could not read " + configFile + ": " + ex.getMessage());
            }
        }
        this.sketchfabToken = resolveToken();
    }

    /**
     * Loads the configuration from the first readable {@code config.properties}.
     *
     * @return a never-null configuration
     */
    public static GameConfig load() {
        return new GameConfig(findConfigFile());
    }

    private static Path findConfigFile() {
        String override = System.getProperty("mansion.config");
        if (override != null && !override.isBlank()) {
            Path p = Paths.get(override).toAbsolutePath();
            if (Files.isReadable(p)) {
                return p;
            }
        }
        Path[] candidates = new Path[]{
                Paths.get("config.properties"),
                jarDirectory().resolve("config.properties"),
                Paths.get(System.getProperty("user.home", "."), ".mansionhorror", "config.properties")
        };
        for (Path candidate : candidates) {
            if (Files.isReadable(candidate)) {
                return candidate.toAbsolutePath();
            }
        }
        return null;
    }

    private static Path jarDirectory() {
        try {
            Path location = Paths.get(GameConfig.class.getProtectionDomain()
                    .getCodeSource().getLocation().toURI());
            if (Files.isDirectory(location)) {
                return location;
            }
            Path parent = location.getParent();
            return parent != null ? parent : Paths.get(".");
        } catch (Exception ex) {
            return Paths.get(".");
        }
    }

    private String resolveToken() {
        String env = System.getenv(ENV_SKETCHFAB_TOKEN);
        if (env != null && !env.isBlank()) {
            return env.trim();
        }
        String prop = properties.getProperty("sketchfab.api.token", "").trim();
        return prop.isEmpty() ? null : prop;
    }

    public String raw(String key, String fallback) {
        String value = properties.getProperty(key);
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    public int integer(String key, int fallback) {
        try {
            return Integer.parseInt(raw(key, Integer.toString(fallback)));
        } catch (NumberFormatException ex) {
            return fallback;
        }
    }

    public float decimal(String key, float fallback) {
        try {
            return Float.parseFloat(raw(key, Float.toString(fallback)).replace(',', '.'));
        } catch (NumberFormatException ex) {
            return fallback;
        }
    }

    public boolean bool(String key, boolean fallback) {
        String value = raw(key, Boolean.toString(fallback)).toLowerCase(Locale.ROOT);
        return value.equals("true") || value.equals("yes") || value.equals("1") || value.equals("on");
    }

    // ------------------------------------------------------------------ API

    /** @return the Sketchfab API token, or {@code null} when none was supplied. */
    public String sketchfabToken() {
        return sketchfabToken;
    }

    public boolean hasSketchfabToken() {
        return sketchfabToken != null && !sketchfabToken.isBlank();
    }

    public boolean sketchfabEnabled() {
        return bool("sketchfab.enabled", true);
    }

    public long sketchfabTimeoutMs() {
        return Math.max(2_000L, integer("sketchfab.timeout.ms", 25_000));
    }

    public int sketchfabResultsPerQuery() {
        return Math.max(1, Math.min(24, integer("sketchfab.results.per.query", 8)));
    }

    public Path sketchfabCacheDir() {
        return Paths.get(raw("sketchfab.cache.dir", "assets_cache/sketchfab")).toAbsolutePath();
    }

    public int windowWidth() {
        return Math.max(800, integer("window.width", 1600));
    }

    public int windowHeight() {
        return Math.max(600, integer("window.height", 900));
    }

    public boolean fullscreen() {
        return bool("window.fullscreen", false);
    }

    public boolean vsync() {
        return bool("window.vsync", true);
    }

    public float masterVolume() {
        return Math.max(0f, Math.min(1f, decimal("audio.master.volume", 0.85f)));
    }

    /** @return 0 = low, 1 = normal, 2 = high. */
    public int quality() {
        return Math.max(0, Math.min(2, integer("graphics.quality", 1)));
    }

    public Path configFile() {
        return configFile;
    }

    @Override
    public String toString() {
        return "GameConfig[file=" + (configFile == null ? "<defaults>" : configFile)
                + ", sketchfab=" + (hasSketchfabToken() && sketchfabEnabled() ? "enabled" : "offline")
                + ", resolution=" + windowWidth() + "x" + windowHeight() + "]";
    }
}
