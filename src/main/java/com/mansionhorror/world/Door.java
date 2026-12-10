package com.mansionhorror.world;

import com.jme3.bullet.collision.shapes.BoxCollisionShape;
import com.jme3.bullet.control.RigidBodyControl;
import com.jme3.material.Material;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;
import com.jme3.scene.shape.Box;

import com.mansionhorror.PlayerController;
import com.mansionhorror.SketchfabAssetLoader;

/**
 * A smoothly hinged, physically solid door.
 *
 * <p>The leaf is a kinematic rigid body driven by its scene-graph transform, so
 * it blocks the player (and the stalker's line of sight) exactly where it looks
 * like it should while remaining perfectly stable: no joint solvers, no jitter.
 * Opening and closing produces procedural creaks and emits a noise event that
 * can attract the stalker.</p>
 */
public final class Door implements Interactable {

    private static final float THICKNESS = 0.09f;
    private static final float OPEN_ANGLE = 1.45f;      // ~83 degrees
    private static final float ANGULAR_SPEED = 2.6f;    // rad/s

    private final WorldContext context;
    private final Node hinge;
    private final Geometry collider;
    private final Quaternion baseRotation;
    private final Quaternion angleRotation = new Quaternion();
    private final Vector3f hingeWorld;
    private final float openSign;
    private final String label;

    private boolean open;
    private float angle;
    private float targetAngle;

    /**
     * @param context      world services
     * @param hingePoint   world position of the hinge (floor level)
     * @param yaw          rotation about Y that aligns the closed leaf with the wall
     * @param width        leaf width in metres
     * @param height       leaf height in metres
     * @param openSign     +1 or -1, the swing direction
     * @param label        human readable name used in the prompt
     */
    public Door(WorldContext context, Vector3f hingePoint, float yaw, float width, float height,
                float openSign, String label) {
        this.context = context;
        this.hingeWorld = hingePoint.clone();
        this.openSign = openSign >= 0f ? 1f : -1f;
        this.label = label;
        this.baseRotation = new Quaternion().fromAngleAxis(yaw, Vector3f.UNIT_Y);

        hinge = new Node("door-" + label);
        hinge.setLocalTranslation(hingePoint);
        hinge.setLocalRotation(baseRotation);
        context.worldRoot.attachChild(hinge);

        Node leafGroup = new Node("leaf");
        hinge.attachChild(leafGroup);
        leafGroup.attachChild(buildLeafVisual(width, height));

        // Invisible collider -> the physics proxy for the leaf.
        collider = new Geometry("door-collider", new Box(width * 0.5f, height * 0.5f, THICKNESS * 0.5f));
        collider.setLocalTranslation(width * 0.5f, height * 0.5f, 0f);
        collider.setMaterial(context.materials.voidBlack());
        collider.setCullHint(Spatial.CullHint.Always);
        leafGroup.attachChild(collider);

        RigidBodyControl body = new RigidBodyControl(
                new BoxCollisionShape(new Vector3f(width * 0.5f, height * 0.5f, THICKNESS * 0.5f)), 24f);
        body.setKinematicSpatial(true);
        collider.addControl(body);
        context.physicsSpace.add(collider);
        body.getRigidBody().setKinematic(true);

        applyRotation();
        hinge.setUserData(USER_DATA_KEY, this);
    }

    private Spatial buildLeafVisual(float width, float height) {
        Node group = new Node("leaf-visual");
        Spatial model = context.models.instance(SketchfabAssetLoader.Role.DOOR);
        if (model != null) {
            Node holder = new Node("door-model");
            holder.attachChild(model);
            float scale = height / SketchfabAssetLoader.Role.DOOR.targetHeight;
            holder.setLocalScale(scale);
            holder.setLocalTranslation(width * 0.5f, 0f, 0f);
            group.attachChild(holder);
            return group;
        }

        Material wood = context.materials.darkWood();
        Material panel = context.materials.lightWood();
        Material brass = context.materials.brass();

        Geometry leaf = new Geometry("leaf", new Box(width * 0.5f, height * 0.5f, THICKNESS * 0.45f));
        leaf.setLocalTranslation(width * 0.5f, height * 0.5f, 0f);
        leaf.setMaterial(wood);
        leaf.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        group.attachChild(leaf);

        // Recessed panels on both faces.
        for (int face = -1; face <= 1; face += 2) {
            float z = face * (THICKNESS * 0.45f + 0.008f);
            box(group, width * 0.5f, height * 0.70f, z, width * 0.62f, height * 0.34f, 0.02f, panel);
            box(group, width * 0.5f, height * 0.28f, z, width * 0.62f, height * 0.30f, 0.02f, panel);
            Geometry handle = new Geometry("handle", new Box(0.03f, 0.03f, 0.035f));
            handle.setMaterial(brass);
            handle.setLocalTranslation(width * 0.88f, height * 0.46f, z * 1.6f);
            group.attachChild(handle);
        }
        return group;
    }

    private void box(Node parent, float cx, float cy, float cz, float sx, float sy, float sz, Material material) {
        Geometry geometry = new Geometry("panel", new Box(sx * 0.5f, sy * 0.5f, sz * 0.5f));
        geometry.setLocalTranslation(cx, cy, cz);
        geometry.setMaterial(material);
        geometry.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        parent.attachChild(geometry);
    }

    private void applyRotation() {
        angleRotation.fromAngleAxis(angle, Vector3f.UNIT_Y);
        hinge.setLocalRotation(baseRotation.mult(angleRotation));
    }

    public void update(float tpf) {
        float difference = targetAngle - angle;
        if (Math.abs(difference) < 0.0008f) {
            if (angle != targetAngle) {
                angle = targetAngle;
                applyRotation();
            }
            return;
        }
        float step = Math.min(Math.abs(difference), ANGULAR_SPEED * tpf) * Math.signum(difference);
        angle += step;
        applyRotation();
    }

    @Override
    public String prompt(PlayerController player) {
        return open ? "Close " + label + "   [E]" : "Open " + label + "   [E]";
    }

    @Override
    public void interact(PlayerController player) {
        open = !open;
        targetAngle = open ? OPEN_ANGLE * openSign : 0f;
        if (open) {
            context.audio.play3D(com.mansionhorror.ProceduralAudio.Sound.DOOR_CREAK, hingeWorld, 1.0f, 0.9f);
        } else {
            context.audio.play3D(com.mansionhorror.ProceduralAudio.Sound.DOOR_CLOSE, hingeWorld, 0.85f, 1.0f);
        }
        context.noise(hingeWorld, 18f);
    }

    @Override
    public boolean isAvailable() {
        return true;
    }

    @Override
    public Spatial spatial() {
        return hinge;
    }

    public boolean isOpen() {
        return open;
    }

    public Node getNode() {
        return hinge;
    }

    /** Forces the door open without user interaction (used by the stalker). */
    public void forceOpen() {
        if (!open) {
            open = true;
            targetAngle = OPEN_ANGLE * openSign;
            context.audio.play3D(com.mansionhorror.ProceduralAudio.Sound.DOOR_CREAK, hingeWorld, 0.55f, 0.75f);
        }
    }

    public float distanceTo(Vector3f point) {
        return hingeWorld.distance(point);
    }

    @Override
    public String toString() {
        return "Door[" + label + ", open=" + open + "]";
    }
}
