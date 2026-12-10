package com.mansionhorror.world;

import com.jme3.bullet.collision.shapes.BoxCollisionShape;
import com.jme3.bullet.control.RigidBodyControl;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;
import com.jme3.scene.shape.Box;

import com.mansionhorror.PlayerController;
import com.mansionhorror.SketchfabAssetLoader;

/**
 * A wardrobe the player can climb into. While hidden the player's physics body
 * leaves the simulation, the camera moves inside the cabinet and the stalker's
 * line of sight is broken.
 */
public final class HideSpot implements Interactable {

    private final WorldContext context;
    private final Node node;
    private final Vector3f interiorPosition;
    private final Vector3f exitPosition;
    private final Vector3f standPosition;
    private final String name;

    private boolean occupied;

    public HideSpot(WorldContext context, Vector3f base, float yaw, String name) {
        this.context = context;
        this.name = name;

        Quaternion rotation = new Quaternion().fromAngleAxis(yaw, Vector3f.UNIT_Y);
        Vector3f forward = rotation.mult(new Vector3f(0f, 0f, 1f));

        node = new Node("hide-" + name);
        node.setLocalTranslation(base);
        node.setLocalRotation(rotation);

        Spatial model = context.models.instance(SketchfabAssetLoader.Role.WARDROBE);
        if (model != null) {
            node.attachChild(model);
        } else {
            node.attachChild(context.meshes.wardrobe());
        }

        // Solid cabinet body so the player cannot simply walk through it.
        Geometry collider = new Geometry("cabinet-collider", new Box(0.68f, 1.08f, 0.34f));
        collider.setLocalTranslation(0f, 1.08f, 0f);
        collider.setMaterial(context.materials.voidBlack());
        collider.setCullHint(Spatial.CullHint.Always);
        RigidBodyControl body = new RigidBodyControl(new BoxCollisionShape(new Vector3f(0.68f, 1.08f, 0.34f)), 0f);
        collider.addControl(body);
        node.attachChild(collider);
        context.worldRoot.attachChild(node);
        context.physicsSpace.add(collider);

        this.standPosition = base.add(forward.mult(1.05f));
        this.exitPosition = base.add(forward.mult(0.95f));
        this.interiorPosition = base.add(new Vector3f(0f, 1.28f, 0f)).subtract(forward.mult(0.06f));

        node.setUserData(USER_DATA_KEY, this);
    }

    @Override
    public String prompt(PlayerController player) {
        if (occupied) {
            return "Leave the " + name + "   [E]";
        }
        return "Hide inside the " + name + "   [E]";
    }

    @Override
    public void interact(PlayerController player) {
        player.toggleHide(this);
    }

    @Override
    public Spatial spatial() {
        return node;
    }

    /** Camera position while hidden. */
    public Vector3f interiorPosition() {
        return interiorPosition.clone();
    }

    /** Player position after climbing out. */
    public Vector3f exitPosition() {
        return exitPosition.clone();
    }

    /** Position the player should stand at to interact with the cabinet. */
    public Vector3f standPosition() {
        return standPosition.clone();
    }

    public Vector3f center() {
        return node.getWorldTranslation().clone();
    }

    public boolean isOccupied() {
        return occupied;
    }

    public void setOccupied(boolean occupied) {
        this.occupied = occupied;
    }

    public String name() {
        return name;
    }

    public Node getNode() {
        return node;
    }
}
