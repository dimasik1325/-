package com.mansionhorror.world;

import com.jme3.bullet.collision.shapes.BoxCollisionShape;
import com.jme3.bullet.control.RigidBodyControl;
import com.jme3.material.Material;
import com.jme3.math.ColorRGBA;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;
import com.jme3.scene.shape.Box;

import com.mansionhorror.PlayerController;
import com.mansionhorror.ProceduralAudio;

/**
 * The sealed main entrance of the mansion. It reacts to the four ritual keys and
 * is the only way out - the win condition of the game.
 */
public final class ExitDoor implements Interactable {

    public static final int REQUIRED_KEYS = 4;

    private final WorldContext context;
    private final Node node;
    private final Vector3f position;

    public ExitDoor(WorldContext context, Vector3f position, float yaw) {
        this.context = context;
        this.position = position.clone();

        node = new Node("main-entrance");
        node.setLocalTranslation(position);
        node.setLocalRotation(new Quaternion().fromAngleAxis(yaw, Vector3f.UNIT_Y));

        Material wood = context.materials.darkWood();
        Material iron = context.materials.iron();
        Material seal = context.materials.emissive(new ColorRGBA(0.55f, 0.08f, 0.06f, 1f), 1.6f);

        float halfWidth = 1.3f;
        float height = 2.8f;
        ProceduralMeshes mesh = context.meshes;

        // Two heavy leaves
        mesh.box(node, "leafL", -halfWidth * 0.5f, height * 0.5f, 0f, halfWidth, height, 0.14f, wood);
        mesh.box(node, "leafR", halfWidth * 0.5f, height * 0.5f, 0f, halfWidth, height, 0.14f, wood);

        // Iron bands
        for (int i = 0; i < 4; i++) {
            float y = 0.35f + i * 0.68f;
            mesh.box(node, "band" + i, 0f, y, 0.09f, halfWidth * 2f, 0.075f, 0.03f, iron);
        }
        // Central seam and lock plate
        mesh.box(node, "seam", 0f, height * 0.5f, 0.085f, 0.05f, height * 0.92f, 0.03f, iron);
        mesh.box(node, "lock", 0f, 1.25f, 0.11f, 0.34f, 0.44f, 0.05f, iron);
        mesh.sphere(node, "keyhole", 0f, 1.32f, 0.15f, 0.05f, seal);

        Geometry collider = new Geometry("entrance-collider", new Box(halfWidth, height * 0.5f, 0.1f));
        collider.setLocalTranslation(0f, height * 0.5f, 0f);
        collider.setMaterial(context.materials.voidBlack());
        collider.setCullHint(Spatial.CullHint.Always);
        RigidBodyControl body = new RigidBodyControl(
                new BoxCollisionShape(new Vector3f(halfWidth, height * 0.5f, 0.1f)), 0f);
        collider.addControl(body);
        node.attachChild(collider);

        context.worldRoot.attachChild(node);
        context.physicsSpace.add(collider);
        node.setUserData(USER_DATA_KEY, this);
    }

    @Override
    public String prompt(PlayerController player) {
        int keys = player.getKeys();
        if (keys >= REQUIRED_KEYS) {
            return "Unseal the main entrance   [E]";
        }
        return "The seal needs " + (REQUIRED_KEYS - keys) + " more ritual key(s)   (" + keys + "/" + REQUIRED_KEYS + ")";
    }

    @Override
    public void interact(PlayerController player) {
        if (player.getKeys() >= REQUIRED_KEYS) {
            context.audio.play3D(ProceduralAudio.Sound.DOOR_CREAK, position, 1.0f, 0.7f);
            player.escape();
        } else {
            context.audio.play3D(ProceduralAudio.Sound.GATE_LOCKED, position, 1.0f, 1.0f);
            player.notify("Four keys. Four locks. The house will not let you leave yet.");
            context.noise(position, 26f);
        }
    }

    @Override
    public Spatial spatial() {
        return node;
    }

    public Vector3f position() {
        return position.clone();
    }
}
