package com.mansionhorror.gfx;

import com.jme3.asset.AssetManager;
import com.jme3.light.DirectionalLight;
import com.jme3.light.SpotLight;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.post.FilterPostProcessor;
import com.jme3.post.filters.BloomFilter;
import com.jme3.post.filters.FXAAFilter;
import com.jme3.post.filters.FogFilter;
import com.jme3.renderer.Camera;
import com.jme3.renderer.ViewPort;
import com.jme3.shadow.DirectionalLightShadowRenderer;
import com.jme3.shadow.EdgeFilteringMode;
import com.jme3.shadow.SpotLightShadowRenderer;

/**
 * Owns every full-screen effect and the two shadow maps of the game.
 *
 * <p>Installed once; afterwards gameplay only nudges a handful of uniforms
 * (danger tint, damage flash, bloom pulse), which keeps the frame cost stable.</p>
 */
public final class PostFX {

    private static final ColorRGBA FOG_COLOR = new ColorRGBA(0.020f, 0.023f, 0.032f, 1f);
    private static final ColorRGBA DANGER_COLOR = new ColorRGBA(0.42f, 0.02f, 0.02f, 1f);

    private final AssetManager assetManager;
    private final ViewPort viewPort;
    private final Camera camera;
    private final int quality;

    private FilterPostProcessor processor;
    private VignetteFilter vignette;
    private BloomFilter bloom;
    private FogFilter fog;
    private FXAAFilter fxaa;

    private DirectionalLightShadowRenderer moonShadow;
    private SpotLightShadowRenderer torchShadow;
    private SpotLight torchLight;

    private float danger;
    private float damageFlash;
    private float pulse;

    public PostFX(AssetManager assetManager, ViewPort viewPort, Camera camera, int quality) {
        this.assetManager = assetManager;
        this.viewPort = viewPort;
        this.camera = camera;
        this.quality = quality;
    }

    /** Builds the filter chain. Call once, after the viewport exists. */
    public void install() {
        processor = new FilterPostProcessor(assetManager);
        if (quality >= 2) {
            processor.setNumSamples(4);
        }

        fog = new FogFilter();
        fog.setFogColor(FOG_COLOR);
        fog.setFogDensity(1.45f);
        fog.setFogDistance(42f);
        processor.addFilter(fog);

        bloom = new BloomFilter();
        bloom.setBloomIntensity(1.45f + 0.35f * quality);
        bloom.setExposurePower(4.2f);
        bloom.setExposureCutOff(0.0f);
        bloom.setBlurScale(1.6f);
        bloom.setDownSamplingFactor(2f);
        processor.addFilter(bloom);

        vignette = new VignetteFilter();
        vignette.setIntensity(0.95f);
        vignette.setSoftness(0.62f);
        vignette.setGrain(0.05f);
        processor.addFilter(vignette);

        fxaa = new FXAAFilter();
        processor.addFilter(fxaa);

        viewPort.addProcessor(processor);
    }

    /** Directional moon shadows (only on medium/high quality). */
    public void bindMoon(DirectionalLight moon) {
        if (quality == 0 || moon == null) {
            return;
        }
        int size = quality >= 2 ? 2048 : 1024;
        moonShadow = new DirectionalLightShadowRenderer(assetManager, size, 2);
        moonShadow.setLight(moon);
        moonShadow.setShadowIntensity(0.72f);
        moonShadow.setEdgeFilteringMode(EdgeFilteringMode.PCF4);
        moonShadow.setShadowZExtend(45f);
        moonShadow.setShadowZFadeLength(12f);
        viewPort.addProcessor(moonShadow);
    }

    /** Binds (or rebinds) the flashlight spotlight to a shadow renderer. */
    public void bindTorch(SpotLight light) {
        if (light == null) {
            return;
        }
        this.torchLight = light;
        if (torchShadow == null) {
            torchShadow = new SpotLightShadowRenderer(assetManager, quality >= 2 ? 1024 : 512);
            torchShadow.setShadowIntensity(0.65f);
            torchShadow.setEdgeFilteringMode(EdgeFilteringMode.PCF4);
            torchShadow.setShadowZExtend(28f);
            torchShadow.setShadowZFadeLength(8f);
            viewPort.addProcessor(torchShadow);
        }
        torchShadow.setLight(light);
    }

    /**
     * Per-frame update.
     *
     * @param tpf          frame time
     * @param dangerLevel  0..1, drives the blood tint and vignette pressure
     * @param damage       decaying 0..1 flash for hits / jumpscares
     */
    public void update(float tpf, float dangerLevel, float damage) {
        danger = FastMath.interpolateLinear(FastMath.clamp(6f * tpf, 0f, 1f), danger, FastMath.clamp(dangerLevel, 0f, 1f));
        damageFlash = FastMath.interpolateLinear(FastMath.clamp(2.5f * tpf, 0f, 1f), damageFlash, FastMath.clamp(damage, 0f, 1f));

        if (vignette != null) {
            vignette.update(tpf);
            vignette.setIntensity(0.85f + 0.55f * danger + 0.9f * damageFlash);
            ColorRGBA tint = DANGER_COLOR.clone();
            tint.a = 0.10f + 0.55f * danger + 0.75f * damageFlash;
            vignette.setTint(tint);
            vignette.setGrain(0.045f + 0.09f * danger);
        }
        if (bloom != null) {
            pulse = 1.35f + 0.28f * (float) Math.sin(System.nanoTime() * 1.1e-9);
            bloom.setBloomIntensity(Math.max(0.9f, pulse + 0.65f * damageFlash));
        }
    }

    public void setDamageFlash(float amount) {
        damageFlash = FastMath.clamp(amount, 0f, 1f);
    }

    public float danger() {
        return danger;
    }

    public VignetteFilter vignette() {
        return vignette;
    }

    public Camera camera() {
        return camera;
    }

    public SpotLight torchLight() {
        return torchLight;
    }

    public void cleanup() {
        if (processor != null) {
            viewPort.removeProcessor(processor);
            processor = null;
        }
        if (moonShadow != null) {
            viewPort.removeProcessor(moonShadow);
            moonShadow = null;
        }
        if (torchShadow != null) {
            viewPort.removeProcessor(torchShadow);
            torchShadow = null;
        }
    }
}
