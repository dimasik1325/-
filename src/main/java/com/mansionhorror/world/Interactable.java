package com.mansionhorror.world;

import com.jme3.scene.Spatial;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import com.mansionhorror.PlayerController;

/**
 * Anything the player can look at and activate with the interaction key.
 *
 * <p>Interactables are discovered by a ray cast: their root {@link Spatial}
 * carries a small integer handle with the key {@link #USER_DATA_KEY}, and the
 * interaction code walks up the scene graph until it finds one. The handle is
 * resolved through a static registry because jME user data can only hold a
 * fixed set of value types, not arbitrary objects.</p>
 */
public interface Interactable {

    String USER_DATA_KEY = "interactable";

    /** Handles used by {@link #attach} and {@link #find}. */
    Map<Integer, Interactable> REGISTRY = new ConcurrentHashMap<>();

    /** Producer of unique handles for {@link #attach}. */
    AtomicInteger NEXT_HANDLE = new AtomicInteger(1);

    /**
     * Binds an interactable to the spatial used for ray casting.
     *
     * @param spatial the spatial that should answer ray casts
     * @param interactable the object to return when that spatial is hit
     */
    static void attach(Spatial spatial, Interactable interactable) {
        Integer handle = NEXT_HANDLE.getAndIncrement();
        REGISTRY.put(handle, interactable);
        spatial.setUserData(USER_DATA_KEY, handle);
    }

    /** Detaches an interactable so it can no longer be activated. */
    static void detach(Spatial spatial) {
        Object handle = spatial.getUserData(USER_DATA_KEY);
        if (handle instanceof Integer) {
            REGISTRY.remove((Integer) handle);
        }
        spatial.setUserData(USER_DATA_KEY, null);
    }

    /**
     * Finds the interactable bound to a spatial or one of its ancestors.
     *
     * @param spatial the hit spatial (may be null)
     * @return the interactable, or null when the hit belongs to the world
     */
    static Interactable find(Spatial spatial) {
        Spatial current = spatial;
        while (current != null) {
            Object handle = current.getUserData(USER_DATA_KEY);
            if (handle instanceof Integer) {
                Interactable found = REGISTRY.get((Integer) handle);
                if (found != null) {
                    return found;
                }
            }
            current = current.getParent();
        }
        return null;
    }

    /** Forgets every interactable of the previous level (called on restart). */
    static void clearRegistry() {
        REGISTRY.clear();
    }

    /** Text shown in the HUD when the object is in the crosshair. */
    String prompt(PlayerController player);

    /** Called when the player presses the interaction key. */
    void interact(PlayerController player);

    /** Whether the object can currently be used (pickups: only once). */
    default boolean isAvailable() {
        return true;
    }

    /** The spatial used for ray casting. */
    Spatial spatial();
}
