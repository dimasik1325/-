package com.mansionhorror.world;

import com.jme3.light.DirectionalLight;
import com.jme3.math.Vector3f;
import com.jme3.scene.Node;

import java.util.ArrayList;
import java.util.List;

/**
 * Live view of the generated mansion: the scene-graph root plus every gameplay
 * object that needs per-frame attention.
 */
public final class Mansion {

    public final Node root;
    public final NavGraph navigation;
    public final List<Door> doors;
    public final List<HideSpot> hideSpots;
    public final List<PickupItem> pickups;
    public final List<Vector3f> dustAnchors;
    public final Vector3f playerSpawn;
    public final Vector3f stalkerSpawn;
    public final Vector3f exitPosition;
    public final DirectionalLight moonLight;

    private float clock;

    public Mansion(Node root, NavGraph navigation, List<Door> doors, List<HideSpot> hideSpots,
                   List<PickupItem> pickups, List<Vector3f> dustAnchors,
                   Vector3f playerSpawn, Vector3f stalkerSpawn, Vector3f exitPosition,
                   DirectionalLight moonLight) {
        this.root = root;
        this.navigation = navigation;
        this.doors = doors;
        this.hideSpots = hideSpots;
        this.pickups = pickups;
        this.dustAnchors = dustAnchors;
        this.playerSpawn = playerSpawn;
        this.stalkerSpawn = stalkerSpawn;
        this.exitPosition = exitPosition;
        this.moonLight = moonLight;
    }

    public void update(float tpf) {
        clock += tpf;
        for (Door door : doors) {
            door.update(tpf);
        }
        for (PickupItem pickup : pickups) {
            pickup.update(tpf, clock);
        }
    }

    /** Doors close to a moving creature are pushed open (with a creak). */
    public void openDoorsNear(Vector3f position, float radius) {
        for (Door door : doors) {
            if (!door.isOpen() && door.distanceTo(position) < radius) {
                door.forceOpen();
            }
        }
    }

    public List<Interactable> interactables() {
        List<Interactable> result = new ArrayList<>();
        result.addAll(doors);
        result.addAll(hideSpots);
        for (PickupItem pickup : pickups) {
            if (!pickup.isCollected()) {
                result.add(pickup);
            }
        }
        return result;
    }

    public float clock() {
        return clock;
    }
}
