package com.mansionhorror.world;

import com.jme3.scene.Spatial;

import com.mansionhorror.PlayerController;

/**
 * Anything the player can look at and activate with the interaction key.
 *
 * <p>Interactables are discovered by a ray cast: their root {@link Spatial}
 * carries a user-data entry with the key {@link #USER_DATA_KEY} and the
 * interaction code walks up the scene graph until it finds one.</p>
 */
public interface Interactable {

    String USER_DATA_KEY = "interactable";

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
