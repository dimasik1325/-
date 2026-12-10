package com.mansionhorror.gfx;

import com.jme3.asset.AssetManager;
import com.jme3.material.Material;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.post.Filter;
import com.jme3.renderer.RenderManager;
import com.jme3.renderer.ViewPort;

/**
 * Custom post-processing filter: darkened, tinted screen edges plus animated
 * film grain. jMonkeyEngine 3.6 no longer ships a vignette filter, so this one
 * carries its own GLSL ({@code Common/MatDefs/Horror/Vignette.j3md}).
 *
 * <p>The tint is driven by gameplay: it bleeds blood red as the stalker closes
 * in, which is the main "danger" feedback of the game.</p>
 */
public final class VignetteFilter extends Filter {

    private float intensity = 0.85f;
    private float softness = 0.55f;
    private float grain = 0.055f;
    private float time;
    private final ColorRGBA color = new ColorRGBA(0.42f, 0.02f, 0.02f, 0.0f);

    public VignetteFilter() {
        super("HorrorVignette");
    }

    @Override
    protected void initFilter(AssetManager manager, RenderManager renderManager, ViewPort vp, int w, int h) {
        material = new Material(manager, "Common/MatDefs/Horror/Vignette.j3md");
        material.setFloat("Intensity", intensity);
        material.setFloat("Softness", softness);
        material.setFloat("Grain", grain);
        material.setFloat("Time", 0f);
        material.setColor("Color", color);
    }

    @Override
    protected Material getMaterial() {
        return material;
    }

    /** 0 = no vignette, 1 = heavy. */
    public void setIntensity(float intensity) {
        this.intensity = FastMath.clamp(intensity, 0f, 2f);
        if (material != null) {
            material.setFloat("Intensity", this.intensity);
        }
    }

    public void setSoftness(float softness) {
        this.softness = FastMath.clamp(softness, 0.05f, 0.95f);
        if (material != null) {
            material.setFloat("Softness", this.softness);
        }
    }

    public void setGrain(float grain) {
        this.grain = FastMath.clamp(grain, 0f, 0.4f);
        if (material != null) {
            material.setFloat("Grain", this.grain);
        }
    }

    /** Blood tint: alpha 0 .. 1. */
    public void setTint(ColorRGBA tint) {
        color.set(tint);
        if (material != null) {
            material.setColor("Color", color);
        }
    }

    /** Advances the grain animation; call once per frame. */
    public void update(float tpf) {
        time += tpf;
        if (material != null) {
            material.setFloat("Time", time);
        }
    }
}
