package com.mansionhorror;

import com.jme3.asset.AssetManager;
import com.jme3.bounding.BoundingBox;
import com.jme3.bounding.BoundingVolume;
import com.jme3.math.Vector3f;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Bridges the {@link SketchfabAssetLoader} and the game.
 *
 * <p>Models are loaded once on the render thread, normalised (scaled to a
 * sensible real-world height, recentred, dropped onto the floor) and then handed
 * out as clones. When a role has no online model the {@code instance()} method
 * returns {@code null} and the caller uses procedural geometry instead.</p>
 */
public final class ModelLibrary {

    private final SketchfabAssetLoader loader;
    private final AssetManager assetManager;
    private final Map<SketchfabAssetLoader.Role, Spatial> cache = new EnumMap<>(SketchfabAssetLoader.Role.class);
    private final Set<SketchfabAssetLoader.Role> failed = EnumSet.noneOf(SketchfabAssetLoader.Role.class);

    public ModelLibrary(SketchfabAssetLoader loader, AssetManager assetManager) {
        this.loader = loader;
        this.assetManager = assetManager;
    }

    public boolean has(SketchfabAssetLoader.Role role) {
        return template(role) != null;
    }

    /**
     * @return a fresh clone of the online model, or {@code null} when the game
     *         has to fall back to procedural geometry
     */
    public Spatial instance(SketchfabAssetLoader.Role role) {
        Spatial template = template(role);
        if (template == null) {
            return null;
        }
        Spatial clone = template.clone();
        clone.setName(role.folder);
        return clone;
    }

    private Spatial template(SketchfabAssetLoader.Role role) {
        Spatial cached = cache.get(role);
        if (cached != null) {
            return cached;
        }
        if (failed.contains(role)) {
            return null;
        }
        Spatial loaded = loader.loadSpatial(role, assetManager);
        if (loaded == null) {
            failed.add(role);
            return null;
        }
        try {
            Spatial normalised = normalise(loaded, role.targetHeight);
            normalised.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
            cache.put(role, normalised);
            return normalised;
        } catch (RuntimeException ex) {
            failed.add(role);
            System.err.println("[models] could not normalise " + role + ": " + ex.getMessage());
            return null;
        }
    }

    /** Scales an arbitrary glTF model so that it is {@code targetHeight} tall. */
    private static Spatial normalise(Spatial spatial, float targetHeight) {
        Node holder = new Node("model-holder");
        holder.attachChild(spatial);
        holder.updateGeometricState();

        BoundingBox bounds = new BoundingBox();
        accumulate(spatial, bounds);
        if (bounds.getYExtent() <= 0.0001f || Float.isNaN(bounds.getYExtent())) {
            return spatial;
        }
        float height = bounds.getYExtent() * 2f;
        float scale = targetHeight / height;

        Vector3f center = bounds.getCenter();
        spatial.setLocalScale(scale);
        spatial.setLocalTranslation(
                -center.x * scale,
                -bounds.getMin(null).y * scale,
                -center.z * scale);
        holder.detachChild(spatial);
        return spatial;
    }

    private static void accumulate(Spatial spatial, BoundingBox target) {
        if (spatial instanceof Geometry geometry) {
            BoundingVolume volume = geometry.getWorldBound();
            if (volume != null) {
                target.mergeLocal(volume);
            }
        } else if (spatial instanceof Node node) {
            for (Spatial child : node.getChildren()) {
                accumulate(child, target);
            }
        }
    }
}
