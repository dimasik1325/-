package com.mansionhorror;

import com.jme3.bullet.collision.PhysicsRayTestResult;
import com.jme3.bullet.control.BetterCharacterControl;
import com.jme3.math.FastMath;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;

import java.util.ArrayList;
import java.util.List;

import com.mansionhorror.gfx.PostFX;
import com.mansionhorror.world.HideSpot;
import com.mansionhorror.world.Mansion;
import com.mansionhorror.world.WorldContext;

/**
 * The thing in the house.
 *
 * <p>A four state machine - dormant, patrol, investigate, chase - fed by two
 * senses: a vision cone with a bullet line-of-sight check and a hearing model
 * that reacts to the noise events published by the rest of the game. It walks
 * the hand authored {@code NavGraph}, shoves doors open on the way and kills on
 * contact.</p>
 */
public final class StalkerAI implements WorldContext.NoiseListener {

    public enum State {
        DORMANT,
        PATROL,
        INVESTIGATE,
        CHASE,
        CAUGHT
    }

    // ---------------------------------------------------------------- tuning
    private static final float DORMANT_SECONDS = 34f;

    private static final float PATROL_SPEED = 1.65f;
    private static final float INVESTIGATE_SPEED = 2.55f;
    private static final float CHASE_SPEED = 4.35f;

    private static final float VIEW_DISTANCE = 24f;
    private static final float VIEW_DISTANCE_LIT = 32f;
    private static final float VIEW_COS = FastMath.cos(FastMath.DEG_TO_RAD * 62f);

    private static final float CATCH_RANGE = 1.45f;
    private static final float HEARING_SCALE = 0.55f;

    private static final float GIVE_UP_SECONDS = 9.5f;
    private static final float SEARCH_SECONDS = 5.5f;

    private static final float BODY_HEIGHT = 2.06f;
    private static final float BODY_RADIUS = 0.38f;

    // -------------------------------------------------------------- services
    private final Main app;
    private final WorldContext context;
    private final Mansion mansion;
    private final PlayerController player;
    private final PostFX postFX;
    private final ProceduralAudio audio;

    // ----------------------------------------------------------------- scene
    private Node node;
    private Node visual;
    private BetterCharacterControl character;
    private com.jme3.audio.AudioNode growl;
    private com.jme3.scene.Spatial armL;
    private com.jme3.scene.Spatial armR;
    private com.jme3.scene.Spatial head;
    private com.jme3.scene.Spatial torso;

    // ----------------------------------------------------------------- state
    private final List<Vector3f> path = new ArrayList<>();
    private final List<PhysicsRayTestResult> rayResults = new ArrayList<>();
    private final Vector3f lastKnown = new Vector3f();
    private final Vector3f walk = new Vector3f();
    private final Vector3f speedProbe = new Vector3f();

    private State state = State.DORMANT;
    private int pathIndex;
    private float dormantTimer = DORMANT_SECONDS;
    private float stateTimer;
    private float repathTimer;
    private float lostSightTimer;
    private float waitingTimer;
    private float stridePhase;
    private float strideAmount;
    private float facing = FastMath.PI;
    private float growlTimer;
    private float stepTimer;
    private float clock;
    private float suspicion;
    private float lastDistance = 99f;
    private float scareCooldown;
    private boolean heardSomething;
    private boolean screeched;

    public StalkerAI(Main app, WorldContext context, Mansion mansion, PlayerController player, PostFX postFX) {
        this.app = app;
        this.context = context;
        this.mansion = mansion;
        this.player = player;
        this.postFX = postFX;
        this.audio = context.audio;
    }

    // ===================================================================
    //  construction
    // ===================================================================

    public void build(Vector3f spawn) {
        node = new Node("stalker");
        node.setLocalTranslation(spawn);

        visual = new Node("stalker-visual");
        Node model;
        Spatial online = context.models.instance(SketchfabAssetLoader.Role.STALKER);
        if (online instanceof Node onlineNode) {
            model = onlineNode;
        } else if (online != null) {
            model = new Node("stalker-model");
            model.attachChild(online);
        } else {
            model = context.meshes.monster();
        }
        visual.attachChild(model);
        node.attachChild(visual);

        armL = model.getChild("armL");
        armR = model.getChild("armR");
        head = model.getChild("head");
        torso = model.getChild("torso");

        character = new BetterCharacterControl(BODY_RADIUS, BODY_HEIGHT, 130f);
        character.setGravity(new Vector3f(0f, -24f, 0f));
        character.setJumpForce(new Vector3f(0f, 7f, 0f));
        character.setWalkDirection(Vector3f.ZERO);
        node.addControl(character);
        context.physicsSpace.add(character);

        app.getRootNode().attachChild(node);

        growl = audio.createLoop(ProceduralAudio.Sound.MONSTER_GROWL, 0f);
        if (growl != null) {
            growl.setPositional(true);
            growl.setRefDistance(3.5f);
            growl.setMaxDistance(34f);
            growl.setVolume(0f);
            audio.play(growl);
        }

        lastKnown.set(spawn);
        facing = FastMath.PI;
        visual.setLocalRotation(new Quaternion().fromAngleAxis(facing, Vector3f.UNIT_Y));
    }

    // ===================================================================
    //  frame update
    // ===================================================================

    public void update(float tpf) {
        if (node == null) {
            return;
        }
        clock += tpf;
        scareCooldown = Math.max(0f, scareCooldown - tpf);

        if (state == State.CAUGHT) {
            animate(tpf, 0f);
            updateAudio(tpf);
            return;
        }
        if (player.isDead() || player.hasEscaped()) {
            character.setWalkDirection(Vector3f.ZERO);
            animate(tpf, 0f);
            updateAudio(tpf);
            return;
        }

        lastDistance = node.getLocalTranslation().distance(player.position());
        sense(tpf);
        think(tpf);
        move(tpf);
        animate(tpf, currentSpeed());
        updateAudio(tpf);
    }

    private float currentSpeed() {
        if (character == null) {
            return 0f;
        }
        return character.getWalkDirection(speedProbe).length();
    }

    // ===================================================================
    //  senses
    // ===================================================================

    @Override
    public void onNoise(Vector3f position, float loudness) {
        if (node == null || state == State.CAUGHT || position == null) {
            return;
        }
        float distance = position.distance(node.getLocalTranslation());
        float audible = loudness * HEARING_SCALE;
        if (distance > audible) {
            return;
        }
        if (state == State.DORMANT) {
            // Loud, close noises wake the house early.
            if (loudness >= 26f && distance < 9f) {
                wake();
            } else {
                return;
            }
        }
        heardSomething = true;
        lastKnown.set(position);
        suspicion = Math.min(1f, suspicion + 0.35f + loudness / 90f);
        if (state != State.CHASE) {
            enterInvestigate(position);
        } else {
            repathTo(position);
        }
    }

    private void sense(float tpf) {
        if (state == State.DORMANT) {
            dormantTimer -= tpf;
            if (dormantTimer <= 0f) {
                wake();
            }
            return;
        }

        if (player.isHidden()) {
            suspicion = Math.max(0f, suspicion - tpf * 0.10f);
            return;
        }

        boolean visible = canSeePlayer();
        if (visible) {
            suspicion = Math.min(1f, suspicion + tpf * (lastDistance < 10f ? 1.9f : 0.95f));
            if (suspicion >= 1f || (lastDistance < 6.5f && suspicion > 0.55f)) {
                enterChase();
            } else if (suspicion > 0.30f && state == State.PATROL) {
                enterInvestigate(player.position());
            }
        } else {
            suspicion = Math.max(0f, suspicion - tpf * 0.22f);
        }
    }

    private boolean canSeePlayer() {
        if (player.isHidden()) {
            return false;
        }
        Vector3f mine = node.getLocalTranslation();
        Vector3f target = player.eyePosition();
        float distance = mine.distance(target);
        float range = player.isTorchOn() ? VIEW_DISTANCE_LIT : VIEW_DISTANCE;
        if (distance > range) {
            return false;
        }
        Vector3f toTarget = target.subtract(mine.add(0f, 1.72f, 0f));
        if (distance > 2.2f) {
            toTarget.y = 0f;
            if (toTarget.lengthSquared() > 0.0001f) {
                toTarget.normalizeLocal();
                Vector3f forward = new Vector3f(FastMath.sin(facing), 0f, FastMath.cos(facing));
                if (forward.dot(toTarget) < VIEW_COS) {
                    return false;
                }
            }
        }
        return hasLineOfSight(mine.add(0f, 1.72f, 0f), target);
    }

    private boolean hasLineOfSight(Vector3f from, Vector3f to) {
        rayResults.clear();
        List<PhysicsRayTestResult> hits = context.physicsSpace.rayTest(from, to, rayResults);
        for (PhysicsRayTestResult hit : hits) {
            Object userObject = hit.getCollisionObject().getUserObject();
            if (!(userObject instanceof Spatial)) {
                continue;
            }
            Spatial spatial = (Spatial) userObject;
            if (belongsTo(spatial, node)) {
                continue;
            }
            return belongsTo(spatial, player.node());
        }
        return false;
    }

    private boolean belongsTo(Spatial spatial, Node root) {
        Spatial current = spatial;
        while (current != null) {
            if (current == root) {
                return true;
            }
            current = current.getParent();
        }
        return false;
    }

    // ===================================================================
    //  brain
    // ===================================================================

    private void wake() {
        if (state != State.DORMANT) {
            return;
        }
        state = State.PATROL;
        dormantTimer = 0f;
        suspicion = 0.25f;
        audio.play3D(ProceduralAudio.Sound.MONSTER_GROWL, node.getLocalTranslation(), 0.75f, 0.85f);
        postFX.setDamageFlash(0.12f);
        choosePatrolTarget();
    }

    private void think(float tpf) {
        stateTimer += tpf;
        repathTimer -= tpf;
        waitingTimer = Math.max(0f, waitingTimer - tpf);

        switch (state) {
            case PATROL -> {
                if (path.isEmpty() || pathIndex >= path.size()) {
                    if (waitingTimer <= 0f) {
                        waitingTimer = 1.4f;
                        choosePatrolTarget();
                    }
                }
            }
            case INVESTIGATE -> {
                boolean arrived = path.isEmpty() || pathIndex >= path.size();
                if (arrived && stateTimer > SEARCH_SECONDS) {
                    // Searched the room for long enough - back to the patrol.
                    heardSomething = false;
                    enterPatrol();
                } else if (!arrived && stateTimer > SEARCH_SECONDS * 4f) {
                    enterPatrol();
                }
            }
            case CHASE -> {
                if (repathTimer <= 0f && !player.isHidden()) {
                    repathTimer = 0.45f;
                    repathTo(player.position());
                    lastKnown.set(player.position());
                    lostSightTimer = canSeePlayer() ? 0f : lostSightTimer + 0.45f;
                }
                if (player.isHidden()) {
                    lostSightTimer += tpf;
                }
                if (lostSightTimer > GIVE_UP_SECONDS) {
                    enterInvestigate(lastKnown);
                }
                if (lastDistance < CATCH_RANGE && !player.isHidden()) {
                    catchPlayer("It found you in the dark.");
                }
                if (player.isHidden() && hideSpotNearby()) {
                    catchPlayer("The wardrobe door opens from the outside.");
                }
            }
            default -> {
            }
        }
    }

    private boolean hideSpotNearby() {
        HideSpot spot = player.hideSpot();
        if (spot == null) {
            return false;
        }
        float distance = node.getLocalTranslation().distance(spot.center());
        return distance < 1.25f && lastDistance < 3.2f;
    }

    private void enterPatrol() {
        state = State.PATROL;
        stateTimer = 0f;
        screeched = false;
        suspicion = Math.min(suspicion, 0.2f);
        choosePatrolTarget();
    }

    private void enterInvestigate(Vector3f position) {
        boolean changed = state != State.INVESTIGATE || position.distance(lastKnown) > 2.5f;
        state = State.INVESTIGATE;
        if (changed) {
            stateTimer = 0f;
            lastKnown.set(position);
            repathTo(position);
        }
        if (scareCooldown <= 0f) {
            scareCooldown = 22f;
            audio.play3D(ProceduralAudio.Sound.WHISPER, node.getLocalTranslation(), 0.55f, 0.9f);
        }
    }

    private void enterChase() {
        if (state == State.CHASE) {
            return;
        }
        state = State.CHASE;
        stateTimer = 0f;
        lostSightTimer = 0f;
        repathTimer = 0f;
        suspicion = 1f;
        lastKnown.set(player.position());
        repathTo(player.position());
        if (!screeched) {
            screeched = true;
            audio.play3D(ProceduralAudio.Sound.SCREECH, node.getLocalTranslation(), 1f, 1f);
        }
        postFX.setDamageFlash(0.28f);
        player.addShake(0.55f);
        player.notify("Something shrieks behind you.");
    }

    private void choosePatrolTarget() {
        int count = mansion.navigation.size();
        if (count == 0) {
            return;
        }
        int start = mansion.navigation.nearest(node.getLocalTranslation());
        int best = start;
        float bestScore = -1f;
        int attempts = 8;
        for (int i = 0; i < attempts; i++) {
            int candidate = (int) (Math.random() * count);
            if (candidate == start) {
                continue;
            }
            List<Integer> route = mansion.navigation.findPath(start, candidate);
            if (route.isEmpty()) {
                continue;
            }
            float score = route.size() + (float) Math.random() * 3f;
            if (score > bestScore) {
                bestScore = score;
                best = candidate;
            }
        }
        repathTo(mansion.navigation.position(best));
    }

    private void repathTo(Vector3f destination) {
        List<Vector3f> route = mansion.navigation.findPath(node.getLocalTranslation(), destination);
        path.clear();
        pathIndex = 0;
        if (route.isEmpty()) {
            // No graph route (rare): head straight at the target.
            path.add(destination.clone());
            return;
        }
        path.addAll(route);
        if (path.size() > 0 && path.get(0).distance(node.getLocalTranslation()) < 1.2f) {
            pathIndex = Math.min(1, path.size() - 1);
        }
    }

    // ===================================================================
    //  legs
    // ===================================================================

    private void move(float tpf) {
        if (state == State.DORMANT || (waitingTimer > 0f && (path.isEmpty() || pathIndex >= path.size()))) {
            character.setWalkDirection(Vector3f.ZERO);
            return;
        }
        float speed = switch (state) {
            case CHASE -> CHASE_SPEED;
            case INVESTIGATE -> INVESTIGATE_SPEED;
            default -> PATROL_SPEED;
        };
        if (path.isEmpty() || pathIndex >= path.size()) {
            character.setWalkDirection(Vector3f.ZERO);
            return;
        }

        Vector3f target = path.get(pathIndex);
        Vector3f position = node.getLocalTranslation();
        Vector3f flat = new Vector3f(target.x - position.x, 0f, target.z - position.z);
        boolean reached = flat.length() < 0.55f && Math.abs(target.y - position.y) < 2.2f;
        if (reached) {
            pathIndex++;
            character.setWalkDirection(Vector3f.ZERO);
            return;
        }
        if (flat.lengthSquared() > 0.0001f) {
            flat.normalizeLocal();
            turnTowards(flat, tpf);
            walk.set(flat.x * speed, 0f, flat.z * speed);
            character.setWalkDirection(walk);
        }

        mansion.openDoorsNear(node.getLocalTranslation(), 1.35f);
    }

    private void turnTowards(Vector3f direction, float tpf) {
        float wanted = FastMath.atan2(direction.x, direction.z);
        float delta = wanted - facing;
        while (delta > FastMath.PI) {
            delta -= FastMath.TWO_PI;
        }
        while (delta < -FastMath.PI) {
            delta += FastMath.TWO_PI;
        }
        float rate = state == State.CHASE ? 7.5f : 3.6f;
        facing += delta * Math.min(1f, rate * tpf);
        visual.setLocalRotation(new Quaternion().fromAngleAxis(facing, Vector3f.UNIT_Y));
    }

    // ===================================================================
    //  looks & sound
    // ===================================================================

    private void animate(float tpf, float speed) {
        if (visual == null) {
            return;
        }
        stridePhase += tpf * (2.2f + speed * 2.15f);
        strideAmount = FastMath.interpolateLinear(Math.min(1f, 5f * tpf), strideAmount, speed > 0.05f ? 1f : 0f);

        float bob = FastMath.sin(stridePhase * 2f) * 0.035f * strideAmount;
        visual.setLocalTranslation(0f, bob, 0f);

        float swing = FastMath.sin(stridePhase) * 0.55f * strideAmount;
        if (armL != null) {
            armL.setLocalRotation(new Quaternion().fromAngles(swing, 0f, 0f));
        }
        if (armR != null) {
            armR.setLocalRotation(new Quaternion().fromAngles(-swing, 0f, 0f));
        }
        if (head != null) {
            float tilt = state == State.CHASE
                    ? FastMath.sin(clock * 5.2f) * 0.14f
                    : FastMath.sin(clock * 0.7f) * 0.22f;
            head.setLocalRotation(new Quaternion().fromAngles(tilt, 0f, 0f));
        }
        if (torso != null) {
            float lean = state == State.CHASE ? 0.14f : 0.04f;
            torso.setLocalRotation(new Quaternion().fromAngles(lean, 0f, 0f));
        }

    }

    private void updateAudio(float tpf) {
        if (growl == null) {
            return;
        }
        Vector3f chest = node.getLocalTranslation().add(0f, 1.55f, 0f);
        growl.setLocalTranslation(chest);

        float proximity = FastMath.clamp(1f - lastDistance / 26f, 0f, 1f);
        float volume = 0.05f + 0.55f * proximity;
        if (state == State.CHASE) {
            volume = Math.max(volume, 0.75f);
        } else if (state == State.DORMANT) {
            volume *= 0.35f;
        }
        if (player.isHidden()) {
            volume *= 0.8f;
        }
        growl.setVolume(FastMath.clamp(volume, 0f, 1f));
        growl.setPitch(state == State.CHASE ? 0.82f : 1.05f + 0.08f * FastMath.sin(clock * 0.6f));

        growlTimer -= tpf;
        if (growlTimer <= 0f) {
            growlTimer = state == State.CHASE ? 2.2f : 7.5f;
            if ((state == State.PATROL || state == State.INVESTIGATE) && lastDistance < 18f) {
                audio.play3D(ProceduralAudio.Sound.BREATH, chest, 0.35f, 0.8f);
            }
        }

        if (state == State.CHASE || state == State.INVESTIGATE) {
            stepTimer -= tpf;
            float speed = currentSpeed();
            if (stepTimer <= 0f && speed > 0.2f) {
                stepTimer = 0.62f / Math.max(0.4f, speed * 0.28f);
                boolean basement = node.getLocalTranslation().y < -1.1f;
                audio.play3D(basement
                                ? ProceduralAudio.Sound.FOOTSTEP_STONE
                                : ProceduralAudio.Sound.FOOTSTEP_WOOD,
                        node.getLocalTranslation(), 0.5f, 0.78f);
            }
        }
    }

    // ===================================================================
    //  kill
    // ===================================================================

    private void catchPlayer(String reason) {
        if (state == State.CAUGHT) {
            return;
        }
        state = State.CAUGHT;
        character.setWalkDirection(Vector3f.ZERO);
        character.setEnabled(false);

        Vector3f eye = player.eyePosition();
        Vector3f forward = player.lookDirection();
        Vector3f lunge = eye.add(forward.mult(0.62f));
        node.setLocalTranslation(lunge.x, Math.max(node.getLocalTranslation().y, lunge.y - 1.95f), lunge.z);
        facing = FastMath.atan2(-forward.x, -forward.z);
        visual.setLocalRotation(new Quaternion().fromAngleAxis(facing, Vector3f.UNIT_Y));
        visual.setLocalTranslation(0f, 0f, 0f);
        if (head != null) {
            head.setLocalRotation(new Quaternion().fromAngles(0.25f, 0f, 0f));
        }

        audio.play3D(ProceduralAudio.Sound.SCREECH, lunge, 1f, 0.9f);
        if (growl != null) {
            growl.setVolume(1f);
            growl.setPitch(0.7f);
        }
        postFX.setDamageFlash(1f);
        player.caught(reason);
    }

    // ===================================================================
    //  queries
    // ===================================================================

    public State state() {
        return state;
    }

    public Vector3f position() {
        return node.getLocalTranslation().clone();
    }

    public float distanceToPlayer() {
        return lastDistance;
    }

    public float danger() {
        if (state == State.CAUGHT) {
            return 1f;
        }
        if (player.isHidden()) {
            return FastMath.clamp(1f - lastDistance / 9f, 0f, 1f) * 0.55f;
        }
        return switch (state) {
            case CHASE -> FastMath.clamp(1f - lastDistance / 26f, 0.4f, 1f);
            case INVESTIGATE -> FastMath.clamp(1f - lastDistance / 18f, 0f, 0.62f);
            case PATROL -> FastMath.clamp(1f - lastDistance / 14f, 0f, 0.35f);
            default -> 0f;
        };
    }

    public boolean isChasing() {
        return state == State.CHASE;
    }

    public Node node() {
        return node;
    }

    public void stop() {
        if (character != null) {
            character.setWalkDirection(Vector3f.ZERO);
        }
        if (growl != null) {
            audio.stop(growl);
        }
    }
}
