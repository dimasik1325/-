package com.mansionhorror.world;

import com.jme3.asset.AssetManager;
import com.jme3.material.Material;
import com.jme3.material.RenderState;
import com.jme3.math.ColorRGBA;
import com.jme3.texture.Texture;

import java.util.HashMap;
import java.util.Map;

/**
 * Central factory for every material used by the mansion, its props, the player
 * flashlight and the stalker. Materials are cached by name so that the number of
 * shader programs stays small.
 */
public final class MaterialLibrary {

    public static final String PBR_DEF = "Common/MatDefs/Light/PBRLighting.j3md";
    public static final String UNSHADED_DEF = "Common/MatDefs/Misc/Unshaded.j3md";
    public static final String PARTICLE_DEF = "Common/MatDefs/Misc/Particle.j3md";

    private final AssetManager assetManager;
    private final ProceduralTextures textures;
    private final Map<String, Material> cache = new HashMap<>();

    public MaterialLibrary(AssetManager assetManager, ProceduralTextures textures) {
        this.assetManager = assetManager;
        this.textures = textures;
    }

    public ProceduralTextures textures() {
        return textures;
    }

    // ------------------------------------------------------------ architecture

    public Material darkWood() {
        return cache.computeIfAbsent("darkWood", k -> pbr(textures.wood(true), ColorRGBA.White));
    }

    public Material lightWood() {
        return cache.computeIfAbsent("lightWood", k -> pbr(textures.wood(false), ColorRGBA.White));
    }

    public Material wallpaper(ColorRGBA tint) {
        return cache.computeIfAbsent("wallpaper." + tint, k -> pbr(textures.wallpaper(tint), ColorRGBA.White));
    }

    public Material plaster() {
        return cache.computeIfAbsent("plaster", k -> pbr(textures.plaster(), ColorRGBA.White));
    }

    public Material stone() {
        return cache.computeIfAbsent("stone", k -> pbr(textures.stone(), ColorRGBA.White));
    }

    public Material marble() {
        return cache.computeIfAbsent("marble", k -> pbr(textures.marble(), ColorRGBA.White));
    }

    public Material metal() {
        return cache.computeIfAbsent("metal", k -> pbr(textures.metal(), ColorRGBA.White));
    }

    public Material brass() {
        return cache.computeIfAbsent("brass", k -> pbr(textures.metal(), new ColorRGBA(1.0f, 0.78f, 0.36f, 1f)));
    }

    public Material iron() {
        return cache.computeIfAbsent("iron", k -> pbr(textures.metal(), new ColorRGBA(0.55f, 0.57f, 0.62f, 1f)));
    }

    public Material leather() {
        return cache.computeIfAbsent("leather", k -> pbr(textures.leather(), ColorRGBA.White));
    }

    public Material velvet(ColorRGBA tint) {
        return cache.computeIfAbsent("velvet." + tint, k -> pbr(textures.fabric(tint), ColorRGBA.White));
    }

    public Material carpet(ColorRGBA tint) {
        return cache.computeIfAbsent("carpet." + tint, k -> pbr(textures.carpet(tint), ColorRGBA.White));
    }

    public Material bone() {
        return cache.computeIfAbsent("bone", k -> pbr(textures.plaster(), new ColorRGBA(0.86f, 0.82f, 0.70f, 1f)));
    }

    /** Generic PBR material creator. */
    public Material pbr(ProceduralTextures.PbrSet set, ColorRGBA tint) {
        Material material = new Material(assetManager, PBR_DEF);
        material.setTexture("BaseColorMap", set.albedo());
        material.setTexture("NormalMap", set.normal());
        material.setTexture("RoughnessMap", set.roughness());
        material.setFloat("Metallic", set.metallic());
        material.setFloat("Roughness", set.roughnessValue());
        material.setColor("BaseColor", tint);
        // Our procedural normal maps follow the OpenGL convention (green = up).
        material.setFloat("NormalType", 1.0f);
        return material;
    }

    // ------------------------------------------------------------------ FX

    /** Self-lit material; {@code glow} > 0 feeds the bloom pass. */
    public Material emissive(ColorRGBA color, float glow) {
        Material material = new Material(assetManager, UNSHADED_DEF);
        material.setColor("Color", color);
        if (glow > 0f) {
            ColorRGBA glowColor = color.clone();
            glowColor.a = 1f;
            material.setColor("GlowColor", glowColor.mult(glow));
        }
        return material;
    }

    public Material unshaded(ColorRGBA color) {
        Material material = new Material(assetManager, UNSHADED_DEF);
        material.setColor("Color", color);
        return material;
    }

    /** Alpha-blended textured quad (windows, smoke, the flashlight cone). */
    public Material alphaTexture(Texture texture, ColorRGBA tint) {
        Material material = new Material(assetManager, UNSHADED_DEF);
        material.setTexture("ColorMap", texture);
        material.setColor("Color", tint);
        material.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.Alpha);
        material.getAdditionalRenderState().setDepthWrite(false);
        material.getAdditionalRenderState().setFaceCullMode(RenderState.FaceCullMode.Off);
        material.setTransparent(true);
        return material;
    }

    /** Additive glow quad used for dust motes and the volumetric light cone. */
    public Material additiveTexture(Texture texture, ColorRGBA tint) {
        Material material = new Material(assetManager, UNSHADED_DEF);
        material.setTexture("ColorMap", texture);
        material.setColor("Color", tint);
        material.setColor("GlowColor", tint.mult(0.6f));
        material.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.Additive);
        material.getAdditionalRenderState().setDepthWrite(false);
        material.getAdditionalRenderState().setFaceCullMode(RenderState.FaceCullMode.Off);
        material.setTransparent(true);
        return material;
    }

    public Material particle(ColorRGBA tint) {
        Material material = new Material(assetManager, PARTICLE_DEF);
        material.setTexture("Texture", textures.softDot());
        material.setBoolean("PointSprite", false);
        material.setColor("Color", tint);
        material.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.Alpha);
        material.getAdditionalRenderState().setDepthWrite(false);
        material.setTransparent(true);
        return material;
    }

    /** Glowing window pane: dark blue glass that the moonlight leaks through. */
    public Material windowGlass() {
        return cache.computeIfAbsent("windowGlass", k -> {
            Material material = new Material(assetManager, UNSHADED_DEF);
            material.setTexture("ColorMap", textures.moonSky());
            material.setColor("Color", new ColorRGBA(0.20f, 0.30f, 0.48f, 1f));
            material.setColor("GlowColor", new ColorRGBA(0.16f, 0.26f, 0.42f, 1f));
            return material;
        });
    }

    /** Black, non reflective material used for the void beyond the mansion. */
    public Material voidBlack() {
        return cache.computeIfAbsent("void", k -> unshaded(ColorRGBA.Black));
    }
}
