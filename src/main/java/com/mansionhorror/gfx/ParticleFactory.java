package com.mansionhorror.gfx;

import com.jme3.asset.AssetManager;
import com.jme3.effect.ParticleEmitter;
import com.jme3.effect.ParticleMesh;
import com.jme3.effect.influencers.DefaultParticleInfluencer;
import com.jme3.effect.shapes.EmitterSphereShape;
import com.jme3.material.Material;
import com.jme3.material.RenderState;
import com.jme3.math.ColorRGBA;
import com.jme3.math.Vector3f;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Geometry;
import com.jme3.scene.Mesh;
import com.jme3.scene.VertexBuffer;
import com.jme3.util.BufferUtils;

import com.mansionhorror.world.MaterialLibrary;

/**
 * Atmosphere particles: dust motes that drift through the flashlight beam, cold
 * basement embers and the volumetric cone that gives the torch its body.
 */
public final class ParticleFactory {

    private final AssetManager assetManager;
    private final MaterialLibrary materials;

    public ParticleFactory(AssetManager assetManager, MaterialLibrary materials) {
        this.assetManager = assetManager;
        this.materials = materials;
    }

    /** Fine dust that only really shows up when the beam sweeps through it. */
    public ParticleEmitter dust(String name, float radius, ColorRGBA tint) {
        ParticleEmitter emitter = new ParticleEmitter(name, ParticleMesh.Type.Triangle, 90);
        emitter.setShape(new EmitterSphereShape(Vector3f.ZERO, radius));
        emitter.setMaterial(dustMaterial(tint));
        emitter.setGravity(Vector3f.ZERO);
        emitter.setLowLife(4.5f);
        emitter.setHighLife(11f);
        emitter.setParticlesPerSec(9f);
        emitter.setStartSize(0.012f);
        emitter.setEndSize(0.028f);
        ColorRGBA start = tint.clone();
        start.a = 0.22f;
        ColorRGBA end = tint.clone();
        end.a = 0f;
        emitter.setStartColor(start);
        emitter.setEndColor(end);
        DefaultParticleInfluencer influencer = new DefaultParticleInfluencer();
        influencer.setInitialVelocity(new Vector3f(0.012f, 0.006f, 0.012f));
        influencer.setVelocityVariation(0.75f);
        emitter.setParticleInfluencer(influencer);
        emitter.setQueueBucket(RenderQueue.Bucket.Transparent);
        emitter.setShadowMode(RenderQueue.ShadowMode.Off);
        return emitter;
    }

    /** Slow rising embers for the boiler room / ritual vault. */
    public ParticleEmitter embers(String name) {
        ParticleEmitter emitter = new ParticleEmitter(name, ParticleMesh.Type.Triangle, 40);
        emitter.setShape(new EmitterSphereShape(new Vector3f(0f, 0.2f, 0f), 0.7f));
        emitter.setMaterial(dustMaterial(new ColorRGBA(1f, 0.45f, 0.15f, 1f)));
        emitter.setGravity(new Vector3f(0f, 0.22f, 0f));
        emitter.setLowLife(2.2f);
        emitter.setHighLife(5f);
        emitter.setParticlesPerSec(7f);
        emitter.setStartSize(0.02f);
        emitter.setEndSize(0.004f);
        emitter.setStartColor(new ColorRGBA(1f, 0.55f, 0.18f, 0.85f));
        emitter.setEndColor(new ColorRGBA(0.6f, 0.10f, 0.05f, 0f));
        DefaultParticleInfluencer influencer = new DefaultParticleInfluencer();
        influencer.setInitialVelocity(new Vector3f(0f, 0.15f, 0f));
        influencer.setVelocityVariation(0.6f);
        emitter.setParticleInfluencer(influencer);
        emitter.setQueueBucket(RenderQueue.Bucket.Transparent);
        emitter.setShadowMode(RenderQueue.ShadowMode.Off);
        return emitter;
    }

    private Material dustMaterial(ColorRGBA tint) {
        Material material = new Material(assetManager, MaterialLibrary.PARTICLE_DEF);
        material.setTexture("Texture", materials.textures().softDot());
        material.setBoolean("PointSprite", false);
        material.setColor("Color", tint);
        material.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.AlphaAdditive);
        material.getAdditionalRenderState().setDepthWrite(false);
        material.setTransparent(true);
        return material;
    }

    /**
     * Volumetric light shaft: a cone mesh with a vertex-colour alpha falloff,
     * built along the local -Z axis (the camera's forward vector in jME).
     */
    public Geometry lightCone(float length, float radius, ColorRGBA tint) {
        int segments = 18;
        Vector3f[] positions = new Vector3f[segments + 2];
        ColorRGBA[] colors = new ColorRGBA[segments + 2];
        positions[0] = new Vector3f(0f, 0f, -0.05f);
        colors[0] = tint.clone();
        colors[0].a = 0.16f;
        for (int i = 0; i <= segments; i++) {
            float angle = (float) (Math.PI * 2.0 * i / segments);
            positions[i + 1] = new Vector3f((float) Math.cos(angle) * radius, (float) Math.sin(angle) * radius, -length);
            colors[i + 1] = tint.clone();
            colors[i + 1].a = 0.0f;
        }

        int[] indices = new int[segments * 6];
        for (int i = 0; i < segments; i++) {
            int current = i + 1;
            int next = (i + 1) % segments + 1;
            indices[i * 6] = 0;
            indices[i * 6 + 1] = next;
            indices[i * 6 + 2] = current;
            indices[i * 6 + 3] = 0;
            indices[i * 6 + 4] = current;
            indices[i * 6 + 5] = next;
        }

        Mesh mesh = new Mesh();
        mesh.setBuffer(VertexBuffer.Type.Position, 3, BufferUtils.createFloatBuffer(positions));
        mesh.setBuffer(VertexBuffer.Type.Color, 4, BufferUtils.createFloatBuffer(colors));
        mesh.setBuffer(VertexBuffer.Type.Index, 3, BufferUtils.createIntBuffer(indices));
        mesh.setMode(Mesh.Mode.Triangles);
        mesh.setStatic();
        mesh.updateBound();
        mesh.updateCounts();

        Material material = new Material(assetManager, MaterialLibrary.UNSHADED_DEF);
        material.setBoolean("VertexColor", true);
        material.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.Additive);
        material.getAdditionalRenderState().setDepthWrite(false);
        material.getAdditionalRenderState().setFaceCullMode(RenderState.FaceCullMode.Off);
        material.setTransparent(true);

        Geometry geometry = new Geometry("light-cone", mesh);
        geometry.setMaterial(material);
        geometry.setQueueBucket(RenderQueue.Bucket.Transparent);
        geometry.setShadowMode(RenderQueue.ShadowMode.Off);
        return geometry;
    }
}
