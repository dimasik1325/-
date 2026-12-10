package com.mansionhorror.world;

import com.jme3.light.PointLight;
import com.jme3.math.ColorRGBA;
import com.jme3.renderer.RenderManager;
import com.jme3.renderer.ViewPort;
import com.jme3.scene.control.AbstractControl;

import java.util.Random;

/**
 * Drives the electrical instability of a {@link PointLight}: a subtle mains hum
 * plus occasional brown-outs and hard drop-outs. The control also modulates the
 * attached emissive geometry's material glow, so bulbs visibly die.
 */
public final class LightFlicker extends AbstractControl {

    private final PointLight light;
    private final ColorRGBA baseColor;
    private final Random random;
    private final float instability;

    private float time;
    private float nextEvent;
    private float dropout;
    private float hum;

    public LightFlicker(PointLight light, long seed, float instability) {
        this.light = light;
        this.baseColor = light.getColor().clone();
        this.random = new Random(seed);
        this.instability = instability;
        this.nextEvent = 1.5f + random.nextFloat() * 5f;
    }

    @Override
    protected void controlUpdate(float tpf) {
        time += tpf;
        hum = 0.94f + 0.06f * (float) Math.sin(time * 47.0) * (float) Math.sin(time * 13.7);

        nextEvent -= tpf;
        if (nextEvent <= 0f) {
            nextEvent = 0.6f + random.nextFloat() * (6.5f / Math.max(0.2f, instability));
            if (random.nextFloat() < 0.25f * instability) {
                dropout = 0.06f + random.nextFloat() * 0.22f;
            }
        }
        if (dropout > 0f) {
            dropout = Math.max(0f, dropout - tpf);
            hum *= 0.08f;
        }

        float intensity = hum;
        ColorRGBA color = baseColor.mult(intensity * intensity);
        color.a = 1f;
        light.setColor(color);
    }

    @Override
    protected void controlRender(RenderManager rm, ViewPort vp) {
        // no rendering needed
    }

    public float currentIntensity() {
        return hum;
    }
}
