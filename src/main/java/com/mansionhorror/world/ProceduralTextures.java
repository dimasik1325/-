package com.mansionhorror.world;

import com.jme3.math.ColorRGBA;
import com.jme3.texture.Image;
import com.jme3.texture.Texture;
import com.jme3.texture.Texture2D;
import com.jme3.texture.plugins.AWTLoader;

import java.awt.image.BufferedImage;
import java.util.HashMap;
import java.util.Map;

/**
 * Runtime PBR texture synthesis.
 *
 * <p>Every material in the procedural fallback set gets an albedo map, a normal
 * map derived from a height field (Sobel filter) and a roughness map. Textures
 * are generated once and cached, which keeps the whole game self contained: no
 * image files are required on disk.</p>
 */
public final class ProceduralTextures {

    /** Albedo + normal + roughness triple, plus the scalar material factors. */
    public record PbrSet(Texture2D albedo, Texture2D normal, Texture2D roughness,
                         float metallic, float roughnessValue) {
    }

    private static final int DEFAULT_SIZE = 512;

    private final Map<String, PbrSet> pbrCache = new HashMap<>();
    private final Map<String, Texture2D> textureCache = new HashMap<>();
    private final AWTLoader awtLoader = new AWTLoader();

    // ------------------------------------------------------------------ PBR sets

    public PbrSet wood(boolean dark) {
        String key = dark ? "wood.dark" : "wood.light";
        return pbrCache.computeIfAbsent(key, k -> {
            Surface s = new Surface(DEFAULT_SIZE, 9);
            int plankHeight = 74;
            for (int y = 0; y < s.size; y++) {
                int plank = y / plankHeight;
                int plankY = y % plankHeight;
                float plankTone = 0.86f + 0.22f * hash(plank, 7, 3);
                boolean seam = plankY < 3 || plankY > plankHeight - 3;
                for (int x = 0; x < s.size; x++) {
                    int offset = (int) (hash(plank, 11, 5) * 140);
                    float grain = fbm((x + offset) * 0.020f, (y + offset) * 0.34f, 21 + plank, 4);
                    float fine = fbm((x + offset) * 0.12f, (y + offset) * 0.9f, 31 + plank, 3);
                    float knot = Math.max(0f, 1f - length(((x + offset) % 256) - 128f, plankY - plankHeight * 0.5f) / 34f);
                    float v = plankTone * (0.72f + 0.42f * grain) * (0.92f + 0.16f * fine);
                    v -= knot * 0.35f;
                    v = seam || (x % 190 < 2) ? v * 0.42f : v;
                    float base = dark ? 0.155f : 0.30f;
                    float r = clamp(base * v * (dark ? 0.86f : 1.10f));
                    float g = clamp(base * v * (dark ? 0.62f : 0.80f));
                    float b = clamp(base * v * (dark ? 0.42f : 0.52f));
                    s.set(x, y, r, g, b, 0.25f + 0.75f * (seam ? 0.15f : grain) - knot * 0.1f,
                            0.42f + 0.18f * fine + 0.12f * knot);
                }
            }
            return build(s, 1.6f, 0.02f, 0.72f);
        });
    }

    public PbrSet wallpaper(ColorRGBA base) {
        String key = "wallpaper." + base;
        return pbrCache.computeIfAbsent(key, k -> {
            Surface s = new Surface(DEFAULT_SIZE, 13);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float u = x / (float) s.size;
                    float v = y / (float) s.size;
                    // vertical damask stripes
                    float stripe = 0.5f + 0.5f * (float) Math.sin(u * Math.PI * 16.0);
                    float damask = 0.5f + 0.5f * (float) Math.sin(u * Math.PI * 32.0 + Math.sin(v * Math.PI * 6.0) * 1.7);
                    float motif = stripe * 0.35f + damask * 0.15f;
                    float stain = fbm(u * 3.4f, v * 3.1f, 71, 5);
                    float peel = fbm(u * 7.0f, v * 6.2f, 91, 4);
                    float grime = fbm(u * 22f, v * 20f, 101, 3);
                    float shade = 0.80f + 0.28f * motif - 0.32f * Math.max(0f, stain - 0.55f)
                            - 0.18f * Math.max(0f, grime - 0.6f);
                    float rr = base.r * shade;
                    float gg = base.g * shade * (0.97f + 0.05f * motif);
                    float bb = base.b * shade * 1.04f;
                    if (peel > 0.72f) { // water damage / exposed plaster
                        float p = (peel - 0.72f) / 0.28f;
                        rr = rr * (1 - p) + 0.30f * p;
                        gg = gg * (1 - p) + 0.28f * p;
                        bb = bb * (1 - p) + 0.25f * p;
                    }
                    s.set(x, y, clamp(rr), clamp(gg), clamp(bb),
                            0.35f + 0.5f * motif - 0.25f * stain - 0.12f * peel,
                            0.78f + 0.16f * grime + 0.12f * peel);
                }
            }
            return build(s, 1.1f, 0.0f, 0.9f);
        });
    }

    public PbrSet plaster() {
        return pbrCache.computeIfAbsent("plaster", k -> {
            Surface s = new Surface(DEFAULT_SIZE, 17);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float u = x / (float) s.size;
                    float v = y / (float) s.size;
                    float n = fbm(u * 8.2f, v * 8.4f, 23, 5);
                    float fine = fbm(u * 44f, v * 42f, 29, 3);
                    float crack = Math.abs(fbm(u * 5.0f, v * 5.0f, 37, 6) - 0.5f);
                    float crackLine = crack < 0.018f ? 0.42f : 1.0f;
                    float shade = (0.78f + 0.24f * n - 0.10f * fine) * crackLine;
                    s.set(x, y, clamp(0.60f * shade), clamp(0.57f * shade), clamp(0.52f * shade),
                            0.6f - crackLine * 0.35f + 0.2f * n,
                            0.86f + 0.1f * fine);
                }
            }
            return build(s, 1.0f, 0.0f, 0.92f);
        });
    }

    public PbrSet stone() {
        return pbrCache.computeIfAbsent("stone", k -> {
            Surface s = new Surface(DEFAULT_SIZE, 19);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float u = x / (float) s.size;
                    float v = y / (float) s.size;
                    float n = fbm(u * 6.5f, v * 6.5f, 41, 6);
                    float gravel = fbm(u * 62f, v * 60f, 43, 3);
                    float blotch = fbm(u * 2.1f, v * 2.4f, 47, 4);
                    float shade = 0.55f + 0.42f * n + 0.13f * gravel - 0.18f * Math.max(0f, blotch - 0.6f);
                    s.set(x, y, clamp(0.36f * shade), clamp(0.36f * shade), clamp(0.35f * shade),
                            0.45f + 0.55f * gravel, 0.88f + 0.1f * gravel);
                }
            }
            return build(s, 2.0f, 0.0f, 0.95f);
        });
    }

    public PbrSet marble() {
        return pbrCache.computeIfAbsent("marble", k -> {
            Surface s = new Surface(DEFAULT_SIZE, 23);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float u = x / (float) s.size;
                    float v = y / (float) s.size;
                    float t = fbm(u * 3.0f, v * 3.0f, 53, 6);
                    float vein = Math.abs((float) Math.sin((u * 7.0 + v * 3.0 + t * 2.6) * Math.PI));
                    vein = (float) Math.pow(vein, 0.35);
                    float shade = 0.72f + 0.28f * vein - 0.10f * t;
                    s.set(x, y, clamp(0.64f * shade + 0.12f), clamp(0.63f * shade + 0.11f), clamp(0.60f * shade + 0.10f),
                            0.6f - vein * 0.3f, 0.30f + 0.25f * t);
                }
            }
            return build(s, 0.9f, 0.0f, 0.35f);
        });
    }

    public PbrSet fabric(ColorRGBA base) {
        String key = "fabric." + base;
        return pbrCache.computeIfAbsent(key, k -> {
            Surface s = new Surface(256, 29);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float weave = (float) (Math.sin(x * 1.6) * Math.sin(y * 1.6)) * 0.5f + 0.5f;
                    float wear = fbm(x * 0.02f, y * 0.02f, 57, 4);
                    float shade = 0.70f + 0.20f * weave + 0.18f * wear;
                    s.set(x, y, clamp(base.r * shade), clamp(base.g * shade), clamp(base.b * shade),
                            0.35f + 0.4f * weave, 0.88f + 0.1f * wear);
                }
            }
            return build(s, 0.8f, 0.0f, 0.95f);
        });
    }

    public PbrSet carpet(ColorRGBA base) {
        String key = "carpet." + base;
        return pbrCache.computeIfAbsent(key, k -> {
            Surface s = new Surface(256, 31);
            for (int y = 0; y < s.size; y++) {
                for (int x = 0; x < s.size; x++) {
                    float u = x / 256f;
                    float v = y / 256f;
                    float pile = fbm(u * 90f, v * 90f, 61, 3);
                    float border = (u < 0.08f || u > 0.92f || v < 0.08f || v > 0.92f) ? 0.65f : 1.0f;
                    float motif = 0.5f + 0.5f * (float) Math.sin(u * Math.PI * 12) * (float) Math.sin(v * Math.PI * 12);
                    float shade = (0.68f + 0.32f * pile + 0.06f * motif) * border;
                    s.set(x, y, clamp(base.r * shade), clamp(base.g * shade), clamp(base.b * shade),
                            0.3f + 0.5f * pile, 0.95f);
                }
            }
            return build(s, 1.0f, 0.0f, 0.96f);
        });
    }

    public PbrSet metal() {
        return pbrCache.computeIfAbsent("metal", k -> {
            Surface s = new Surface(256, 37);
            for (int y = 0; y < 256; y++) {
                for (int x = 0; x < 256; x++) {
                    float brushed = fbm(x * 0.9f, y * 0.02f, 67, 4);
                    float rust = Math.max(0f, fbm(x * 0.02f, y * 0.02f, 71, 5) - 0.58f) * 2.6f;
                    float shade = 0.42f + 0.42f * brushed;
                    float r = clamp(shade * 0.42f + rust * 0.28f);
                    float g = clamp(shade * 0.40f + rust * 0.16f);
                    float b = clamp(shade * 0.40f + rust * 0.06f);
                    s.set(x, y, r, g, b, 0.5f + 0.3f * brushed, 0.35f + 0.5f * rust);
                }
            }
            return build(s, 0.8f, 0.85f, 0.42f);
        });
    }

    public PbrSet leather() {
        return pbrCache.computeIfAbsent("leather", k -> {
            Surface s = new Surface(256, 43);
            for (int y = 0; y < 256; y++) {
                for (int x = 0; x < 256; x++) {
                    float grain = fbm(x * 0.06f, y * 0.06f, 73, 4);
                    float crack = Math.abs(fbm(x * 0.03f, y * 0.03f, 79, 5) - 0.5f);
                    float line = crack < 0.02f ? 0.45f : 1.0f;
                    float shade = (0.42f + 0.4f * grain) * line;
                    s.set(x, y, clamp(0.20f * shade * 1.6f), clamp(0.11f * shade * 1.6f), clamp(0.065f * shade * 1.6f),
                            0.5f + 0.4f * grain, 0.62f + 0.2f * grain);
                }
            }
            return build(s, 1.4f, 0.0f, 0.65f);
        });
    }

    // ------------------------------------------------------- utility textures

    /** 1x1 pure white RGB texture, handy for HUD quads and untextured materials. */
    public Texture2D white() {
        return textureCache.computeIfAbsent("white", k -> {
            BufferedImage img = new BufferedImage(2, 2, BufferedImage.TYPE_INT_ARGB);
            for (int y = 0; y < 2; y++) {
                for (int x = 0; x < 2; x++) {
                    img.setRGB(x, y, 0xFFFFFFFF);
                }
            }
            return wrap(awtLoader.load(img, false), Texture.WrapMode.EdgeClamp);
        });
    }

    /** Soft radial sprite used for dust motes, light glows and the flashlight beam. */
    public Texture2D softDot() {
        return textureCache.computeIfAbsent("softDot", k -> {
            int size = 128;
            BufferedImage img = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
            float half = size * 0.5f;
            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float d = length(x - half + 0.5f, y - half + 0.5f) / half;
                    float a = clamp(1f - d);
                    a = a * a * (3f - 2f * a);
                    int alpha = (int) (a * 255);
                    int value = (alpha << 24) | 0xFFFFFF;
                    img.setRGB(x, y, value);
                }
            }
            return wrap(awtLoader.load(img, false), Texture.WrapMode.EdgeClamp);
        });
    }

    /** Cold, cloudy equirectangular night sky with a sickly moon. */
    public Texture2D moonSky() {
        return textureCache.computeIfAbsent("moonSky", k -> {
            int w = 1024;
            int h = 512;
            BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
            for (int y = 0; y < h; y++) {
                float v = y / (float) h;
                for (int x = 0; x < w; x++) {
                    float u = x / (float) w;
                    float sky = 0.02f + 0.10f * (float) Math.pow(v, 1.5);
                    float cloud = fbm(u * 6f, v * 5f, 83, 6);
                    cloud = Math.max(0f, cloud - 0.45f) * 0.55f;
                    float moonU = 0.68f, moonV = 0.24f;
                    float md = length((u - moonU) * 3.2f, (v - moonV) * 1.6f);
                    float moon = Math.max(0f, 1f - md * 22f);
                    float halo = Math.max(0f, 1f - md * 2.1f);
                    float r = sky * 0.7f + cloud * 0.10f + moon * 1.2f + halo * 0.10f;
                    float g = sky * 0.9f + cloud * 0.13f + moon * 1.15f + halo * 0.13f;
                    float b = sky * 1.4f + cloud * 0.22f + moon * 1.05f + halo * 0.18f;
                    int ri = (int) (clamp(r) * 255);
                    int gi = (int) (clamp(g) * 255);
                    int bi = (int) (clamp(b) * 255);
                    img.setRGB(x, y, 0xFF000000 | (ri << 16) | (gi << 8) | bi);
                }
            }
            return wrap(awtLoader.load(img, false), Texture.WrapMode.EdgeClamp);
        });
    }

    /** Animated-looking grain overlay for HUD films (single channel, repeatable). */
    public Texture2D grain() {
        return textureCache.computeIfAbsent("grain", k -> {
            int size = 256;
            BufferedImage img = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float n = hash(x, y, 97);
                    int v = (int) (n * 255);
                    int a = (int) (n * 60);
                    img.setRGB(x, y, (a << 24) | (v << 16) | (v << 8) | v);
                }
            }
            return wrap(awtLoader.load(img, false), Texture.WrapMode.Repeat);
        });
    }

    // ------------------------------------------------------------------ helpers

    private PbrSet build(Surface s, float normalStrength, float metallic, float roughness) {
        BufferedImage albedo = new BufferedImage(s.size, s.size, BufferedImage.TYPE_INT_ARGB);
        BufferedImage normal = new BufferedImage(s.size, s.size, BufferedImage.TYPE_INT_ARGB);
        BufferedImage rough = new BufferedImage(s.size, s.size, BufferedImage.TYPE_INT_ARGB);
        int size = s.size;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                int i = y * size + x;
                albedo.setRGB(x, y, 0xFF000000 | (s.r[i] << 16) | (s.g[i] << 8) | s.b[i]);

                float hl = s.height[y * size + ((x - 1 + size) % size)];
                float hr = s.height[y * size + ((x + 1) % size)];
                float hd = s.height[((y - 1 + size) % size) * size + x];
                float hu = s.height[((y + 1) % size) * size + x];
                float nx = (hl - hr) * normalStrength * 3.0f;
                float ny = (hd - hu) * normalStrength * 3.0f;
                float nz = 1.0f;
                float len = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
                nx /= len;
                ny /= len;
                nz /= len;
                int nr = (int) ((nx * 0.5f + 0.5f) * 255f);
                int ng = (int) ((ny * 0.5f + 0.5f) * 255f);
                int nb = (int) ((nz * 0.5f + 0.5f) * 255f);
                normal.setRGB(x, y, 0xFF000000 | (nr << 16) | (ng << 8) | nb);

                int rv = (int) (clamp(s.rough[i]) * 255f);
                rough.setRGB(x, y, 0xFF000000 | (rv << 16) | (rv << 8) | rv);
            }
        }
        return new PbrSet(
                wrap(awtLoader.load(albedo, true), Texture.WrapMode.Repeat),
                wrap(awtLoader.load(normal, true), Texture.WrapMode.Repeat),
                wrap(awtLoader.load(rough, true), Texture.WrapMode.Repeat),
                metallic, roughness);
    }

    private Texture2D wrap(Image image, Texture.WrapMode wrapMode) {
        Texture2D texture = new Texture2D(image);
        texture.setWrap(wrapMode);
        texture.setMinFilter(Texture.MinFilter.BilinearNoMipMaps);
        texture.setMagFilter(Texture.MagFilter.Bilinear);
        texture.setAnisotropicFilter(4);
        return texture;
    }

    /** Simple mutable 8-bit surface with a height field. */
    private static final class Surface {
        final int size;
        final int[] r;
        final int[] g;
        final int[] b;
        final float[] height;
        final float[] rough;

        Surface(int size, int seed) {
            this.size = size;
            int n = size * size;
            this.r = new int[n];
            this.g = new int[n];
            this.b = new int[n];
            this.height = new float[n];
            this.rough = new float[n];
            java.util.Random random = new java.util.Random(seed);
            for (int i = 0; i < n; i++) {
                this.height[i] = random.nextFloat();
                this.rough[i] = 0.8f;
            }
        }

        void set(int x, int y, float red, float green, float blue, float h, float roughness) {
            int i = y * size + x;
            r[i] = (int) (clamp(red) * 255f);
            g[i] = (int) (clamp(green) * 255f);
            b[i] = (int) (clamp(blue) * 255f);
            height[i] = clamp(h);
            rough[i] = clamp(roughness);
        }
    }

    private static float clamp(float v) {
        return v < 0f ? 0f : (v > 1f ? 1f : v);
    }

    private static float length(float x, float y) {
        return (float) Math.sqrt(x * x + y * y);
    }

    private static float hash(int x, int y, int seed) {
        int h = x * 374761393 + y * 668265263 + seed * 1442695041;
        h = (h ^ (h >>> 13)) * 1274126177;
        h ^= h >>> 16;
        return (h & 0x7fffffff) / (float) 0x7fffffff;
    }

    private static float smoothstep(float t) {
        return t * t * (3f - 2f * t);
    }

    private static float valueNoise(float x, float y, int seed) {
        int xi = (int) Math.floor(x);
        int yi = (int) Math.floor(y);
        float tx = smoothstep(x - xi);
        float ty = smoothstep(y - yi);
        float v00 = hash(xi, yi, seed);
        float v10 = hash(xi + 1, yi, seed);
        float v01 = hash(xi, yi + 1, seed);
        float v11 = hash(xi + 1, yi + 1, seed);
        float a = v00 + (v10 - v00) * tx;
        float b = v01 + (v11 - v01) * tx;
        return a + (b - a) * ty;
    }

    private static float fbm(float x, float y, int seed, int octaves) {
        float sum = 0f;
        float amplitude = 0.5f;
        float total = 0f;
        for (int i = 0; i < octaves; i++) {
            sum += valueNoise(x, y, seed + i * 131) * amplitude;
            total += amplitude;
            x *= 2.03f;
            y *= 2.01f;
            amplitude *= 0.5f;
        }
        return sum / total;
    }
}
