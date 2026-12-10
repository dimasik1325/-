package com.mansionhorror.world;

import com.jme3.asset.AssetManager;
import com.jme3.bullet.PhysicsSpace;
import com.jme3.math.Vector3f;
import com.jme3.scene.Node;

import com.mansionhorror.ModelLibrary;
import com.mansionhorror.ProceduralAudio;

/**
 * Bundle of services that the world builders need. Keeping them together avoids
 * six-argument constructors all over the {@code world} package.
 */
public final class WorldContext {

    /** Receives loud events (footsteps, creaks, screams) for the stalker AI. */
    public interface NoiseListener {
        void onNoise(Vector3f position, float loudness);
    }

    public final AssetManager assetManager;
    public final PhysicsSpace physicsSpace;
    public final MaterialLibrary materials;
    public final ProceduralMeshes meshes;
    public final ProceduralAudio audio;
    public final ModelLibrary models;
    public final NoiseListener noiseListener;
    public final Node worldRoot;

    public WorldContext(AssetManager assetManager,
                        PhysicsSpace physicsSpace,
                        MaterialLibrary materials,
                        ProceduralMeshes meshes,
                        ProceduralAudio audio,
                        ModelLibrary models,
                        NoiseListener noiseListener,
                        Node worldRoot) {
        this.assetManager = assetManager;
        this.physicsSpace = physicsSpace;
        this.materials = materials;
        this.meshes = meshes;
        this.audio = audio;
        this.models = models;
        this.noiseListener = noiseListener;
        this.worldRoot = worldRoot;
    }

    public void noise(Vector3f position, float loudness) {
        if (noiseListener != null) {
            noiseListener.onNoise(position, loudness);
        }
    }
}
