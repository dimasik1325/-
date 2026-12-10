package com.mansionhorror;

import com.jme3.bullet.collision.PhysicsCollisionObject;
import com.jme3.bullet.collision.PhysicsRayTestResult;
import com.jme3.bullet.control.BetterCharacterControl;
import com.jme3.input.KeyInput;
import com.jme3.input.MouseInput;
import com.jme3.input.controls.ActionListener;
import com.jme3.input.controls.AnalogListener;
import com.jme3.input.controls.KeyTrigger;
import com.jme3.input.controls.MouseAxisTrigger;
import com.jme3.light.SpotLight;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import com.mansionhorror.gfx.ParticleFactory;
import com.mansionhorror.gfx.PostFX;
import com.mansionhorror.world.HideSpot;
import com.mansionhorror.world.Interactable;
import com.mansionhorror.world.Mansion;
import com.mansionhorror.world.WorldContext;

/**
 * First-person player: kinematic character controller, mouse look, stamina based
 * sprinting, a battery powered flashlight, hiding and ray-cast interaction.
 */
public final class PlayerController implements ActionListener, AnalogListener {

    // ---------------------------------------------------------------- tuning
    private static final float WALK_SPEED = 3.05f;
    private static final float SPRINT_SPEED = 5.75f;
    private static final float CROUCH_SPEED = 1.35f;

    private static final float BODY_HEIGHT = 1.80f;
    private static final float BODY_RADIUS = 0.34f;
    private static final float EYE_STAND = 1.62f;
    private static final float EYE_CROUCH = 1.02f;

    private static final float INTERACT_RANGE = 3.1f;
    private static final float LOOK_SENSITIVITY = 2.55f;
    private static final float PITCH_LIMIT = FastMath.HALF_PI - 0.06f;

    private static final float SPRINT_DRAIN = 0.135f;
    private static final float STAMINA_REGEN = 0.105f;
    private static final float STAMINA_REGEN_CROUCH = 0.21f;
    private static final float STAMINA_REGEN_DELAY = 1.15f;

    private static final float BATTERY_DRAIN = 1f / 96f;
    private static final float BATTERY_PER_PICKUP = 0.5f;

    private static final float TORCH_RANGE = 26f;
    private static final float TORCH_OUTER = 0.61f;
    private static final float TORCH_INNER = 0.21f;

    private static final int TOTAL_KEYS = 4;

    /** Below this height the player is on the concrete of the basement. */
    private static final float STONE_FLOOR_Y = -1.1f;

    // ------------------------------------------------------------- services
    private final Main app;
    private final WorldContext context;
    private final Mansion mansion;
    private final HorrorHUD hud;
    private final PostFX postFX;
    private final ProceduralAudio audio;

    // ---------------------------------------------------------------- scene
    private Node playerNode;
    private BetterCharacterControl character;
    private SpotLight flashlight;
    private Geometry beam;

    // --------------------------------------------------------------- player
    private final Set<String> collectedKeys = new LinkedHashSet<>();
    /** Mappings currently held down; InputManager exposes no query for that. */
    private final Set<String> heldKeys = new java.util.HashSet<>();
    private final Vector3f lastPosition = new Vector3f();
    private final Vector3f walkDirection = new Vector3f();
    private final List<PhysicsRayTestResult> rayResults = new ArrayList<>();

    private float yaw;
    private float pitch;
    private float eyeHeight = EYE_STAND;
    private float stamina = 1f;
    private float battery = 1f;
    private float regenDelay;
    private float stepDistance;
    private float bobPhase;
    private float bobAmount;
    private float shake;
    private float damageFlash;
    private float torchJitter = 1f;
    private float flickerTimer;
    private boolean torchFlickerOn = true;

    private boolean inputEnabled = true;
    private boolean sprinting;
    private boolean crouching;
    private boolean exhausted;
    private boolean torchOn = true;
    private boolean hidden;
    private boolean dead;
    private boolean escaped;
    private boolean noteOpen;
    private String deathReason = "The dark took you.";

    private HideSpot hideSpot;
    private Interactable focus;
    private float stalkerDistance = 99f;

    public PlayerController(Main app, WorldContext context, Mansion mansion, HorrorHUD hud, PostFX postFX) {
        this.app = app;
        this.context = context;
        this.mansion = mansion;
        this.hud = hud;
        this.postFX = postFX;
        this.audio = context.audio;
    }

    // ===================================================================
    //  construction
    // ===================================================================

    public void build(Vector3f spawn) {
        playerNode = new Node("player");
        playerNode.setLocalTranslation(spawn);
        app.getRootNode().attachChild(playerNode);

        character = new BetterCharacterControl(BODY_RADIUS, BODY_HEIGHT, 78f);
        character.setJumpForce(new Vector3f(0f, 8.2f, 0f));
        character.setGravity(new Vector3f(0f, -24f, 0f));
        character.setDuckedFactor(0.58f);
        playerNode.addControl(character);
        context.physicsSpace.add(character);

        yaw = 0f;
        pitch = -0.03f;
        lastPosition.set(spawn);
        eyeHeight = EYE_STAND;

        buildFlashlight();
        registerInput();

        beam = createBeam();
        app.getRootNode().attachChild(beam);

        applyRotation();
    }

    private void buildFlashlight() {
        flashlight = new SpotLight();
        flashlight.setSpotRange(TORCH_RANGE);
        flashlight.setSpotOuterAngle(TORCH_OUTER);
        flashlight.setSpotInnerAngle(TORCH_INNER);
        flashlight.setColor(new ColorRGBA(1f, 0.91f, 0.76f, 1f).mult(3.4f));
        flashlight.setPosition(eyePosition());
        flashlight.setDirection(lookDirection());
        app.getRootNode().addLight(flashlight);
        postFX.bindTorch(flashlight);
    }

    private Geometry createBeam() {
        ParticleFactory factory = new ParticleFactory(app.getAssetManager(), context.materials);
        Geometry cone = factory.lightCone(7.5f, 7.5f * FastMath.tan(TORCH_OUTER), new ColorRGBA(1f, 0.92f, 0.78f, 1f));
        cone.setLocalTranslation(eyePosition());
        cone.setLocalRotation(lookRotation());
        return cone;
    }

    private void registerInput() {
        var input = app.getInputManager();
        input.addMapping("Look.Left", new MouseAxisTrigger(MouseInput.AXIS_X, true));
        input.addMapping("Look.Right", new MouseAxisTrigger(MouseInput.AXIS_X, false));
        input.addMapping("Look.Up", new MouseAxisTrigger(MouseInput.AXIS_Y, false));
        input.addMapping("Look.Down", new MouseAxisTrigger(MouseInput.AXIS_Y, true));
        input.addListener(this, "Look.Left", "Look.Right", "Look.Up", "Look.Down");

        input.addMapping("Move.Forward", new KeyTrigger(KeyInput.KEY_W));
        input.addMapping("Move.Back", new KeyTrigger(KeyInput.KEY_S));
        input.addMapping("Move.Left", new KeyTrigger(KeyInput.KEY_A));
        input.addMapping("Move.Right", new KeyTrigger(KeyInput.KEY_D));
        input.addMapping("Move.Sprint", new KeyTrigger(KeyInput.KEY_LSHIFT));
        input.addMapping("Move.Sprint2", new KeyTrigger(KeyInput.KEY_RSHIFT));
        input.addMapping("Move.Crouch", new KeyTrigger(KeyInput.KEY_LCONTROL));
        input.addMapping("Move.Crouch2", new KeyTrigger(KeyInput.KEY_RCONTROL));
        input.addMapping("Move.Jump", new KeyTrigger(KeyInput.KEY_SPACE));

        input.addMapping("Act.Interact", new KeyTrigger(KeyInput.KEY_E));
        input.addMapping("Act.Torch", new KeyTrigger(KeyInput.KEY_F));

        input.addListener(this, "Act.Interact", "Act.Torch",
                "Move.Forward", "Move.Back", "Move.Left", "Move.Right",
                "Move.Sprint", "Move.Sprint2", "Move.Crouch", "Move.Crouch2", "Move.Jump");
    }

    public void unregisterInput() {
        var input = app.getInputManager();
        String[] mappings = {
                "Look.Left", "Look.Right", "Look.Up", "Look.Down",
                "Move.Forward", "Move.Back", "Move.Left", "Move.Right",
                "Move.Sprint", "Move.Sprint2", "Move.Crouch", "Move.Crouch2", "Move.Jump",
                "Act.Interact", "Act.Torch"
        };
        for (String mapping : mappings) {
            if (input.hasMapping(mapping)) {
                input.deleteMapping(mapping);
            }
        }
        input.removeListener(this);
    }

    // ===================================================================
    //  input
    // ===================================================================

    @Override
    public void onAnalog(String name, float value, float tpf) {
        if (!inputEnabled || dead || hidden) {
            return;
        }
        float amount = value * LOOK_SENSITIVITY;
        switch (name) {
            case "Look.Left" -> yaw += amount;
            case "Look.Right" -> yaw -= amount;
            case "Look.Up" -> pitch += amount;
            case "Look.Down" -> pitch -= amount;
            default -> {
            }
        }
        pitch = FastMath.clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
        applyRotation();
    }

    @Override
    public void onAction(String name, boolean pressed, float tpf) {
        if (pressed) {
            heldKeys.add(name);
        } else {
            heldKeys.remove(name);
        }
        if (!pressed || !inputEnabled || dead) {
            return;
        }
        switch (name) {
            case "Act.Interact" -> handleInteract();
            case "Act.Torch" -> toggleTorch();
            default -> {
            }
        }
    }

    private void handleInteract() {
        if (noteOpen) {
            noteOpen = false;
            hud.closeNote();
            return;
        }
        if (hidden) {
            leaveHideSpot();
            return;
        }
        if (focus != null && focus.isAvailable()) {
            focus.interact(this);
        }
    }

    private boolean isHeld(String mapping) {
        return heldKeys.contains(mapping);
    }

    public void toggleTorch() {
        if (battery <= 0f) {
            notify("The flashlight is dead. Find a battery.");
            audio.play2D(ProceduralAudio.Sound.GATE_LOCKED, 0.35f, 1.6f);
            return;
        }
        torchOn = !torchOn;
        applyTorchState();
    }

    private void applyTorchState() {
        if (flashlight != null) {
            flashlight.setEnabled(torchOn);
        }
        if (beam != null) {
            beam.setCullHint(torchOn && !hidden ? Spatial.CullHint.Inherit : Spatial.CullHint.Always);
        }
    }

    // ===================================================================
    //  frame update
    // ===================================================================

    public void update(float tpf, boolean inputAllowed, float distanceToStalker) {
        this.inputEnabled = inputAllowed && !dead && !escaped;
        if (!this.inputEnabled) {
            heldKeys.clear();
        }
        this.stalkerDistance = distanceToStalker;

        damageFlash = Math.max(0f, damageFlash - tpf * 1.35f);
        shake = Math.max(0f, shake - tpf * 2.4f);

        if (!dead && !escaped) {
            updateMovement(tpf);
            updateStamina(tpf);
            updateTorch(tpf);
            updateInteraction(tpf);
        } else {
            character.setWalkDirection(Vector3f.ZERO);
        }

        updateCamera(tpf);
        updateAudio(tpf);
        updateHud();
    }

    private void updateMovement(float tpf) {
        if (hidden) {
            character.setWalkDirection(Vector3f.ZERO);
            return;
        }
        boolean forward = inputEnabled && isHeld("Move.Forward");
        boolean back = inputEnabled && isHeld("Move.Back");
        boolean left = inputEnabled && isHeld("Move.Left");
        boolean right = inputEnabled && isHeld("Move.Right");
        boolean wantsCrouch = inputEnabled && (isHeld("Move.Crouch") || isHeld("Move.Crouch2"));
        boolean wantsSprint = inputEnabled && (isHeld("Move.Sprint") || isHeld("Move.Sprint2"));

        if (noteOpen) {
            forward = back = left = right = wantsSprint = wantsCrouch = false;
        }

        Vector3f flatForward = new Vector3f(-FastMath.sin(yaw), 0f, -FastMath.cos(yaw));
        Vector3f flatRight = new Vector3f(FastMath.cos(yaw), 0f, -FastMath.sin(yaw));

        walkDirection.set(0f, 0f, 0f);
        if (forward) {
            walkDirection.addLocal(flatForward);
        }
        if (back) {
            walkDirection.subtractLocal(flatForward);
        }
        if (right) {
            walkDirection.addLocal(flatRight);
        }
        if (left) {
            walkDirection.subtractLocal(flatRight);
        }
        boolean moving = walkDirection.lengthSquared() > 0.0001f;
        if (moving) {
            walkDirection.normalizeLocal();
        }

        crouching = wantsCrouch;
        if (crouching && character.isOnGround() && !character.isDucked()) {
            character.setDucked(true);
        } else if (!crouching && character.isDucked()) {
            character.setDucked(false);
        }

        sprinting = moving && wantsSprint && !crouching && !exhausted && stamina > 0.06f;

        float speed = crouching ? CROUCH_SPEED : (sprinting ? SPRINT_SPEED : WALK_SPEED);
        if (moving) {
            walkDirection.multLocal(speed);
        }
        character.setWalkDirection(walkDirection);

        if (inputEnabled && isHeld("Move.Jump") && !crouching && !hidden) {
            character.jump();
        }

        // Footsteps and head bob are driven by actual travelled distance.
        Vector3f position = playerNode.getLocalTranslation();
        Vector3f delta = position.subtract(lastPosition);
        delta.y = 0f;
        float travelled = delta.length();
        if (travelled > 3f) {
            // A teleport (hiding, respawn) must not be mistaken for a stride.
            travelled = 0f;
        }
        lastPosition.set(position);

        if (travelled > 0.0004f) {
            bobPhase += travelled * 5.4f;
            bobAmount = FastMath.interpolateLinear(FastMath.clamp(8f * tpf, 0f, 1f), bobAmount, crouching ? 0.25f : 1f);
            float stepLength = crouching ? 1.15f : (sprinting ? 0.95f : 0.82f);
            stepDistance += travelled;
            if (stepDistance >= stepLength) {
                stepDistance = 0f;
                playFootstep();
            }
        } else {
            bobAmount = FastMath.interpolateLinear(FastMath.clamp(6f * tpf, 0f, 1f), bobAmount, 0f);
        }
    }

    private void playFootstep() {
        boolean basement = playerNode.getLocalTranslation().y < STONE_FLOOR_Y;
        ProceduralAudio.Sound sound = basement
                ? ProceduralAudio.Sound.FOOTSTEP_STONE
                : ProceduralAudio.Sound.FOOTSTEP_WOOD;
        float volume = crouching ? 0.22f : (sprinting ? 0.62f : 0.40f);
        float pitch = 0.94f + (float) Math.random() * 0.14f;
        audio.play2D(sound, volume, pitch);

        float loudness = crouching ? 7f : (sprinting ? 34f : 17f);
        context.noise(playerNode.getLocalTranslation(), loudness);
    }

    private void updateStamina(float tpf) {
        if (dead || hidden) {
            return;
        }
        if (sprinting) {
            stamina -= SPRINT_DRAIN * tpf;
            regenDelay = STAMINA_REGEN_DELAY;
            if (stamina <= 0f) {
                stamina = 0f;
                exhausted = true;
                sprinting = false;
                audio.play2D(ProceduralAudio.Sound.BREATH, 0.5f, 1.18f);
            }
        } else {
            if (regenDelay > 0f) {
                regenDelay -= tpf;
            } else {
                float rate = (crouching || !inputEnabled) ? STAMINA_REGEN_CROUCH : STAMINA_REGEN;
                stamina = Math.min(1f, stamina + rate * tpf);
            }
            if (exhausted && stamina > 0.35f) {
                exhausted = false;
            }
        }
        stamina = FastMath.clamp(stamina, 0f, 1f);
    }

    private void updateTorch(float tpf) {
        if (torchOn && !dead) {
            battery -= BATTERY_DRAIN * tpf;
            if (battery <= 0f) {
                battery = 0f;
                torchOn = false;
                applyTorchState();
                notify("The flashlight dies with a dry click.");
                audio.play2D(ProceduralAudio.Sound.GATE_LOCKED, 0.4f, 0.8f);
            }
        }

        if (!torchOn) {
            torchJitter = 0f;
            return;
        }

        // Flicker: rises as the battery empties and when the stalker is close.
        float proximity = FastMath.clamp(1f - stalkerDistance / 18f, 0f, 1f);
        float instability = (battery < 0.25f ? (0.25f - battery) / 0.25f : 0f) * 0.55f + proximity * 0.55f;
        flickerTimer -= tpf;
        if (flickerTimer <= 0f) {
            flickerTimer = 0.05f + (float) Math.random() * 0.25f;
            torchFlickerOn = Math.random() > instability * 0.45f;
        }
        float target = torchFlickerOn ? 0.80f + 0.20f * (float) Math.random() : 0.16f;
        torchJitter = FastMath.interpolateLinear(FastMath.clamp(18f * tpf, 0f, 1f), torchJitter, target);

        float intensity = (2.6f + 1.5f * battery) * torchJitter;
        if (hidden) {
            intensity *= 0.55f;
        }
        ColorRGBA warm = new ColorRGBA(1f, 0.91f, 0.76f, 1f).mult(Math.max(0.05f, intensity));
        flashlight.setColor(warm);
        flashlight.setEnabled(torchOn && torchJitter > 0.05f);
        if (beam != null) {
            flickerBeam(torchJitter);
        }
    }

    /** The volumetric cone shrinks and grows with the bulb. */
    private void flickerBeam(float scale) {
        if (beam == null) {
            return;
        }
        float size = Math.max(0.001f, scale);
        beam.setLocalScale(size, size, 1f);
        beam.setCullHint(hidden ? Spatial.CullHint.Always : Spatial.CullHint.Inherit);
    }

    private void updateInteraction(float tpf) {
        if (hidden) {
            hud.setPrompt("Leave the " + hideSpot.name() + "   [E]");
            focus = hideSpot;
            return;
        }
        if (noteOpen) {
            hud.setPrompt("");
            return;
        }
        focus = findFocus();
        hud.setPrompt(focus == null ? "" : focus.prompt(this));
    }

    private Interactable findFocus() {
        Vector3f eye = eyePosition();
        Vector3f direction = lookDirection();
        Vector3f target = eye.add(direction.mult(INTERACT_RANGE));
        rayResults.clear();
        List<PhysicsRayTestResult> hits = context.physicsSpace.rayTest(eye, target, rayResults);
        for (PhysicsRayTestResult hit : hits) {
            PhysicsCollisionObject object = hit.getCollisionObject();
            Object userObject = object.getUserObject();
            if (!(userObject instanceof Spatial)) {
                continue;
            }
            Spatial spatial = (Spatial) userObject;
            if (isPlayerOwned(spatial)) {
                continue;
            }
            Interactable interactable = findInteractable(spatial);
            if (interactable != null && interactable.isAvailable()) {
                return interactable;
            }
            // The first solid, non-interactive surface blocks everything behind it.
            return null;
        }
        return null;
    }

    private boolean isPlayerOwned(Spatial spatial) {
        Spatial current = spatial;
        while (current != null) {
            if (current == playerNode) {
                return true;
            }
            current = current.getParent();
        }
        return false;
    }

    private Interactable findInteractable(Spatial spatial) {
        Spatial current = spatial;
        while (current != null) {
            Object data = current.getUserData(Interactable.USER_DATA_KEY);
            if (data instanceof Interactable) {
                return (Interactable) data;
            }
            current = current.getParent();
        }
        return null;
    }

    private void updateCamera(float tpf) {
        float target = crouching ? EYE_CROUCH : EYE_STAND;
        eyeHeight = FastMath.interpolateLinear(FastMath.clamp(9f * tpf, 0f, 1f), eyeHeight, target);

        Vector3f eye = eyePosition();
        if (shake > 0f) {
            float s = shake * 0.09f;
            eye.addLocal((float) (Math.random() - 0.5) * s, (float) (Math.random() - 0.5) * s, (float) (Math.random() - 0.5) * s);
        }
        if (bobAmount > 0.001f) {
            float bob = FastMath.sin(bobPhase) * 0.035f * bobAmount;
            float sway = FastMath.cos(bobPhase * 0.5f) * 0.022f * bobAmount;
            eye.addLocal(sway * FastMath.cos(yaw), bob, sway * -FastMath.sin(yaw));
        }
        app.getCamera().setLocation(eye);
        app.getCamera().setRotation(lookRotation());

        if (flashlight != null) {
            flashlight.setPosition(eye.add(lookDirection().mult(0.12f)));
            flashlight.setDirection(lookDirection());
        }
        if (beam != null) {
            beam.setLocalTranslation(eye.add(lookDirection().mult(0.05f)));
            beam.setLocalRotation(lookRotation());
        }
    }

    private void updateAudio(float tpf) {
        audio.update(tpf, stamina, stalkerDistance, hidden);
    }

    private void updateHud() {
        hud.setBattery(battery);
        hud.setStamina(stamina);
        hud.setKeys(collectedKeys.size(), TOTAL_KEYS);
        if (dead) {
            hud.setStatus("");
        } else if (hidden) {
            hud.setStatus("Hidden  -  the house is listening");
        } else if (exhausted) {
            hud.setStatus("Out of breath");
        } else if (crouching) {
            hud.setStatus("Crouched");
        } else {
            hud.setStatus("");
        }
        hud.setPlaying(!dead && !escaped);
        hud.setHidden(hidden);
    }

    private void applyRotation() {
        app.getCamera().setRotation(lookRotation());
    }

    public Quaternion lookRotation() {
        return new Quaternion().fromAngles(pitch, yaw, 0f);
    }

    public Vector3f lookDirection() {
        return lookRotation().mult(Vector3f.UNIT_Z.negate());
    }

    public Vector3f eyePosition() {
        Vector3f base = playerNode != null ? playerNode.getLocalTranslation() : Vector3f.ZERO;
        return new Vector3f(base.x, base.y + eyeHeight, base.z);
    }

    public Vector3f position() {
        return playerNode.getLocalTranslation().clone();
    }

    // ===================================================================
    //  hiding
    // ===================================================================

    public void toggleHide(HideSpot spot) {
        if (hidden) {
            leaveHideSpot();
            return;
        }
        enterHideSpot(spot);
    }

    private void enterHideSpot(HideSpot spot) {
        if (spot == null || dead) {
            return;
        }
        hidden = true;
        hideSpot = spot;
        spot.setOccupied(true);
        character.setWalkDirection(Vector3f.ZERO);
        // The cabinet is solid: take the body out of the simulation so the
        // capsule cannot be squeezed out of the collider while we sit inside.
        character.setEnabled(false);
        playerNode.setLocalTranslation(spot.interiorPosition().subtract(0f, EYE_STAND, 0f));
        lastPosition.set(playerNode.getLocalTranslation());
        eyeHeight = EYE_STAND;
        bobAmount = 0f;
        stepDistance = 0f;
        applyTorchState();
        audio.play2D(ProceduralAudio.Sound.DOOR_CLOSE, 0.45f, 1.2f);
        context.noise(playerNode.getLocalTranslation(), 9f);
        hud.showMessage("You slip into the " + spot.name() + ". Hold still.", 3f);
    }

    private void leaveHideSpot() {
        if (!hidden || hideSpot == null) {
            return;
        }
        HideSpot spot = hideSpot;
        hidden = false;
        hideSpot = null;
        spot.setOccupied(false);
        playerNode.setLocalTranslation(spot.exitPosition());
        character.setEnabled(true);
        lastPosition.set(spot.exitPosition());
        bobPhase = 0f;
        bobAmount = 0f;
        stepDistance = 0f;
        applyTorchState();
        audio.play2D(ProceduralAudio.Sound.DOOR_CREAK, 0.4f, 1.5f);
        context.noise(playerNode.getLocalTranslation(), 12f);
    }

    /**
     * Moves the character while its physics body is temporarily disabled, which
     * is the only reliable way to relocate a kinematic {@link BetterCharacterControl}.
     */
    private void teleportRaw(Vector3f feetPosition) {
        character.setEnabled(false);
        playerNode.setLocalTranslation(feetPosition);
        character.setWalkDirection(Vector3f.ZERO);
        character.setEnabled(true);
        lastPosition.set(feetPosition);
        bobPhase = 0f;
        bobAmount = 0f;
        stepDistance = 0f;
        applyRotation();
    }

    public void teleport(Vector3f feetPosition) {
        teleportRaw(feetPosition);
    }

    // ===================================================================
    //  gameplay callbacks
    // ===================================================================

    public void collectKey(String keyName) {
        if (keyName == null) {
            keyName = "ritual key";
        }
        if (!collectedKeys.add(keyName)) {
            return;
        }
        audio.play2D(ProceduralAudio.Sound.KEY_PICKUP, 0.7f, 1f);
        int remaining = TOTAL_KEYS - collectedKeys.size();
        if (remaining > 0) {
            notify("Ritual key collected (" + collectedKeys.size() + "/" + TOTAL_KEYS + "). " + remaining + " left.");
        } else {
            notify("All four keys. The main entrance can be unsealed.");
            hud.setObjective("unseal the main entrance");
        }
        context.noise(playerNode.getLocalTranslation(), 6f);
    }

    public int getKeys() {
        return collectedKeys.size();
    }

    public Set<String> keyNames() {
        return collectedKeys;
    }

    public void collectBattery() {
        battery = Math.min(1f, battery + BATTERY_PER_PICKUP);
        audio.play2D(ProceduralAudio.Sound.BATTERY_PICKUP, 0.65f, 1f);
        if (!torchOn) {
            torchOn = true;
            applyTorchState();
            notify("Battery in. The beam sputters back to life.");
        } else {
            notify("Spare battery stowed. The beam steadies.");
        }
    }

    public void readNote(String title, String body) {
        noteOpen = true;
        hud.showNote(title, body);
        hud.setPrompt("");
    }

    public void notify(String message) {
        if (message == null) {
            return;
        }
        hud.showMessage(message, 3.6f);
    }

    public void escape() {
        if (escaped || dead) {
            return;
        }
        escaped = true;
        character.setWalkDirection(Vector3f.ZERO);
        audio.play2D(ProceduralAudio.Sound.DOOR_CREAK, 0.9f, 0.75f);
        hud.setPrompt("");
    }

    /** Called by the stalker. The first touch drains the light, the second kills. */
    public void caught(String reason) {
        if (dead || escaped) {
            return;
        }
        dead = true;
        if (reason != null && !reason.isBlank()) {
            deathReason = reason;
        }
        character.setWalkDirection(Vector3f.ZERO);
        damageFlash = 1f;
        shake = 1.6f;
        torchOn = false;
        killTorch();
        audio.play2D(ProceduralAudio.Sound.SCREAM, 1f, 0.95f);
        hud.setPrompt("");
        hud.setHidden(false);
        if (hideSpot != null) {
            hideSpot.setOccupied(false);
            hideSpot = null;
        }
    }

    private void killTorch() {
        if (flashlight != null) {
            flashlight.setEnabled(false);
        }
        if (beam != null) {
            beam.setCullHint(Spatial.CullHint.Always);
        }
    }

    public void addShake(float amount) {
        shake = Math.min(2f, shake + amount);
    }

    public float damageFlash() {
        return damageFlash;
    }

    // ===================================================================
    //  queries
    // ===================================================================

    public boolean isDead() {
        return dead;
    }

    public String deathReason() {
        return deathReason;
    }

    public boolean hasEscaped() {
        return escaped;
    }

    public boolean isHidden() {
        return hidden;
    }

    public boolean isCrouching() {
        return crouching;
    }

    public boolean isSprinting() {
        return sprinting;
    }

    public boolean isTorchOn() {
        return torchOn && battery > 0f;
    }

    public float staminaFraction() {
        return stamina;
    }

    public float batteryFraction() {
        return battery;
    }

    public boolean isNoiseOpen() {
        return noteOpen;
    }

    public void closeNote() {
        noteOpen = false;
        hud.closeNote();
    }

    public HideSpot hideSpot() {
        return hideSpot;
    }

    public Node node() {
        return playerNode;
    }

    public BetterCharacterControl character() {
        return character;
    }

    public SpotLight flashlight() {
        return flashlight;
    }

    public float yaw() {
        return yaw;
    }

    public float pitch() {
        return pitch;
    }

    public void stopAudio() {
        audio.stopAll();
    }

    public Mansion mansion() {
        return mansion;
    }
}
