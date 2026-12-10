package com.mansionhorror.world;

import com.jme3.material.Material;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.shape.Box;
import com.jme3.scene.shape.Cylinder;
import com.jme3.scene.shape.Quad;
import com.jme3.scene.shape.Sphere;
import com.jme3.scene.shape.Torus;

import java.util.Random;

/**
 * High-detail procedural geometry used whenever a Sketchfab asset is not
 * available (and for all the structural pieces that never come from Sketchfab).
 *
 * <p>Convention: every prop is returned with its origin on the floor, centred on
 * X/Z and facing +Z. Callers only have to place and (optionally) rotate it.</p>
 */
public final class ProceduralMeshes {

    private static final ColorRGBA BOOK_COLORS[] = new ColorRGBA[]{
            new ColorRGBA(0.32f, 0.10f, 0.09f, 1f),
            new ColorRGBA(0.12f, 0.18f, 0.11f, 1f),
            new ColorRGBA(0.10f, 0.13f, 0.22f, 1f),
            new ColorRGBA(0.26f, 0.21f, 0.12f, 1f),
            new ColorRGBA(0.20f, 0.14f, 0.20f, 1f),
            new ColorRGBA(0.34f, 0.28f, 0.16f, 1f)
    };

    private final MaterialLibrary mats;
    private final Random random = new Random(0xC0FFEE);

    public ProceduralMeshes(MaterialLibrary mats) {
        this.mats = mats;
    }

    public MaterialLibrary materials() {
        return mats;
    }

    // ------------------------------------------------------------- primitives

    public Geometry box(Node parent, String name, float cx, float cy, float cz,
                        float sx, float sy, float sz, Material material) {
        Geometry geometry = new Geometry(name, new Box(sx * 0.5f, sy * 0.5f, sz * 0.5f));
        geometry.setLocalTranslation(cx, cy, cz);
        geometry.setMaterial(material);
        geometry.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        parent.attachChild(geometry);
        return geometry;
    }

    public Geometry cylinder(Node parent, String name, float cx, float cy, float cz,
                             float radius, float height, int radialSamples, Material material) {
        Geometry geometry = new Geometry(name, new Cylinder(2, radialSamples, radius, height, true));
        geometry.setLocalTranslation(cx, cy, cz);
        geometry.setMaterial(material);
        geometry.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        parent.attachChild(geometry);
        return geometry;
    }

    public Geometry sphere(Node parent, String name, float cx, float cy, float cz,
                           float radius, Material material) {
        Geometry geometry = new Geometry(name, new Sphere(14, 20, radius));
        geometry.setLocalTranslation(cx, cy, cz);
        geometry.setMaterial(material);
        geometry.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        parent.attachChild(geometry);
        return geometry;
    }

    public Geometry quad(Node parent, String name, float width, float height, Material material) {
        Geometry geometry = new Geometry(name, new Quad(width, height));
        geometry.setMaterial(material);
        parent.attachChild(geometry);
        return geometry;
    }

    // ------------------------------------------------------------------ props

    /** Antique wardrobe with two panelled doors; its interior is a hiding spot. */
    public Node wardrobe() {
        Node node = new Node("wardrobe");
        Material wood = mats.darkWood();
        Material brass = mats.brass();
        float w = 1.35f, h = 2.15f, d = 0.66f;

        box(node, "body", 0, h * 0.5f, 0, w, h, d, wood);
        box(node, "back", 0, h * 0.5f, -d * 0.5f - 0.02f, w * 0.98f, h * 0.98f, 0.04f, mats.lightWood());
        box(node, "plinth", 0, 0.09f, 0, w + 0.1f, 0.18f, d + 0.08f, wood);
        box(node, "cornice", 0, h - 0.06f, 0, w + 0.14f, 0.14f, d + 0.1f, wood);

        // Door leaves (visual only - the hiding spot intercepts interaction).
        for (int side = -1; side <= 1; side += 2) {
            float x = side * w * 0.25f;
            box(node, "door" + side, x, h * 0.5f, d * 0.5f + 0.01f, w * 0.49f, h * 0.9f, 0.05f, wood);
            box(node, "panel" + side, x, h * 0.62f, d * 0.5f + 0.04f, w * 0.36f, h * 0.28f, 0.03f, mats.lightWood());
            box(node, "panel2" + side, x, h * 0.28f, d * 0.5f + 0.04f, w * 0.36f, h * 0.28f, 0.03f, mats.lightWood());
            sphere(node, "handle" + side, side * 0.07f, h * 0.52f, d * 0.5f + 0.08f, 0.035f, brass);
        }
        return node;
    }

    /** Victorian side table. */
    public Node table() {
        Node node = new Node("table");
        Material wood = mats.lightWood();
        float w = 1.45f, d = 0.85f, h = 0.78f;
        box(node, "top", 0, h, 0, w, 0.07f, d, wood);
        box(node, "apron", 0, h - 0.10f, 0, w - 0.12f, 0.12f, d - 0.12f, mats.darkWood());
        float lx = w * 0.5f - 0.09f;
        float lz = d * 0.5f - 0.09f;
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sz = -1; sz <= 1; sz += 2) {
                cylinder(node, "leg", sx * lx, (h - 0.07f) * 0.5f, sz * lz, 0.045f, h - 0.07f, 8, mats.darkWood());
            }
        }
        return node;
    }

    /** Long dining table. */
    public Node diningTable() {
        Node node = new Node("diningTable");
        Material wood = mats.darkWood();
        float w = 3.2f, d = 1.15f, h = 0.79f;
        box(node, "top", 0, h, 0, w, 0.09f, d, wood);
        box(node, "skirt", 0, h - 0.13f, 0, w - 0.2f, 0.16f, d - 0.16f, wood);
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sz = -1; sz <= 1; sz += 2) {
                box(node, "leg", sx * (w * 0.5f - 0.16f), (h - 0.1f) * 0.5f, sz * (d * 0.5f - 0.14f),
                        0.13f, h - 0.1f, 0.13f, wood);
            }
        }
        // A dusty table cloth
        box(node, "cloth", 0, h + 0.055f, 0, w * 0.96f, 0.012f, d * 0.94f, mats.velvet(new ColorRGBA(0.30f, 0.26f, 0.20f, 1f)));
        return node;
    }

    /** Four poster bed with a collapsed mattress. */
    public Node bed() {
        Node node = new Node("bed");
        Material wood = mats.darkWood();
        float w = 1.65f, l = 2.15f, h = 0.55f;
        box(node, "frame", 0, h - 0.12f, 0, w, 0.24f, l, wood);
        box(node, "mattress", 0, h + 0.06f, 0, w * 0.96f, 0.22f, l * 0.96f,
                mats.velvet(new ColorRGBA(0.24f, 0.22f, 0.20f, 1f)));
        box(node, "blanket", 0, h + 0.17f, -0.12f, w * 0.98f, 0.06f, l * 0.62f,
                mats.velvet(new ColorRGBA(0.18f, 0.10f, 0.10f, 1f)));
        box(node, "pillow", 0, h + 0.22f, l * 0.34f, w * 0.55f, 0.14f, 0.34f,
                mats.velvet(new ColorRGBA(0.42f, 0.40f, 0.35f, 1f)));
        box(node, "headboard", 0, h + 0.42f, l * 0.5f - 0.04f, w + 0.08f, 1.1f, 0.1f, wood);
        box(node, "footboard", 0, h + 0.22f, -l * 0.5f + 0.04f, w + 0.08f, 0.7f, 0.1f, wood);
        // posts
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sz = -1; sz <= 1; sz += 2) {
                cylinder(node, "post", sx * (w * 0.5f + 0.02f), 1.05f, sz * (l * 0.5f - 0.02f), 0.055f, 2.1f, 8, wood);
            }
        }
        return node;
    }

    /** Tall bookshelf; books are randomly generated for variety. */
    public Node bookshelf(float width, float height) {
        Node node = new Node("bookshelf");
        Material wood = mats.darkWood();
        float depth = 0.42f;
        box(node, "back", 0, height * 0.5f, -depth * 0.5f, width, height, 0.05f, mats.lightWood());
        box(node, "left", -width * 0.5f + 0.04f, height * 0.5f, 0, 0.08f, height, depth, wood);
        box(node, "right", width * 0.5f - 0.04f, height * 0.5f, 0, 0.08f, height, depth, wood);
        int shelves = Math.max(2, (int) (height / 0.42f));
        for (int i = 0; i <= shelves; i++) {
            float y = 0.06f + i * (height - 0.12f) / shelves;
            box(node, "shelf" + i, 0, y, 0, width - 0.1f, 0.06f, depth, wood);
            if (i == shelves) {
                break;
            }
            float shelfTop = y + 0.05f;
            float x = -width * 0.5f + 0.12f;
            while (x < width * 0.5f - 0.2f) {
                float bookWidth = 0.04f + random.nextFloat() * 0.06f;
                float bookHeight = 0.20f + random.nextFloat() * 0.16f;
                if (random.nextFloat() < 0.12f) {
                    x += 0.07f; // gap
                    continue;
                }
                Material bookMaterial = mats.velvet(BOOK_COLORS[random.nextInt(BOOK_COLORS.length)]);
                box(node, "book", x, shelfTop + bookHeight * 0.5f, 0.02f, bookWidth, bookHeight, depth * 0.62f, bookMaterial);
                x += bookWidth + 0.006f;
            }
        }
        return node;
    }

    public Node chair() {
        Node node = new Node("chair");
        Material wood = mats.darkWood();
        float s = 0.46f;
        box(node, "seat", 0, 0.46f, 0, s, 0.06f, s, wood);
        box(node, "back", 0, 0.76f, -s * 0.5f + 0.03f, s, 0.62f, 0.06f, wood);
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sz = -1; sz <= 1; sz += 2) {
                box(node, "leg", sx * (s * 0.5f - 0.03f), 0.22f, sz * (s * 0.5f - 0.03f), 0.05f, 0.44f, 0.05f, wood);
            }
        }
        return node;
    }

    /** Six armed chandelier; the flames are emissive and bloom. */
    public Node chandelier() {
        Node node = new Node("chandelier");
        Material brass = mats.brass();
        Material flame = mats.emissive(new ColorRGBA(1f, 0.72f, 0.32f, 1f), 3.2f);
        cylinder(node, "rod", 0, 0.55f, 0, 0.035f, 1.1f, 8, brass);
        Geometry ring = new Geometry("ring", new Torus(24, 8, 0.06f, 0.62f));
        ring.setMaterial(brass);
        ring.rotate(FastMath.HALF_PI, 0, 0);
        ring.setLocalTranslation(0, 0, 0);
        ring.setShadowMode(RenderQueue.ShadowMode.CastAndReceive);
        node.attachChild(ring);

        int arms = 6;
        for (int i = 0; i < arms; i++) {
            float angle = FastMath.TWO_PI * i / arms;
            float x = FastMath.cos(angle) * 0.62f;
            float z = FastMath.sin(angle) * 0.62f;
            box(node, "arm" + i, x * 0.5f, 0.04f, z * 0.5f, 0.05f, 0.05f, 0.62f, brass).rotate(0, -angle, 0);
            cylinder(node, "candle" + i, x, 0.16f, z, 0.032f, 0.24f, 8, mats.bone());
            sphere(node, "flame" + i, x, 0.34f, z, 0.045f, flame);
        }
        return node;
    }

    /** Wall sconce with a warm bulb. */
    public Node sconce() {
        Node node = new Node("sconce");
        Material brass = mats.brass();
        Material flame = mats.emissive(new ColorRGBA(1f, 0.62f, 0.28f, 1f), 4.0f);
        box(node, "bracket", 0, 0, -0.05f, 0.12f, 0.28f, 0.1f, brass);
        cylinder(node, "cup", 0, 0.16f, 0.12f, 0.09f, 0.1f, 10, brass);
        sphere(node, "bulb", 0, 0.28f, 0.12f, 0.055f, flame);
        return node;
    }

    public Node pillar(float height) {
        Node node = new Node("pillar");
        Material stone = mats.marble();
        box(node, "base", 0, 0.16f, 0, 0.86f, 0.32f, 0.86f, stone);
        cylinder(node, "shaft", 0, height * 0.5f + 0.1f, 0, 0.30f, height - 0.2f, 16, stone);
        box(node, "capital", 0, height - 0.08f, 0, 0.82f, 0.3f, 0.82f, stone);
        return node;
    }

    public Node crate() {
        Node node = new Node("crate");
        Material wood = mats.lightWood();
        box(node, "body", 0, 0.32f, 0, 0.68f, 0.64f, 0.68f, wood);
        for (int i = -1; i <= 1; i += 2) {
            box(node, "band", 0, 0.32f, i * 0.345f, 0.7f, 0.08f, 0.02f, mats.iron());
            box(node, "band2", i * 0.345f, 0.32f, 0, 0.02f, 0.08f, 0.7f, mats.iron());
        }
        return node;
    }

    /** Grand piano silhouette for the parlour. */
    public Node piano() {
        Node node = new Node("piano");
        Material black = mats.leather();
        Material ivory = mats.bone();
        box(node, "body", 0, 0.95f, 0, 1.5f, 0.35f, 2.0f, black);
        box(node, "lid", 0, 1.14f, 0.15f, 1.45f, 0.04f, 1.7f, black);
        box(node, "keys", 0, 0.93f, -1.05f, 1.4f, 0.06f, 0.22f, ivory);
        box(node, "cheek", 0, 0.75f, 0.85f, 1.5f, 0.35f, 0.3f, black);
        for (int sx = -1; sx <= 1; sx += 2) {
            box(node, "leg", sx * 0.6f, 0.4f, 0.6f, 0.1f, 0.8f, 0.1f, black);
        }
        cylinder(node, "legFront", 0, 0.4f, -0.8f, 0.06f, 0.8f, 8, black);
        return node;
    }

    /** Cluster of candles for the ritual vault. */
    public Node candles() {
        Node node = new Node("candles");
        Material wax = mats.bone();
        Material flame = mats.emissive(new ColorRGBA(1f, 0.55f, 0.18f, 1f), 4.5f);
        for (int i = 0; i < 7; i++) {
            float x = (random.nextFloat() - 0.5f) * 0.55f;
            float z = (random.nextFloat() - 0.5f) * 0.55f;
            float h = 0.12f + random.nextFloat() * 0.3f;
            cylinder(node, "wax" + i, x, h * 0.5f, z, 0.028f, h, 8, wax);
            sphere(node, "flame" + i, x, h + 0.03f, z, 0.03f, flame);
        }
        return node;
    }

    /** Boarded up Victorian window. */
    public Node window(float width, float height) {
        Node node = new Node("window");
        Material frame = mats.darkWood();
        Material glass = mats.windowGlass();
        box(node, "frameL", -width * 0.5f, height * 0.5f, 0, 0.12f, height, 0.16f, frame);
        box(node, "frameR", width * 0.5f, height * 0.5f, 0, 0.12f, height, 0.16f, frame);
        box(node, "frameT", 0, height, 0, width, 0.12f, 0.16f, frame);
        box(node, "frameB", 0, 0, 0, width, 0.12f, 0.16f, frame);
        box(node, "mullionV", 0, height * 0.5f, 0, 0.07f, height, 0.12f, frame);
        box(node, "mullionH", 0, height * 0.5f, 0, width, 0.07f, 0.12f, frame);
        Geometry pane = quad(node, "glass", width, height, glass);
        pane.setLocalTranslation(-width * 0.5f, 0, 0.02f);
        Random rng = new Random((long) (width * 100 + height * 7));
        for (int i = 0; i < 4; i++) {
            Geometry board = box(node, "board" + i, 0, 0.15f + rng.nextFloat() * (height - 0.35f), 0.12f,
                    width * 0.96f, 0.11f, 0.04f, mats.lightWood());
            board.rotate(0, 0, (rng.nextFloat() - 0.5f) * 0.28f);
        }
        return node;
    }

    /** Empty ornate frame for the corridors. */
    public Node painting(float width, float height) {
        Node node = new Node("painting");
        Material frame = mats.brass();
        Material canvas = mats.velvet(new ColorRGBA(0.10f, 0.09f, 0.08f, 1f));
        box(node, "canvas", 0, 0, 0, width, height, 0.04f, canvas);
        box(node, "top", 0, height * 0.5f, 0, width + 0.12f, 0.08f, 0.09f, frame);
        box(node, "bottom", 0, -height * 0.5f, 0, width + 0.12f, 0.08f, 0.09f, frame);
        box(node, "left", -width * 0.5f, 0, 0, 0.08f, height, 0.09f, frame);
        box(node, "right", width * 0.5f, 0, 0, 0.08f, height, 0.09f, frame);
        return node;
    }

    /** Small brass ritual key (pickup). */
    public Node keyProp() {
        Node node = new Node("key");
        Material brass = mats.emissive(new ColorRGBA(0.95f, 0.78f, 0.42f, 1f), 0.9f);
        Geometry bow = new Geometry("bow", new Torus(20, 8, 0.012f, 0.045f));
        bow.setMaterial(brass);
        bow.setLocalTranslation(0, 0.05f, 0);
        node.attachChild(bow);
        box(node, "shaft", 0, -0.04f, 0, 0.012f, 0.12f, 0.012f, brass);
        box(node, "bit1", 0.024f, -0.075f, 0, 0.036f, 0.014f, 0.012f, brass);
        box(node, "bit2", 0.018f, -0.045f, 0, 0.024f, 0.014f, 0.012f, brass);
        return node;
    }

    /** Scavenged battery cell. */
    public Node batteryProp() {
        Node node = new Node("battery");
        Material body = mats.emissive(new ColorRGBA(0.35f, 0.55f, 0.30f, 1f), 0.35f);
        cylinder(node, "cell", 0, 0, 0, 0.024f, 0.095f, 12, body);
        cylinder(node, "cap", 0, 0.052f, 0, 0.012f, 0.012f, 8, mats.brass());
        return node;
    }

    /** Vintage metal flashlight resting on a surface. */
    public Node flashlightProp() {
        Node node = new Node("flashlight");
        Material metal = mats.iron();
        Material lens = mats.emissive(new ColorRGBA(1f, 0.96f, 0.82f, 1f), 2.2f);
        Geometry body = new Geometry("body", new Cylinder(8, 14, 0.032f, 0.22f, true));
        body.setMaterial(metal);
        body.rotate(0, 0, FastMath.HALF_PI);
        node.attachChild(body);
        Geometry head = new Geometry("head", new Cylinder(8, 14, 0.045f, 0.06f, true));
        head.setMaterial(metal);
        head.rotate(0, 0, FastMath.HALF_PI);
        head.setLocalTranslation(0.13f, 0, 0);
        node.attachChild(head);
        sphere(node, "lens", 0.155f, 0, 0, 0.03f, lens);
        return node;
    }

    /** Torn page of lore. */
    public Node noteProp() {
        Node node = new Node("note");
        Material paper = mats.unshaded(new ColorRGBA(0.86f, 0.82f, 0.68f, 1f));
        Geometry page = quad(node, "page", 0.22f, 0.3f, paper);
        page.rotate(-FastMath.HALF_PI, 0, 0);
        page.setLocalTranslation(-0.11f, 0.002f, 0.15f);
        Geometry page2 = quad(node, "page2", 0.22f, 0.3f, paper);
        page2.rotate(-FastMath.HALF_PI, 0, 0);
        page2.setLocalTranslation(-0.12f, 0.004f, 0.16f);
        return node;
    }

    /**
     * The procedural stalker: a gaunt, elongated shadow figure with ember eyes.
     * Named parts are animated by {@link com.mansionhorror.StalkerAI}.
     */
    public Node monster() {
        Node root = new Node("monster-model");
        Material skin = mats.pbr(mats.textures().leather(), new ColorRGBA(0.09f, 0.09f, 0.11f, 1f));
        Material cloth = mats.emissive(new ColorRGBA(0.02f, 0.02f, 0.025f, 1f), 0.0f);
        Material eye = mats.emissive(new ColorRGBA(1f, 0.16f, 0.10f, 1f), 6.0f);

        Node torso = new Node("torso");
        root.attachChild(torso);
        box(torso, "chest", 0, 1.42f, 0, 0.42f, 0.72f, 0.26f, skin);
        box(torso, "abdomen", 0, 1.02f, 0, 0.30f, 0.42f, 0.20f, skin);

        Node head = new Node("head");
        head.setLocalTranslation(0, 1.88f, 0);
        root.attachChild(head);
        sphere(head, "skull", 0, 0, 0, 0.145f, skin);
        sphere(head, "jaw", 0, -0.09f, 0.03f, 0.09f, skin);
        sphere(head, "eyeL", 0.055f, 0.03f, 0.115f, 0.022f, eye);
        sphere(head, "eyeR", -0.055f, 0.03f, 0.115f, 0.022f, eye);

        Node armL = new Node("armL");
        armL.setLocalTranslation(0.235f, 1.72f, 0);
        root.attachChild(armL);
        box(armL, "upperL", 0, -0.36f, 0, 0.09f, 0.72f, 0.09f, skin);
        box(armL, "foreL", 0, -1.02f, 0.02f, 0.07f, 0.62f, 0.07f, skin);
        box(armL, "fingersL", 0, -1.36f, 0.03f, 0.08f, 0.16f, 0.05f, skin);

        Node armR = new Node("armR");
        armR.setLocalTranslation(-0.235f, 1.72f, 0);
        root.attachChild(armR);
        box(armR, "upperR", 0, -0.36f, 0, 0.09f, 0.72f, 0.09f, skin);
        box(armR, "foreR", 0, -1.02f, 0.02f, 0.07f, 0.62f, 0.07f, skin);
        box(armR, "fingersR", 0, -1.36f, 0.03f, 0.08f, 0.16f, 0.05f, skin);

        Node legL = new Node("legL");
        legL.setLocalTranslation(0.12f, 0.86f, 0);
        root.attachChild(legL);
        box(legL, "thighL", 0, -0.28f, 0, 0.11f, 0.56f, 0.11f, skin);
        box(legL, "shinL", 0, -0.72f, 0, 0.09f, 0.44f, 0.09f, skin);
        box(legL, "footL", 0, -0.94f, 0.06f, 0.1f, 0.08f, 0.24f, skin);

        Node legR = new Node("legR");
        legR.setLocalTranslation(-0.12f, 0.86f, 0);
        root.attachChild(legR);
        box(legR, "thighR", 0, -0.28f, 0, 0.11f, 0.56f, 0.11f, skin);
        box(legR, "shinR", 0, -0.72f, 0, 0.09f, 0.44f, 0.09f, skin);
        box(legR, "footR", 0, -0.94f, 0.06f, 0.1f, 0.08f, 0.24f, skin);

        // Ragged cloak: a dark, slightly flaring skirt built from tapered boxes.
        for (int i = 0; i < 8; i++) {
            float angle = FastMath.TWO_PI * i / 8f;
            Geometry flap = box(root, "cloak" + i, FastMath.cos(angle) * 0.16f, 0.62f, FastMath.sin(angle) * 0.16f,
                    0.2f, 1.2f, 0.02f, cloth);
            flap.rotate(0, angle, 0);
        }
        root.setShadowMode(RenderQueue.ShadowMode.Cast);
        return root;
    }

    /** Simple hanging rope/cable decoration for the basement. */
    public Node pipe(Vector3f from, Vector3f to, Material material) {
        Node node = new Node("pipe");
        Vector3f direction = to.subtract(from);
        float length = direction.length();
        Geometry geometry = new Geometry("pipe", new Cylinder(2, 8, 0.05f, length, true));
        geometry.setMaterial(material);
        geometry.setLocalTranslation(from.add(direction.mult(0.5f)));
        Quaternion rotation = new Quaternion();
        rotation.lookAt(direction.normalize(), Vector3f.UNIT_Y);
        geometry.setLocalRotation(rotation);
        node.attachChild(geometry);
        return node;
    }
}
