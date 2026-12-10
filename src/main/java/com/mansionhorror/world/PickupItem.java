package com.mansionhorror.world;

import com.jme3.math.FastMath;
import com.jme3.math.Vector3f;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;

import com.mansionhorror.PlayerController;
import com.mansionhorror.ProceduralAudio;
import com.mansionhorror.SketchfabAssetLoader;

/**
 * Collectable world item: a ritual key, a spare battery or a page of lore.
 * Items gently float and rotate so that they read as "interactive" even in near
 * total darkness, and they are removed from the scene once taken.
 */
public final class PickupItem implements Interactable {

    public enum Kind {
        KEY("Ritual key"),
        BATTERY("Spare battery"),
        NOTE("Torn journal page");

        public final String title;

        Kind(String title) {
            this.title = title;
        }
    }

    private final WorldContext context;
    private final Kind kind;
    private final Node node;
    private final Vector3f basePosition;
    private final String noteTitle;
    private final String noteBody;
    private final float phase;

    private boolean collected;

    public PickupItem(WorldContext context, Kind kind, Vector3f position, float yaw,
                      String noteTitle, String noteBody) {
        this.context = context;
        this.kind = kind;
        this.basePosition = position.clone();
        this.noteTitle = noteTitle;
        this.noteBody = noteBody;
        this.phase = (position.x * 0.7f + position.z * 1.3f) % FastMath.TWO_PI;

        node = new Node("pickup-" + kind.name().toLowerCase() + "-" + (int) (position.x * 10));
        node.setLocalTranslation(position);
        node.setLocalRotation(new com.jme3.math.Quaternion().fromAngleAxis(yaw, Vector3f.UNIT_Y));

        Spatial visual = buildVisual();
        node.attachChild(visual);
        context.worldRoot.attachChild(node);
        node.setUserData(USER_DATA_KEY, this);
    }

    private Spatial buildVisual() {
        switch (kind) {
            case KEY: {
                Spatial model = context.models.instance(SketchfabAssetLoader.Role.KEY);
                return model != null ? model : context.meshes.keyProp();
            }
            case BATTERY: {
                Spatial model = context.models.instance(SketchfabAssetLoader.Role.BATTERY);
                if (model != null) {
                    return model;
                }
                Node holder = new Node("battery-holder");
                Spatial battery = context.meshes.batteryProp();
                battery.setLocalTranslation(0f, 0.05f, 0f);
                holder.attachChild(battery);
                return holder;
            }
            default: {
                Node holder = new Node("note-holder");
                holder.attachChild(context.meshes.noteProp());
                return holder;
            }
        }
    }

    /** Animates the item; called once per frame by the mansion. */
    public void update(float tpf, float clock) {
        if (collected) {
            return;
        }
        float bob = FastMath.sin(clock * 1.7f + phase) * 0.035f;
        node.setLocalTranslation(basePosition.x, basePosition.y + bob, basePosition.z);
        node.rotate(0f, tpf * 1.1f, 0f);
        node.setShadowMode(RenderQueue.ShadowMode.Off);
    }

    @Override
    public String prompt(PlayerController player) {
        switch (kind) {
            case KEY:
                return "Take the " + noteTitle + "   [E]";
            case BATTERY:
                return "Take the spare battery   [E]";
            default:
                return "Read the journal page   [E]";
        }
    }

    @Override
    public void interact(PlayerController player) {
        if (collected) {
            return;
        }
        collected = true;
        node.removeFromParent();
        node.setUserData(USER_DATA_KEY, null);

        switch (kind) {
            case KEY:
                player.collectKey(noteTitle);
                context.audio.play3D(ProceduralAudio.Sound.KEY_PICKUP, basePosition, 0.9f, 1.0f);
                break;
            case BATTERY:
                player.collectBattery();
                context.audio.play3D(ProceduralAudio.Sound.BATTERY_PICKUP, basePosition, 0.8f, 1.0f);
                break;
            default:
                player.readNote(noteTitle, noteBody);
                context.audio.play3D(ProceduralAudio.Sound.PAPER, basePosition, 0.6f, 1.0f);
                break;
        }
    }

    @Override
    public boolean isAvailable() {
        return !collected;
    }

    @Override
    public Spatial spatial() {
        return node;
    }

    public boolean isCollected() {
        return collected;
    }

    public Kind kind() {
        return kind;
    }
}
