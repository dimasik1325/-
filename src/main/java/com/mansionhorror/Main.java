package com.mansionhorror;

import com.jme3.app.SimpleApplication;
import com.jme3.asset.AssetManager;
import com.jme3.bullet.BulletAppState;
import com.jme3.bullet.PhysicsSpace;
import com.jme3.effect.ParticleEmitter;
import com.jme3.input.KeyInput;
import com.jme3.input.controls.ActionListener;
import com.jme3.input.controls.KeyTrigger;
import com.jme3.light.AmbientLight;
import com.jme3.light.LightList;
import com.jme3.math.ColorRGBA;
import com.jme3.math.Vector3f;
import com.jme3.scene.Node;
import com.jme3.system.AppSettings;
import com.jme3.system.JmeSystem;
import com.jme3.system.NativeLibraryLoader;

import java.util.List;

import com.mansionhorror.gfx.ParticleFactory;
import com.mansionhorror.gfx.PostFX;
import com.mansionhorror.world.Mansion;
import com.mansionhorror.world.MansionBuilder;
import com.mansionhorror.world.MaterialLibrary;
import com.mansionhorror.world.ProceduralMeshes;
import com.mansionhorror.world.ProceduralTextures;
import com.mansionhorror.world.Door;
import com.mansionhorror.world.ExitDoor;
import com.mansionhorror.world.HideSpot;
import com.mansionhorror.world.Interactable;
import com.mansionhorror.world.NavGraph;
import com.mansionhorror.world.PickupItem;
import com.mansionhorror.world.WorldContext;

/**
 * Application entry point.
 *
 * <p>Owns the boot sequence (loading screen, procedural asset synthesis, optional
 * Sketchfab prefetch), the frame loop and the transitions between playing,
 * pausing, dying and winning.</p>
 *
 * <p>Run {@code java -jar MansionHorror-all.jar --prefetch} to populate the
 * Sketchfab cache without starting a window.</p>
 */
public final class Main extends SimpleApplication implements ActionListener {

    private enum State {
        BOOT,
        PLAYING,
        PAUSED,
        DYING,
        DEAD,
        WINNING,
        WON
    }

    private static final String INPUT_PAUSE = "Game.Pause";
    private static final String INPUT_RESTART = "Game.Restart";
    private static final String INPUT_QUIT = "Game.Quit";

    private static final float MODEL_WAIT_SECONDS = 32f;
    private static final int MAX_DUST_EMITTERS = 14;

    // ------------------------------------------------------------- services
    private GameConfig config;
    private ProceduralTextures textures;
    private MaterialLibrary materials;
    private ProceduralMeshes meshes;
    private ProceduralAudio audio;
    private SketchfabAssetLoader loader;
    private ModelLibrary models;
    private ParticleFactory particles;

    private BulletAppState bullet;
    private WorldContext context;
    private Mansion mansion;
    private PlayerController player;
    private StalkerAI stalker;
    private HorrorHUD hud;
    private PostFX postFX;

    private Node worldRoot;
    private Node audioRoot;

    // ---------------------------------------------------------------- state
    private State state = State.BOOT;
    private int bootStep;
    private float bootTimer;
    private float stateTimer;
    private String configuredTokenState = "";

    // ===================================================================
    //  entry point
    // ===================================================================

    public static void main(String[] args) {
        boolean prefetch = false;
        for (String arg : args) {
            if ("--prefetch".equalsIgnoreCase(arg) || "-p".equalsIgnoreCase(arg)) {
                prefetch = true;
            }
        }

        boolean selfTest = false;
        for (String arg : args) {
            if ("--selftest".equalsIgnoreCase(arg)) {
                selfTest = true;
            }
        }

        GameConfig config = GameConfig.load();
        if (selfTest) {
            System.exit(runSelfTest(config));
        }
        if (prefetch) {
            System.out.println("[startup] prefetching Sketchfab models...");
            System.out.println("[startup] " + config);
            SketchfabAssetLoader loader = new SketchfabAssetLoader(config);
            loader.prefetchBlocking();
            System.out.println("[startup] " + loader.summary());
            loader.shutdown();
            return;
        }

        Main app = new Main();
        AppSettings settings = new AppSettings(true);
        settings.setTitle("Mansion Horror");
        settings.setResolution(config.windowWidth(), config.windowHeight());
        settings.setFullscreen(config.fullscreen());
        settings.setVSync(config.vsync());
        settings.setResizable(false);
        settings.setSamples(config.quality() >= 2 ? 4 : 0);
        settings.setGammaCorrection(true);
        app.setSettings(settings);
        app.setShowSettings(false);
        app.setPauseOnLostFocus(true);
        app.start();
    }

    // ===================================================================
    //  init
    // ===================================================================

    @Override
    public void simpleInitApp() {
        ensureBulletNatives();
        // Reset every piece of per-session state so a restart behaves like a launch.
        state = State.BOOT;
        bootStep = 0;
        bootTimer = 0f;
        stateTimer = 0f;
        context = null;
        mansion = null;
        player = null;
        stalker = null;

        config = GameConfig.load();
        configuredTokenState = config.sketchfabEnabled()
                ? (config.hasSketchfabToken() ? "Sketchfab token found" : "no Sketchfab token")
                : "Sketchfab disabled in config";

        setDisplayFps(false);
        setDisplayStatView(false);

        flyCam.setEnabled(false);
        flyCam.setDragToRotate(false);
        inputManager.setCursorVisible(false);

        viewPort.setBackgroundColor(new ColorRGBA(0.008f, 0.010f, 0.016f, 1f));
        cam.setFrustumPerspective(72f, (float) cam.getWidth() / (float) cam.getHeight(), 0.045f, 160f);

        // The stock Escape mapping quits instantly; the game manages its own keys.
        if (inputManager.hasMapping(INPUT_MAPPING_EXIT)) {
            inputManager.deleteMapping(INPUT_MAPPING_EXIT);
        }
        inputManager.addMapping(INPUT_PAUSE, new KeyTrigger(KeyInput.KEY_ESCAPE));
        inputManager.addMapping(INPUT_RESTART, new KeyTrigger(KeyInput.KEY_R));
        inputManager.addMapping(INPUT_QUIT, new KeyTrigger(KeyInput.KEY_Q));
        inputManager.addListener(this, INPUT_PAUSE, INPUT_RESTART, INPUT_QUIT);

        // Procedural content that never changes between sessions.
        textures = new ProceduralTextures();
        materials = new MaterialLibrary(assetManager, textures);
        meshes = new ProceduralMeshes(materials);
        particles = new ParticleFactory(assetManager, materials);

        loader = new SketchfabAssetLoader(config);
        models = new ModelLibrary(loader, assetManager);
        loader.prepareAsync();

        audioRoot = new Node("audio-root");
        rootNode.attachChild(audioRoot);
        audio = new ProceduralAudio(assetManager, audioRoot, config.masterVolume());

        attachPhysics();
        buildHud();
        installPostFx();

        hud.showLoading("preparing the house  -  " + configuredTokenState, 0.05f);
    }

    private void attachPhysics() {
        bullet = new BulletAppState();
        bullet.setThreadingType(BulletAppState.ThreadingType.SEQUENTIAL);
        bullet.setDebugEnabled(false);
        stateManager.attach(bullet);
        bullet.getPhysicsSpace().setGravity(new Vector3f(0f, -9.81f, 0f));
        bullet.getPhysicsSpace().setAccuracy(1f / 60f);
    }

    private void buildHud() {
        guiNode.detachAllChildren();
        hud = new HorrorHUD(assetManager, guiNode, guiFont, cam.getWidth(), cam.getHeight(), textures);
        hud.build();
        hud.setPlaying(false);
    }

    private void installPostFx() {
        postFX = new PostFX(assetManager, viewPort, cam, config.quality());
        postFX.install();
    }

    // ===================================================================
    //  boot sequence
    // ===================================================================

    private void advanceBoot(float tpf) {
        bootTimer += tpf;
        switch (bootStep) {
            case 0 -> {
                hud.showLoading("synthesising the soundscape...", 0.10f);
                audio.generateAll();
                bootStep = 1;
                bootTimer = 0f;
            }
            case 1 -> {
                float progress = Math.min(0.55f, 0.12f + 0.43f * (loader.progress() / 100f));
                hud.showLoading(loader.status(), progress);
                if (loader.isFinished() || bootTimer > MODEL_WAIT_SECONDS) {
                    bootStep = 2;
                    bootTimer = 0f;
                }
            }
            case 2 -> {
                hud.showLoading("raising the walls...  (" + loader.summary() + ")", 0.66f);
                buildWorld();
                bootStep = 3;
                bootTimer = 0f;
            }
            case 3 -> {
                hud.showLoading("waking what lives here...", 0.88f);
                buildActors();
                bootStep = 4;
                bootTimer = 0f;
            }
            default -> {
                hud.showLoading("ready", 1f);
                finishBoot();
            }
        }
    }

    private void buildWorld() {
        worldRoot = new Node("mansion-root");
        rootNode.attachChild(worldRoot);

        WorldContext.NoiseListener listener = (position, loudness) -> {
            if (stalker != null) {
                stalker.onNoise(position, loudness);
            }
        };
        context = new WorldContext(assetManager, bullet.getPhysicsSpace(), materials, meshes,
                audio, models, listener, worldRoot);

        mansion = new MansionBuilder(context).build();
        postFX.bindMoon(mansion.moonLight);

        spawnDust();
        addFillLight();
    }

    private void spawnDust() {
        List<Vector3f> anchors = mansion.dustAnchors;
        int count = Math.min(MAX_DUST_EMITTERS, anchors.size());
        for (int i = 0; i < count; i++) {
            ColorRGBA tint = (i % 3 == 0)
                    ? new ColorRGBA(1f, 0.96f, 0.86f, 1f)
                    : new ColorRGBA(0.78f, 0.84f, 1f, 1f);
            ParticleEmitter dust = particles.dust("dust-" + i, 3.6f, tint);
            dust.setLocalTranslation(anchors.get(i));
            dust.setParticlesPerSec(7f);
            rootNode.attachChild(dust);
        }
    }

    /** A whisper of blue fill so pitch-black corners still read as rooms. */
    private void addFillLight() {
        AmbientLight fill = new AmbientLight();
        fill.setColor(new ColorRGBA(0.055f, 0.062f, 0.085f, 1f));
        rootNode.addLight(fill);
    }

    private void buildActors() {
        player = new PlayerController(this, context, mansion, hud, postFX);
        player.build(mansion.playerSpawn);

        stalker = new StalkerAI(this, context, mansion, player, postFX);
        stalker.build(mansion.stalkerSpawn);
    }

    private void finishBoot() {
        audio.startAmbient();
        hud.hideLoading();
        hud.setPlaying(true);
        hud.setObjective("find the four ritual keys");
        hud.showMessage("The door seals behind you. Four locks, four keys.", 5f);
        state = State.PLAYING;
        stateTimer = 0f;
    }

    // ===================================================================
    //  frame
    // ===================================================================

    @Override
    public void simpleUpdate(float tpf) {
        if (hud == null) {
            return;
        }
        float frame = Math.min(0.05f, Math.max(0.001f, tpf));

        switch (state) {
            case BOOT -> advanceBoot(frame);
            case PLAYING, DYING, WINNING, DEAD, WON -> updateSession(frame);
            case PAUSED -> hud.update(frame);
            default -> {
            }
        }
    }

    private void updateSession(float tpf) {
        if (mansion != null) {
            mansion.update(tpf);
        }
        float distance = stalker != null ? stalker.distanceToPlayer() : 99f;
        if (player != null) {
            player.update(tpf, state == State.PLAYING, distance);
        }
        if (stalker != null) {
            stalker.update(tpf);
        }
        if (postFX != null) {
            postFX.update(tpf, stalker != null ? stalker.danger() : 0f, player != null ? player.damageFlash() : 0f);
        }
        hud.update(tpf);
        updateGameState(tpf);
    }

    private void updateGameState(float tpf) {
        switch (state) {
            case PLAYING -> {
                if (player.isDead()) {
                    state = State.DYING;
                    stateTimer = 0.85f;
                } else if (player.hasEscaped()) {
                    state = State.WINNING;
                    stateTimer = 1.15f;
                }
            }
            case DYING -> {
                stateTimer -= tpf;
                if (stateTimer <= 0f) {
                    state = State.DEAD;
                    hud.showGameOver(player.deathReason());
                    if (stalker != null) {
                        stalker.stop();
                    }
                    audio.stopAll();
                }
            }
            case WINNING -> {
                stateTimer -= tpf;
                if (stateTimer <= 0f) {
                    state = State.WON;
                    hud.showVictory("Four keys turned. The night air is colder than the house.\n"
                            + "You do not look back at the wardrobes.");
                    if (stalker != null) {
                        stalker.stop();
                    }
                    audio.stopAll();
                }
            }
            default -> {
            }
        }
    }

    // ===================================================================
    //  input
    // ===================================================================

    @Override
    public void onAction(String name, boolean pressed, float tpf) {
        if (!pressed) {
            return;
        }
        switch (name) {
            case INPUT_PAUSE -> handleEscape();
            case INPUT_RESTART -> {
                if (state == State.DEAD || state == State.WON) {
                    restartSession();
                }
            }
            case INPUT_QUIT -> {
                if (state == State.PAUSED || state == State.DEAD || state == State.WON) {
                    stop();
                }
            }
            default -> {
            }
        }
    }

    private void handleEscape() {
        if (state == State.PLAYING) {
            state = State.PAUSED;
            hud.showPause();
            inputManager.setCursorVisible(true);
        } else if (state == State.PAUSED) {
            state = State.PLAYING;
            hud.hidePause();
            inputManager.setCursorVisible(false);
        } else if (state == State.WON || state == State.DEAD) {
            stop();
        }
    }

    // ===================================================================
    //  restart
    // ===================================================================

    /**
     * Rebuilds the whole session while keeping the expensive, immutable content
     * (textures, materials, meshes, models and synthesised audio buffers).
     */
    private void restartSession() {
        if (player != null) {
            player.unregisterInput();
        }
        player = null;
        stalker = null;
        mansion = null;
        context = null;

        audio.stopAll();
        audioRoot.detachAllChildren();

        stateManager.detach(bullet);
        bullet = null;
        com.mansionhorror.world.Interactable.clearRegistry();

        rootNode.detachAllChildren();
        LightList lights = rootNode.getLocalLightList();
        lights.clear();

        hud.hideEndPanel();
        hud.hidePause();
        guiNode.detachAllChildren();

        postFX.cleanup();
        postFX = null;

        rootNode.attachChild(audioRoot);

        attachPhysics();
        buildHud();
        installPostFx();
        hud.showLoading("the house rearranges itself...", 0.5f);
        inputManager.setCursorVisible(false);

        bootStep = 2;
        bootTimer = 0f;
        state = State.BOOT;
        stateTimer = 0f;
    }

    // ===================================================================
    //  lifecycle
    // ===================================================================

    @Override
    public void destroy() {
        if (loader != null) {
            loader.shutdown();
        }
        if (audio != null) {
            audio.stopAll();
        }
        super.destroy();
    }

    // ------------------------------------------------------------------ misc

    public AssetManager assets() {
        return assetManager;
    }

    public GameConfig config() {
        return config;
    }

    public Mansion mansion() {
        return mansion;
    }

    public PlayerController player() {
        return player;
    }

    public StalkerAI stalker() {
        return stalker;
    }

    public HorrorHUD hud() {
        return hud;
    }

    public PostFX postFx() {
        return postFX;
    }

    public Node worldRoot() {
        return worldRoot;
    }

    private static boolean bulletNativesLoaded = false;

    /**
     * Minie hands its Bullet natives to jME's loader but never triggers it
     * (only Minie's own tests call this). Without it the first physics call
     * dies with UnsatisfiedLinkError, so the game loads the library itself.
     */
    static void ensureBulletNatives() {
        if (bulletNativesLoaded) {
            return;
        }
        try {
            // Minie logs one INFO line per rigid body, which floods the console.
            java.util.logging.Logger.getLogger("com.jme3.bullet")
                    .setLevel(java.util.logging.Level.WARNING);
            NativeLibraryLoader.loadNativeLibrary("bulletjme", true);
            bulletNativesLoaded = true;
            System.out.println("[boot] Bullet natives ready");
        } catch (Throwable t) {
            System.err.println("[boot] Bullet natives failed to load: " + t);
        }
    }

    public BulletAppState bullet() {
        return bullet;
    }

    // ===================================================================
    //  headless self test (CI): exercises everything that needs no GPU
    // ===================================================================

    /**
     * Builds the whole world without opening a window: procedural textures,
     * materials, meshes, the synthesised soundscape, the physics space, every
     * collider, all doors, pickups and the navigation graph. Used by the CI
     * pipeline to prove the game boots on a machine with no OpenGL.
     *
     * @return process exit code (0 = healthy)
     */
    private static int runSelfTest(GameConfig config) {
        System.out.println("[selftest] config: " + config);
        try {
            AssetManager manager = JmeSystem.newAssetManager(
                    Thread.currentThread().getContextClassLoader()
                            .getResource("com/jme3/asset/Desktop.cfg"));
            if (manager == null) {
                System.err.println("[selftest] FAIL: asset manager could not be created");
                return 2;
            }
            System.out.println("[selftest] asset manager ready");

            ProceduralTextures textures = new ProceduralTextures();
            MaterialLibrary materials = new MaterialLibrary(manager, textures);
            System.out.println("[selftest] textures: " + check(materials.darkWood(), materials.stone()));

            ProceduralMeshes meshes = new ProceduralMeshes(materials);
            System.out.println("[selftest] mesh library ready");

            Node audioRoot = new Node("audio-root");
            ProceduralAudio audio = new ProceduralAudio(manager, audioRoot, 0.8f);
            long audioStart = System.currentTimeMillis();
            audio.generateAll();
            System.out.println("[selftest] audio synthesised in "
                    + (System.currentTimeMillis() - audioStart) + " ms");

            SketchfabAssetLoader loader = new SketchfabAssetLoader(config);
            loader.prepareAsync();
            ModelLibrary models = new ModelLibrary(loader, manager);

            ensureBulletNatives();
            if (!bulletNativesLoaded) {
                System.err.println("[selftest] FAIL: Bullet natives unavailable");
                return 5;
            }
            PhysicsSpace space = new PhysicsSpace(PhysicsSpace.BroadphaseType.DBVT);
            space.setGravity(new Vector3f(0f, -9.81f, 0f));
            Node world = new Node("world-root");
            WorldContext context = new WorldContext(manager, space, materials, meshes, audio,
                    models, (position, loudness) -> {
                    }, world);

            long buildStart = System.currentTimeMillis();
            Mansion mansion = new MansionBuilder(context).build();
            System.out.println("[selftest] mansion built in "
                    + (System.currentTimeMillis() - buildStart) + " ms");

            int navNodes = mansion.navigation.size();
            int doorCount = mansion.doors.size();
            int hideCount = mansion.hideSpots.size();
            int pickupCount = mansion.pickups.size();
            int interactables = mansion.interactables().size();
            System.out.println("[selftest] nav nodes=" + navNodes + " doors=" + doorCount
                    + " hideSpots=" + hideCount + " pickups=" + pickupCount
                    + " interactables=" + interactables
                    + " dustAnchors=" + mansion.dustAnchors.size());

            // The graph must be fully connected or the stalker gets stuck.
            int navStart = mansion.navigation.nearest(mansion.stalkerSpawn);
            int unreachable = 0;
            for (int i = 0; i < navNodes; i++) {
                if (mansion.navigation.findPath(navStart, i).isEmpty()) {
                    unreachable++;
                }
            }
            System.out.println("[selftest] unreachable nav nodes from the stalker spawn: " + unreachable);

            // Simulate a few seconds so doors, pickups and lights all tick.
            for (int i = 0; i < 180; i++) {
                mansion.update(1f / 60f);
                space.update(1f / 60f, 4);
            }
            for (Door door : mansion.doors) {
                door.forceOpen();
            }
            for (int i = 0; i < 60; i++) {
                mansion.update(1f / 60f);
            }
            int openDoors = 0;
            for (Door door : mansion.doors) {
                if (door.isOpen()) {
                    openDoors++;
                }
            }
            System.out.println("[selftest] doors opened: " + openDoors + "/" + doorCount);

            int keyCount = 0;
            for (PickupItem pickup : mansion.pickups) {
                if (pickup.kind() == PickupItem.Kind.KEY) {
                    keyCount++;
                }
            }
            HideSpot firstSpot = mansion.hideSpots.isEmpty() ? null : mansion.hideSpots.get(0);
            System.out.println("[selftest] ritual keys placed: " + keyCount
                    + " first hide spot: " + (firstSpot == null ? "none" : firstSpot.name()));

            int colliders = space.countRigidBodies();
            System.out.println("[selftest] rigid bodies in the space: " + colliders);

            audio.startAmbient();
            audio.update(1f / 60f, 0.4f, 12f, false);
            audio.stopAll();
            loader.shutdown();

            boolean ok = keyCount == ExitDoor.REQUIRED_KEYS
                    && doorCount > 0
                    && hideCount > 0
                    && pickupCount > keyCount
                    && navNodes > 40
                    && unreachable == 0
                    && colliders > 20
                    && openDoors == doorCount;
            System.out.println(ok ? "[selftest] SELFTEST OK" : "[selftest] SELFTEST FAILED");
            return ok ? 0 : 3;
        } catch (Throwable t) {
            System.err.println("[selftest] EXCEPTION " + t.getClass().getName() + ": " + t.getMessage());
            StackTraceElement[] trace = t.getStackTrace();
            for (int i = 0; i < Math.min(8, trace.length); i++) {
                System.err.println("[selftest]   at " + trace[i]);
            }
            return 4;
        }
    }

    private static String check(Object a, Object b) {
        return (a != null && b != null) ? "ok" : "MISSING MATERIAL";
    }
}
