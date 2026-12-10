package com.mansionhorror.world;

import com.jme3.bullet.collision.shapes.BoxCollisionShape;
import com.jme3.bullet.control.RigidBodyControl;
import com.jme3.light.AmbientLight;
import com.jme3.light.DirectionalLight;
import com.jme3.light.PointLight;
import com.jme3.material.Material;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.math.Quaternion;
import com.jme3.math.Vector3f;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.Spatial;

import com.mansionhorror.SketchfabAssetLoader;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Generates the complete Victorian mansion.
 *
 * <pre>
 *  plan (X -18..18, Z -14..14, Y up)
 *
 *   z=14 +---------------------------------------------------+
 *        |  Library  |    Entrance Hall    |    Dining Room  |   ground floor
 *   z= 6 +-----------+---------------------+-----------------+
 *        |               Grand Gallery                     |
 *   z= 2 +-----------+---------------------+-----------------+
 *        |  Kitchen  |     Stair Hall      |     Parlour     |
 *   z=-14+---------------------------------------------------+
 *
 *   first floor: Master Bedroom | Nursery | Study
 *                Upper Corridor (z 2..6)
 *                Servants' Quarters | Landing | Guest Bedroom
 *   basement  : Boiler Room | Cellar | Ritual Vault
 * </pre>
 *
 * All structural boxes get a static {@link RigidBodyControl}, so the mansion is
 * fully solid; doors are kinematic bodies (see {@link Door}) and furniture is
 * approximated with simple static boxes.
 */
public final class MansionBuilder {

    // --- vertical layout -----------------------------------------------------
    private static final float GF_FLOOR = 0f;
    private static final float GF_CEIL = 4.0f;
    private static final float FF_FLOOR = 4.4f;
    private static final float FF_CEIL = 8.4f;
    private static final float BASEMENT_FLOOR = -4.4f;
    private static final float BASEMENT_CEIL = -0.4f;
    private static final float SLAB = 0.4f;

    // --- horizontal layout ---------------------------------------------------
    private static final float WALL = 0.35f;
    private static final float DOOR_HEIGHT = 2.72f;
    private static final float X_MIN = -18f;
    private static final float X_MAX = 18f;
    private static final float Z_MIN = -14f;
    private static final float Z_MAX = 14f;

    private static final ColorRGBA WALLPAPER = new ColorRGBA(0.36f, 0.27f, 0.22f, 1f);
    private static final ColorRGBA WALLPAPER_GREEN = new ColorRGBA(0.24f, 0.30f, 0.24f, 1f);
    private static final ColorRGBA MOON_COLOR = new ColorRGBA(0.36f, 0.48f, 0.78f, 1f);

    private final WorldContext context;
    private final Node root;
    private final MaterialLibrary materials;
    private final ProceduralMeshes meshes;
    private final NavGraph nav = new NavGraph();
    private final Map<String, Integer> waypoints = new HashMap<>();
    private final List<Door> doors = new ArrayList<>();
    private final List<HideSpot> hideSpots = new ArrayList<>();
    private final List<PickupItem> pickups = new ArrayList<>();
    private final List<Vector3f> dustAnchors = new ArrayList<>();

    private DirectionalLight moonLight;

    public MansionBuilder(WorldContext context) {
        this.context = context;
        this.root = context.worldRoot;
        this.materials = context.materials;
        this.meshes = context.meshes;
    }

    // =======================================================================
    //  public entry point
    // =======================================================================

    public Mansion build() {
        buildSlabs();
        buildGroundFloor();
        buildFirstFloor();
        buildBasement();
        buildStaircases();
        buildDoors();
        buildFurniture();
        buildItems();
        buildLighting();
        buildWaypoints();

        return new Mansion(root, nav, doors, hideSpots, pickups, dustAnchors,
                new Vector3f(0f, GF_FLOOR + 1.0f, 11.2f),
                new Vector3f(11f, BASEMENT_FLOOR + 0.1f, 4f),
                new Vector3f(0f, GF_FLOOR + 1.0f, 12.6f),
                moonLight);
    }

    // =======================================================================
    //  structure
    // =======================================================================

    private void buildSlabs() {
        Material marble = materials.marble();
        Material wood = materials.darkWood();
        Material carpet = materials.carpet(new ColorRGBA(0.30f, 0.09f, 0.10f, 1f));
        Material stone = materials.stone();
        Material plaster = materials.plaster();

        // ---- ground floor slabs (hole for the basement stairs) -------------
        slab(X_MIN, -16f, Z_MIN, Z_MAX, GF_FLOOR, SLAB, wood);
        slab(-16f, -12f, Z_MIN, -12f, GF_FLOOR, SLAB, stone);
        slab(-16f, -12f, -4f, Z_MAX, GF_FLOOR, SLAB, stone);
        slab(-12f, X_MAX, Z_MIN, Z_MAX, GF_FLOOR, SLAB, wood);

        // ---- feature floors, laid 2cm above the structural slab ------------
        featureFloor(-6f, 6f, 6f, 14f, marble);        // entrance hall
        featureFloor(-18f, -6f, 6f, 14f, wood);        // library
        featureFloor(6f, 18f, 6f, 14f, wood);          // dining room
        featureFloor(-18f, 18f, 2f, 6f, carpet);       // grand gallery runner
        featureFloor(-18f, -6f, -14f, 2f, stone);      // kitchen
        featureFloor(-6f, 6f, -14f, 2f, marble);       // stair hall
        featureFloor(6f, 18f, -14f, 2f, wood);         // parlour

        // ---- first floor slab (hole for the grand staircase) ----------------
        slab(X_MIN, -6f, Z_MIN, Z_MAX, FF_FLOOR, SLAB, wood);
        slab(-6f, -2f, Z_MIN, -12f, FF_FLOOR, SLAB, wood);
        slab(-6f, -2f, -4f, Z_MAX, FF_FLOOR, SLAB, wood);
        slab(-2f, X_MAX, Z_MIN, Z_MAX, FF_FLOOR, SLAB, wood);
        featureFloor(-18f, -6f, 6f, 14f, wood);        // master bedroom
        featureFloor(-6f, 6f, 6f, 14f, carpet);        // nursery
        featureFloor(6f, 18f, 6f, 14f, wood);          // study
        featureFloor(-18f, 18f, 2f, 6f, carpet);       // upper corridor

        // ---- ceilings -------------------------------------------------------
        // Ground floor ceiling, with the stairwell opening above the staircase.
        ceiling(-18f, -6f, -14f, 14f, GF_CEIL, plaster);
        ceiling(-6f, -2f, -14f, -12f, GF_CEIL, plaster);
        ceiling(-6f, -2f, -4f, 14f, GF_CEIL, plaster);
        ceiling(-2f, 18f, -14f, 14f, GF_CEIL, plaster);

        // Roof over the first floor.
        slab(X_MIN, X_MAX, Z_MIN, Z_MAX, FF_CEIL + SLAB, SLAB, materials.voidBlack());

        // ---- basement -------------------------------------------------------
        slab(-16f, 16f, -12f, 8f, BASEMENT_FLOOR, SLAB, stone);
        featureFloor(-16f, 16f, -12f, 8f, stone, BASEMENT_FLOOR + 0.02f);
    }

    private void buildGroundFloor() {
        Material paper = materials.wallpaper(WALLPAPER);
        Material paperGreen = materials.wallpaper(WALLPAPER_GREEN);
        Material plaster = materials.plaster();

        // ---- exterior shell ------------------------------------------------
        wallAlongX(Z_MAX, X_MIN, X_MAX, GF_FLOOR, GF_CEIL, plaster,
                Gate.opening(0f, 2.9f, 3.0f));
        wallAlongX(Z_MIN, X_MIN, X_MAX, GF_FLOOR, GF_CEIL, plaster);
        wallAlongZ(X_MIN, Z_MIN, Z_MAX, GF_FLOOR, GF_CEIL, plaster);
        wallAlongZ(X_MAX, Z_MIN, Z_MAX, GF_FLOOR, GF_CEIL, plaster);

        // ---- interiors ------------------------------------------------------
        wallAlongX(6f, X_MIN, X_MAX, GF_FLOOR, GF_CEIL, paper,
                Gate.door(-12f, 2.4f), Gate.door(0f, 2.6f), Gate.door(12f, 2.4f));
        wallAlongX(2f, X_MIN, X_MAX, GF_FLOOR, GF_CEIL, paper,
                Gate.door(-12f, 2.2f), Gate.door(0f, 3.0f), Gate.door(12f, 2.4f));
        wallAlongZ(-6f, 6f, Z_MAX, GF_FLOOR, GF_CEIL, paper, Gate.door(10f, 2.2f));
        wallAlongZ(6f, 6f, Z_MAX, GF_FLOOR, GF_CEIL, paper, Gate.door(10f, 2.2f));
        wallAlongZ(-6f, Z_MIN, 2f, GF_FLOOR, GF_CEIL, paperGreen, Gate.door(-7f, 2.2f));
        wallAlongZ(6f, Z_MIN, 2f, GF_FLOOR, GF_CEIL, paperGreen, Gate.door(-7f, 2.2f));

        // boarded windows on the north wall (entrance hall + library + dining)
        windowOnNorthWall(-9.5f, GF_FLOOR);
        windowOnNorthWall(9.5f, GF_FLOOR);
        windowOnNorthWall(-15f, GF_FLOOR);
        windowOnNorthWall(15f, GF_FLOOR);
    }

    private void buildFirstFloor() {
        Material paper = materials.wallpaper(WALLPAPER_GREEN);
        Material plaster = materials.plaster();

        wallAlongX(Z_MAX, X_MIN, X_MAX, FF_FLOOR, FF_CEIL, plaster);
        wallAlongX(Z_MIN, X_MIN, X_MAX, FF_FLOOR, FF_CEIL, plaster);
        wallAlongZ(X_MIN, Z_MIN, Z_MAX, FF_FLOOR, FF_CEIL, plaster);
        wallAlongZ(X_MAX, Z_MIN, Z_MAX, FF_FLOOR, FF_CEIL, plaster);

        wallAlongX(6f, X_MIN, X_MAX, FF_FLOOR, FF_CEIL, paper,
                Gate.door(-12f, 2.4f), Gate.door(0f, 2.2f), Gate.door(12f, 2.4f));
        wallAlongX(2f, X_MIN, X_MAX, FF_FLOOR, FF_CEIL, paper,
                Gate.door(-12f, 2.2f), Gate.opening(0f, 3.0f, DOOR_HEIGHT));
        wallAlongZ(-6f, Z_MIN, 2f, FF_FLOOR, FF_CEIL, paper, Gate.door(-7f, 2.2f));
        wallAlongZ(6f, Z_MIN, 2f, FF_FLOOR, FF_CEIL, paper, Gate.door(-7f, 2.2f));
        wallAlongZ(-6f, 6f, Z_MAX, FF_FLOOR, FF_CEIL, paper);
        wallAlongZ(6f, 6f, Z_MAX, FF_FLOOR, FF_CEIL, paper);

        windowOnNorthWall(-15f, FF_FLOOR);
        windowOnNorthWall(15f, FF_FLOOR);

        // Balustrade around the stairwell opening.
        railing(-6f, -2f, -4f, FF_FLOOR, true);
        railing(-6f, -2f, -12f, FF_FLOOR, true);
        railing(-2f, FF_FLOOR);
    }

    private void buildBasement() {
        Material concrete = materials.plaster();
        Material stone = materials.stone();

        wallAlongX(8f, -16f, 16f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete);
        wallAlongX(-12f, -16f, 16f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete);
        wallAlongZ(-16f, -12f, 8f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete);
        wallAlongZ(16f, -12f, 8f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete);

        wallAlongZ(-2f, -12f, 8f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete, Gate.door(2f, 2.4f));
        wallAlongZ(6f, -12f, 8f, BASEMENT_FLOOR, BASEMENT_CEIL, concrete, Gate.door(2f, 2.4f));

        // Pillars holding up the house.
        for (int x = -12; x <= 12; x += 6) {
            for (int z = -8; z <= 4; z += 6) {
                if ((x == -2 || x == 6) && z == -2) {
                    continue;
                }
                Node pillar = meshes.pillar(3.6f);
                place(pillar, x, BASEMENT_FLOOR, z, 0f);
                attachCollider(pillar, new Vector3f(0f, 1.8f, 0f), new Vector3f(0.45f, 1.8f, 0.45f));
            }
        }
        // Crates, pipes and debris.
        place(meshes.crate(), -13.5f, BASEMENT_FLOOR, 5.5f, 20f);
        place(meshes.crate(), -12.4f, BASEMENT_FLOOR, 3.6f, -35f);
        place(meshes.crate(), 13.5f, BASEMENT_FLOOR, -9.5f, 12f);
        place(meshes.crate(), 12.6f, BASEMENT_FLOOR, -8.1f, 60f);
        Node pipeNode = meshes.pipe(new Vector3f(-15.5f, BASEMENT_FLOOR + 3.2f, -11.5f),
                new Vector3f(-15.5f, BASEMENT_FLOOR + 3.2f, 7.5f), materials.iron());
        root.attachChild(pipeNode);
        Node pipeNode2 = meshes.pipe(new Vector3f(-15.5f, BASEMENT_FLOOR + 3.2f, 7.5f),
                new Vector3f(0f, BASEMENT_FLOOR + 3.2f, 7.5f), materials.iron());
        root.attachChild(pipeNode2);

        // A crude stone altar in the ritual vault.
        staticBox("altar", 11f, BASEMENT_FLOOR + 0.5f, 3.5f, 2.2f, 1.0f, 1.2f, stone, true);
        staticBox("altar-step", 11f, BASEMENT_FLOOR + 0.12f, 3.5f, 3.0f, 0.24f, 2.0f, stone, true);
        place(meshes.candles(), 10f, BASEMENT_FLOOR + 1.02f, 3.2f, 0f);
        place(meshes.candles(), 12f, BASEMENT_FLOOR + 1.02f, 3.8f, 40f);
        place(meshes.candles(), 11f, BASEMENT_FLOOR + 0.02f, 1.4f, 15f);
        place(meshes.candles(), 8.5f, BASEMENT_FLOOR + 0.02f, 6.2f, 70f);

        // Boiler room silhouette.
        staticBox("boiler", -13f, BASEMENT_FLOOR + 1.1f, -9f, 2.2f, 2.2f, 2.2f, materials.iron(), true);
        place(meshes.pipe(new Vector3f(-13f, BASEMENT_FLOOR + 2.2f, -9f),
                new Vector3f(-13f, BASEMENT_FLOOR + 3.6f, -9f), materials.iron()), 0f, 0f, 0f, 0f);
    }

    private void buildStaircases() {
        // ---- grand staircase: stair hall (GF) -> landing (FF) ---------------
        staircase(-6f, -2f, -12f, -4f, GF_FLOOR, FF_FLOOR, 22, materials.marble());
        // Banisters along both sides of the run
        for (int i = 0; i <= 22; i++) {
            float t = i / 22f;
            float z = FastMath.interpolateLinear(t, -12f, -4f);
            float y = FastMath.interpolateLinear(t, GF_FLOOR, FF_FLOOR);
            staticBox("banister", -6.08f, y + 1.0f, z, 0.08f, 0.08f, 0.4f, materials.darkWood(), false);
            staticBox("banister", -1.92f, y + 1.0f, z, 0.08f, 0.08f, 0.4f, materials.darkWood(), false);
        }
        for (int i = 0; i <= 22; i++) {
            float t = i / 22f;
            float z = FastMath.interpolateLinear(t, -12f, -4f);
            float y = FastMath.interpolateLinear(t, GF_FLOOR, FF_FLOOR);
            staticBox("baluster", -6.08f, y + 0.5f, z, 0.05f, 1.0f, 0.05f, materials.darkWood(), false);
            staticBox("baluster", -1.92f, y + 0.5f, z, 0.05f, 1.0f, 0.05f, materials.darkWood(), false);
        }

        // ---- cellar stairs: kitchen (GF) -> basement ------------------------
        staircase(-16f, -12f, -4f, -12f, GF_FLOOR, BASEMENT_FLOOR, 18, materials.stone());
    }

    private void staircase(float x0, float x1, float zHigh, float zLow, float yHigh, float yLow,
                           int steps, Material material) {
        float width = x1 - x0;
        float centerX = (x0 + x1) * 0.5f;
        float runTotal = zLow - zHigh;
        float riseTotal = yLow - yHigh;
        float run = runTotal / steps;
        float rise = riseTotal / steps;

        for (int i = 0; i < steps; i++) {
            float zStart = zHigh + run * i;
            float topY = yHigh + rise * (i + 1);
            float bottom = Math.min(yHigh, yLow) - 0.2f;
            float height = Math.max(0.12f, topY - bottom);
            staticBox("step", centerX, bottom + height * 0.5f, zStart + run * 0.5f,
                    width, height, Math.abs(run) + 0.01f, material, false);
        }

        // Invisible ramp collider: the player actually walks on this.
        // Boxes are symmetric, so the direction is normalised to +Z first.
        float dz = runTotal;
        float dy = riseTotal;
        if (dz < 0f) {
            dz = -dz;
            dy = -dy;
        }
        float length = FastMath.sqrt(dz * dz + dy * dy);
        float angle = FastMath.atan2(-dy, dz);
        Geometry ramp = new Geometry("stair-ramp", new com.jme3.scene.shape.Box(width * 0.5f, 0.1f, length * 0.5f));
        ramp.setLocalRotation(new Quaternion().fromAngleAxis(angle, Vector3f.UNIT_X));
        ramp.setLocalTranslation(centerX, (yHigh + yLow) * 0.5f - 0.1f * FastMath.cos(angle),
                (zHigh + zLow) * 0.5f);
        ramp.setMaterial(materials.voidBlack());
        ramp.setCullHint(Spatial.CullHint.Always);
        RigidBodyControl control = new RigidBodyControl(
                new BoxCollisionShape(new Vector3f(width * 0.5f, 0.1f, length * 0.5f)), 0f);
        ramp.addControl(control);
        root.attachChild(ramp);
        context.physicsSpace.add(ramp);
    }

    // =======================================================================
    //  doors
    // =======================================================================

    private void buildDoors() {
        doorAlongX("dining room door", 6f, -12f, 2.3f, GF_FLOOR, -1f);
        doorAlongX("hall door", 6f, 0f, 2.5f, GF_FLOOR, -1f);
        doorAlongX("library door", 6f, 12f, 2.3f, GF_FLOOR, -1f);
        doorAlongZ("kitchen door", -6f, 10f, 2.1f, GF_FLOOR, 1f);
        doorAlongZ("dining room side door", 6f, 10f, 2.1f, GF_FLOOR, -1f);
        doorAlongX("cellar door", 2f, -12f, 2.1f, GF_FLOOR, 1f);
        doorAlongX("stair hall door", 2f, 0f, 2.8f, GF_FLOOR, 1f);
        doorAlongX("parlour door", 2f, 12f, 2.3f, GF_FLOOR, 1f);
        doorAlongZ("servants door", -6f, -7f, 2.1f, GF_FLOOR, 1f);
        doorAlongZ("parlour side door", 6f, -7f, 2.1f, GF_FLOOR, -1f);

        doorAlongX("master bedroom door", 6f, -12f, 2.3f, FF_FLOOR, -1f);
        doorAlongX("nursery door", 6f, 0f, 2.1f, FF_FLOOR, -1f);
        doorAlongX("study door", 6f, 12f, 2.3f, FF_FLOOR, -1f);
        doorAlongX("servants' quarters door", 2f, -12f, 2.1f, FF_FLOOR, 1f);
        doorAlongZ("servants' landing door", -6f, -7f, 2.1f, FF_FLOOR, 1f);
        doorAlongZ("guest bedroom door", 6f, -7f, 2.1f, FF_FLOOR, -1f);

        // The sealed main entrance (interactive, not a swinging door).
        new ExitDoor(context, new Vector3f(0f, GF_FLOOR, 13.86f), FastMath.PI);
    }

    private Door doorAlongX(String label, float z, float centerX, float width, float floorY, float openSign) {
        Vector3f hinge = new Vector3f(centerX - width * 0.5f, floorY, z);
        Door door = new Door(context, hinge, 0f, width, DOOR_HEIGHT, openSign, label);
        doors.add(door);
        return door;
    }

    private Door doorAlongZ(String label, float x, float centerZ, float width, float floorY, float openSign) {
        Vector3f hinge = new Vector3f(x, floorY, centerZ - width * 0.5f);
        Door door = new Door(context, hinge, -FastMath.HALF_PI, width, DOOR_HEIGHT, openSign, label);
        doors.add(door);
        return door;
    }

    // =======================================================================
    //  furniture & props
    // =======================================================================

    private void buildFurniture() {
        furnitureChandelier(0f, 2.78f, 10f);
        furnitureChandelier(12f, 2.78f, 10f);
        furnitureChandelier(0f, 2.78f, -1f);
        furnitureChandelier(0f, 7.15f, 10f);
        furnitureChandelier(12f, 7.15f, 10f);

        // ---------------- entrance hall -------------------------------------
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), -4.2f, GF_FLOOR, 8.4f, 90f);
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), 4.2f, GF_FLOOR, 8.4f, -90f);
        place(meshes.chair(), -4.2f, GF_FLOOR, 9.9f, 160f);
        place(meshes.chair(), 4.2f, GF_FLOOR, 9.9f, -160f);
        place(meshes.painting(1.4f, 1.9f), -5.7f, 2.2f, 10f, 90f);
        place(meshes.painting(1.4f, 1.9f), 5.7f, 2.2f, 10f, -90f);
        sconce(-5.75f, 2.3f, 7.2f, 90f, true);
        sconce(5.75f, 2.3f, 7.2f, -90f, true);

        // ---------------- library --------------------------------------------
        Node libraryShelfA = place(meshes.bookshelf(3.0f, 3.3f), -17.2f, GF_FLOOR, 7.6f, 90f);
        attachCollider(libraryShelfA, new Vector3f(0f, 1.65f, 0f), new Vector3f(0.26f, 1.65f, 1.5f));
        Node libraryShelfB = place(meshes.bookshelf(3.0f, 3.3f), -17.2f, GF_FLOOR, 10.7f, 90f);
        attachCollider(libraryShelfB, new Vector3f(0f, 1.65f, 0f), new Vector3f(0.26f, 1.65f, 1.5f));
        Node longShelf = meshes.bookshelf(3.2f, 3.2f);
        place(longShelf, -8.2f, GF_FLOOR, 13.6f, 180f);
        attachCollider(longShelf, new Vector3f(0f, 1.6f, 0f), new Vector3f(1.7f, 1.6f, 0.3f));
        Node longShelf2 = meshes.bookshelf(3.2f, 3.2f);
        place(longShelf2, -12.4f, GF_FLOOR, 13.6f, 180f);
        attachCollider(longShelf2, new Vector3f(0f, 1.6f, 0f), new Vector3f(1.7f, 1.6f, 0.3f));
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), -13f, GF_FLOOR, 10.4f, 0f);
        place(meshes.chair(), -13f, GF_FLOOR, 9.2f, 180f);
        place(meshes.chair(), -13f, GF_FLOOR, 11.6f, 0f);
        place(meshes.flashlightProp(), -12.1f, GF_FLOOR + 0.82f, 10.4f, 20f);
        sconce(-17.65f, 2.3f, 8.6f, 90f, true);
        sconce(-17.65f, 2.3f, 11.8f, 90f, false);

        // ---------------- dining room ----------------------------------------
        Node dining = furniture(SketchfabAssetLoader.Role.TABLE, meshes::diningTable);
        place(dining, 12f, GF_FLOOR, 10f, 0f);
        attachCollider(dining, new Vector3f(0f, 0.45f, 0f), new Vector3f(1.6f, 0.45f, 0.6f));
        for (int i = 0; i < 3; i++) {
            place(meshes.chair(), 10.6f + i * 1.3f, GF_FLOOR, 8.7f, 180f);
            place(meshes.chair(), 10.6f + i * 1.3f, GF_FLOOR, 11.3f, 0f);
        }
        place(meshes.painting(1.6f, 1.1f), 12f, 2.4f, 13.7f, 180f);
        sconce(17.65f, 2.3f, 8.6f, -90f, true);
        sconce(17.65f, 2.3f, 11.8f, -90f, false);

        // ---------------- grand gallery --------------------------------------
        for (float x = -15f; x <= 15f; x += 7.5f) {
            Node pillar = meshes.pillar(3.8f);
            place(pillar, x, GF_FLOOR, 4f, 0f);
            attachCollider(pillar, new Vector3f(0f, 1.9f, 0f), new Vector3f(0.5f, 1.9f, 0.5f));
        }
        for (float x = -12f; x <= 12f; x += 6f) {
            if (Math.abs(x) < 1.5f) {
                continue;
            }
            place(meshes.painting(1.2f, 1.6f), x, 2.3f, 5.7f, 180f);
        }
        sconce(-9f, 2.3f, 2.25f, 0f, true);
        sconce(3f, 2.3f, 2.25f, 0f, false);
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), 8.4f, GF_FLOOR, 4.6f, 0f);

        // ---------------- kitchen --------------------------------------------
        Node kitchenTable = furniture(SketchfabAssetLoader.Role.TABLE, meshes::table);
        place(kitchenTable, -9f, GF_FLOOR, -2.5f, 0f);
        attachCollider(kitchenTable, new Vector3f(0f, 0.4f, 0f), new Vector3f(0.7f, 0.4f, 0.45f));
        place(meshes.crate(), -17f, GF_FLOOR, -13f, 15f);
        place(meshes.crate(), -17.2f, GF_FLOOR, -11.6f, -30f);
        place(meshes.crate(), -8.2f, GF_FLOOR, -13.2f, 40f);
        sconce(-17.65f, 2.3f, -6f, 90f, true);
        sconce(-6.4f, 2.3f, -11f, -90f, false);
        place(meshes.painting(1.2f, 0.9f), -12f, 2.2f, -13.7f, 0f);

        // ---------------- stair hall -----------------------------------------
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), 4.4f, GF_FLOOR, -13f, 0f);
        place(meshes.chair(), 4.4f, GF_FLOOR, -11.8f, 180f);
        sconce(5.75f, 2.3f, -3f, -90f, true);
        place(meshes.painting(1.8f, 2.2f), 0f, 2.6f, 1.7f, 0f);

        // ---------------- parlour ---------------------------------------------
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), 9.5f, GF_FLOOR, -3f, 0f);
        place(meshes.chair(), 9.5f, GF_FLOOR, -4.4f, 180f);
        place(meshes.chair(), 8.2f, GF_FLOOR, -1.6f, 45f);
        place(meshes.piano(), 15.2f, GF_FLOOR, -6f, -90f);
        sconce(17.65f, 2.3f, -2f, -90f, true);
        place(meshes.painting(1.4f, 1.0f), 12f, 2.3f, -13.7f, 0f);

        // ---------------- first floor ------------------------------------------
        Node bed = furniture(SketchfabAssetLoader.Role.BED, meshes::bed);
        place(bed, -15f, FF_FLOOR, 12.2f, 0f);
        attachCollider(bed, new Vector3f(0f, 0.35f, 0f), new Vector3f(0.9f, 0.35f, 1.1f));
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), -8.4f, FF_FLOOR, 8.4f, 90f);
        place(meshes.chair(), -8.4f, FF_FLOOR, 10f, 180f);
        place(meshes.painting(1.4f, 1.9f), -7.2f, 6.6f, 10f, -90f);
        sconce(-6.35f, 6.7f, 10f, -90f, true);

        Node nurseryBed = furniture(SketchfabAssetLoader.Role.BED, meshes::bed);
        place(nurseryBed, 4f, FF_FLOOR, 12.6f, 0f);
        nurseryBed.scale(0.75f);
        place(meshes.chair(), -1f, FF_FLOOR, 8.6f, 140f);
        place(meshes.candles(), -1f, FF_FLOOR + 0.5f, 8.6f, 0f);

        Node studyDesk = furniture(SketchfabAssetLoader.Role.TABLE, meshes::table);
        place(studyDesk, 12f, FF_FLOOR, 10.4f, 0f);
        attachCollider(studyDesk, new Vector3f(0f, 0.4f, 0f), new Vector3f(0.7f, 0.4f, 0.45f));
        place(meshes.chair(), 12f, FF_FLOOR, 9.2f, 180f);
        Node studyShelf = meshes.bookshelf(3.0f, 3.0f);
        place(studyShelf, 16.6f, FF_FLOOR, 10.4f, -90f);
        attachCollider(studyShelf, new Vector3f(0f, 1.5f, 0f), new Vector3f(1.5f, 1.5f, 0.3f));
        sconce(17.65f, 6.7f, 8.6f, -90f, true);

        Node servantsBed = furniture(SketchfabAssetLoader.Role.BED, meshes::bed);
        place(servantsBed, -14f, FF_FLOOR, -11.4f, 0f);
        attachCollider(servantsBed, new Vector3f(0f, 0.35f, 0f), new Vector3f(0.9f, 0.35f, 1.1f));
        place(meshes.crate(), -7.4f, FF_FLOOR, -12.4f, 25f);
        sconce(-6.35f, 6.7f, -10f, -90f, true);

        Node guestBed = furniture(SketchfabAssetLoader.Role.BED, meshes::bed);
        place(guestBed, 15f, FF_FLOOR, -11.4f, 0f);
        attachCollider(guestBed, new Vector3f(0f, 0.35f, 0f), new Vector3f(0.9f, 0.35f, 1.1f));
        place(furniture(SketchfabAssetLoader.Role.TABLE, meshes::table), 8.4f, FF_FLOOR, -2.6f, 90f);
        sconce(6.35f, 6.7f, -10f, 90f, true);

        for (float x = -15f; x <= 15f; x += 7.5f) {
            if (Math.abs(x) < 1.5f) {
                continue;
            }
            place(meshes.painting(1.1f, 1.5f), x, 6.6f, 5.7f, 180f);
        }
        place(furniture(SketchfabAssetLoader.Role.CHANDELIER, meshes::chandelier), 0f, 7.2f, 4f, 0f);

        // ---------------- hiding spots -----------------------------------------
        hideSpots.add(new HideSpot(context, new Vector3f(-17.2f, GF_FLOOR, 13.2f), FastMath.HALF_PI, "library wardrobe"));
        hideSpots.add(new HideSpot(context, new Vector3f(5.1f, GF_FLOOR, -10.4f), -FastMath.HALF_PI, "stair hall wardrobe"));
        hideSpots.add(new HideSpot(context, new Vector3f(17.2f, GF_FLOOR, -11.4f), -FastMath.HALF_PI, "parlour wardrobe"));
        hideSpots.add(new HideSpot(context, new Vector3f(-17.2f, FF_FLOOR, 12.4f), FastMath.HALF_PI, "master bedroom wardrobe"));
        hideSpots.add(new HideSpot(context, new Vector3f(-17.2f, FF_FLOOR, -10.6f), FastMath.HALF_PI, "servants' wardrobe"));

        dustAnchors.add(new Vector3f(0f, 1.6f, 10f));
        dustAnchors.add(new Vector3f(-12f, 1.6f, 10f));
        dustAnchors.add(new Vector3f(12f, 1.6f, 10f));
        dustAnchors.add(new Vector3f(0f, 1.6f, 4f));
        dustAnchors.add(new Vector3f(12f, 1.6f, -4f));
        dustAnchors.add(new Vector3f(0f, 5.8f, 4f));
        dustAnchors.add(new Vector3f(0f, -2.6f, 0f));
    }

    private void furnitureChandelier(float x, float y, float z) {
        Node chandelier = furniture(SketchfabAssetLoader.Role.CHANDELIER, meshes::chandelier);
        place(chandelier, x, y, z, 0f);
    }

    /** Instantiates a Sketchfab model when available, otherwise the fallback mesh. */
    private Node furniture(SketchfabAssetLoader.Role role, Supplier<Node> fallback) {
        Spatial model = context.models.instance(role);
        Node node = new Node("furniture-" + role.folder);
        if (model != null) {
            node.attachChild(model);
        } else {
            node.attachChild(fallback.get());
        }
        return node;
    }

    private void sconce(float x, float y, float z, float yaw, boolean withLight) {
        Node sconce = meshes.sconce();
        place(sconce, x, y, z, yaw);
        if (withLight) {
            PointLight light = new PointLight(new Vector3f(x, y + 0.3f, z), new ColorRGBA(1f, 0.62f, 0.30f, 1f), 9.5f);
            light.setName("sconce");
            sconce.addLight(light);
            sconce.addControl(new LightFlicker(light, (long) (x * 733 + z * 977), 1.0f));
        }
    }

    // =======================================================================
    //  items
    // =======================================================================

    private void buildItems() {
        // --- the four ritual keys -------------------------------------------
        pickups.add(new PickupItem(context, PickupItem.Kind.KEY,
                new Vector3f(-13f, GF_FLOOR + 0.92f, 10.4f), 0f,
                "Key of Ash", ""));
        pickups.add(new PickupItem(context, PickupItem.Kind.KEY,
                new Vector3f(-9f, GF_FLOOR + 0.92f, -2.5f), 0f,
                "Key of Salt", ""));
        pickups.add(new PickupItem(context, PickupItem.Kind.KEY,
                new Vector3f(-8.4f, FF_FLOOR + 0.92f, 8.4f), 0f,
                "Key of Bone", ""));
        pickups.add(new PickupItem(context, PickupItem.Kind.KEY,
                new Vector3f(11f, BASEMENT_FLOOR + 1.08f, 3.5f), 0f,
                "Key of Blood", ""));

        // --- spare batteries -------------------------------------------------
        float[][] batteries = new float[][]{
                {-15f, GF_FLOOR + 0.12f, 4.6f},
                {3.2f, GF_FLOOR + 0.12f, 12.2f},
                {15.6f, GF_FLOOR + 0.12f, 12.6f},
                {2.6f, FF_FLOOR + 0.12f, 12.2f},
                {13.4f, FF_FLOOR + 0.12f, -10.2f},
                {-12.5f, BASEMENT_FLOOR + 0.12f, 4.5f},
                {-4.4f, FF_FLOOR + 0.12f, -2.2f}
        };
        for (float[] battery : batteries) {
            pickups.add(new PickupItem(context, PickupItem.Kind.BATTERY,
                    new Vector3f(battery[0], battery[1], battery[2]), 0f, "", ""));
        }

        // --- lore notes -------------------------------------------------------
        note(new Vector3f(-8.6f, GF_FLOOR + 0.05f, 12.2f), -0.3f,
                "The First Tenant",
                "We took the house in the winter of 1887. The agent never mentioned the east wing,\n"
                        + "nor why every window there is boarded from the inside.\n\n"
                        + "On the third night my daughter asked who was walking in the walls.\n"
                        + "I told her it was the pipes. There are no pipes in the east wing.");
        note(new Vector3f(-2.5f, GF_FLOOR + 0.05f, 4.6f), 0.2f,
                "House Rules",
                "1. Do not answer the bell after midnight.\n"
                        + "2. Keep every door closed; the draught carries something with it.\n"
                        + "3. If you hear breathing behind you, do not turn around. Walk to the light.\n"
                        + "4. The wardrobe in the library is safe. It has always been safe.");
        note(new Vector3f(-14.2f, GF_FLOOR + 0.05f, -10.4f), 1.1f,
                "Kitchen Ledger",
                "Four keys were cut for the front door, one for each of the household's dead.\n"
                        + "Ash, Salt, Bone and Blood. The smith drank himself blind after the last one.\n\n"
                        + "He said the keyholes moved while he worked.");
        note(new Vector3f(-12.4f, FF_FLOOR + 0.05f, 12.6f), -0.6f,
                "A Mother's Letter",
                "I have hidden the last key where the house cannot reach it, in the vault below.\n"
                        + "If you are reading this, you are already inside. Find the four keys and leave.\n"
                        + "Do not look at it. It wears my husband's face but it is not him.");
        note(new Vector3f(0.6f, FF_FLOOR + 0.05f, 9.2f), 0.4f,
                "Nursery Wall",
                "The child scratched these lines into the plaster, over and over:\n\n"
                        + "IT STANDS IN THE DOORWAY. IT DOES NOT COME IN.\n"
                        + "IT STANDS IN THE DOORWAY. IT DOES NOT COME IN.\n"
                        + "UNTIL THE LIGHT GOES OUT.");
        note(new Vector3f(10.4f, FF_FLOOR + 0.05f, 12.2f), 0.9f,
                "Physician's Report",
                "Subject presents no pulse, no breath, and no reflection, yet walks the upper floor\n"
                        + "each night at the same hour. It avoids the beam of a lamp but is drawn to voices.\n\n"
                        + "Recommendation: keep silence, keep still, keep the light low.");
        note(new Vector3f(6.2f, BASEMENT_FLOOR + 0.05f, -6.4f), -1.2f,
                "Ritual Notes",
                "The seal is not a lock; it is a promise. Break it with the four keys and the house\n"
                        + "will let you go. Fail, and it keeps you: your breath, your heat, your last hour.");

        dustAnchors.add(new Vector3f(11f, BASEMENT_FLOOR + 1.6f, 3.5f));
    }

    private void note(Vector3f position, float yaw, String title, String body) {
        pickups.add(new PickupItem(context, PickupItem.Kind.NOTE, position, yaw, title, body));
    }

    // =======================================================================
    //  lighting
    // =======================================================================

    private void buildLighting() {
        // Near-black ambient so that the flashlight and sconces matter.
        AmbientLight ambient = new AmbientLight();
        ambient.setColor(new ColorRGBA(0.030f, 0.033f, 0.045f, 1f));
        root.addLight(ambient);

        moonLight = new DirectionalLight();
        moonLight.setColor(MOON_COLOR);
        moonLight.setDirection(new Vector3f(-0.45f, -1f, 0.35f).normalizeLocal());
        root.addLight(moonLight);

        // Fixed "hero" lights that carry each floor.
        addRoomLight(new Vector3f(0f, 2.9f, 10f), new ColorRGBA(1f, 0.66f, 0.36f, 1f), 15f, 0.55f);
        addRoomLight(new Vector3f(12f, 2.9f, 10f), new ColorRGBA(1f, 0.58f, 0.30f, 1f), 13f, 0.8f);
        addRoomLight(new Vector3f(-13f, 2.6f, 10f), new ColorRGBA(0.92f, 0.58f, 0.34f, 1f), 10f, 0.9f);
        addRoomLight(new Vector3f(0f, 2.5f, 2.6f), new ColorRGBA(0.70f, 0.66f, 0.60f, 1f), 11f, 1.15f);
        addRoomLight(new Vector3f(0f, 2.9f, -1.5f), new ColorRGBA(0.86f, 0.58f, 0.34f, 1f), 12f, 0.9f);
        addRoomLight(new Vector3f(-12f, 5.9f, 10f), new ColorRGBA(0.86f, 0.60f, 0.40f, 1f), 10f, 1.0f);
        addRoomLight(new Vector3f(12f, 5.9f, 10f), new ColorRGBA(0.82f, 0.56f, 0.34f, 1f), 10f, 1.0f);
        addRoomLight(new Vector3f(-6f, -1.2f, -4f), new ColorRGBA(0.85f, 0.30f, 0.16f, 1f), 9f, 1.4f);
        addRoomLight(new Vector3f(11f, -2.4f, 3.5f), new ColorRGBA(1f, 0.34f, 0.12f, 1f), 8f, 1.6f);
    }

    private void addRoomLight(Vector3f position, ColorRGBA color, float radius, float instability) {
        PointLight light = new PointLight(position, color, radius);
        Node holder = new Node("room-light");
        holder.setLocalTranslation(position);
        holder.addLight(light);
        holder.addControl(new LightFlicker(light, (long) (position.x * 31 + position.y * 71 + position.z * 17), instability));
        root.attachChild(holder);
    }

    // =======================================================================
    //  navigation graph
    // =======================================================================

    private void buildWaypoints() {
        // ---- ground floor ---------------------------------------------------
        node("hall.s", 0f, GF_FLOOR, 7.2f, 0);
        node("hall.c", 0f, GF_FLOOR, 10.5f, 0);
        node("hall.n", 0f, GF_FLOOR, 13.2f, 0);
        node("hall.w", -4.2f, GF_FLOOR, 11.6f, 0);
        node("hall.e", 4.2f, GF_FLOOR, 11.6f, 0);
        node("door.hall", 0f, GF_FLOOR, 5.4f, 0);

        node("gal.1", -15f, GF_FLOOR, 4f, 0);
        node("gal.2", -9f, GF_FLOOR, 4f, 0);
        node("gal.3", -3f, GF_FLOOR, 4f, 0);
        node("gal.4", 3f, GF_FLOOR, 4f, 0);
        node("gal.5", 9f, GF_FLOOR, 4f, 0);
        node("gal.6", 15f, GF_FLOOR, 4f, 0);

        node("lib.door", -12f, GF_FLOOR, 6.2f, 0);
        node("lib.c", -13f, GF_FLOOR, 9.6f, 0);
        node("lib.w", -16.2f, GF_FLOOR, 9.6f, 0);
        node("lib.n", -13f, GF_FLOOR, 12.4f, 0);
        node("door.libgal", -12f, GF_FLOOR, 4.8f, 0);
        node("door.libhall", -5.2f, GF_FLOOR, 10f, 0);

        node("din.c", 12.6f, GF_FLOOR, 9.6f, 0);
        node("din.n", 12.6f, GF_FLOOR, 12.6f, 0);
        node("din.e", 16.2f, GF_FLOOR, 9.6f, 0);
        node("door.dingal", 12f, GF_FLOOR, 4.8f, 0);
        node("door.dinhall", 5.2f, GF_FLOOR, 10f, 0);
        node("din.door", 12f, GF_FLOOR, 6.2f, 0);

        node("kit.door", -12f, GF_FLOOR, 1.2f, 0);
        node("kit.c", -12f, GF_FLOOR, -1.5f, 0);
        node("kit.s", -10.5f, GF_FLOOR, -9f, 0);
        node("kit.stair", -14f, GF_FLOOR, -3.2f, 0);
        node("door.kitgal", -12f, GF_FLOOR, 3.2f, 0);
        node("door.kitstair", -6.8f, GF_FLOOR, -7f, 0);

        node("st.c", 0f, GF_FLOOR, -0.5f, 0);
        node("st.mid", 2.6f, GF_FLOOR, -6.5f, 0);
        node("st.s", 2.6f, GF_FLOOR, -11.5f, 0);
        node("door.stairgal", 0f, GF_FLOOR, 3.2f, 0);
        node("door.stairparl", 6.8f, GF_FLOOR, -7f, 0);

        node("par.c", 12.4f, GF_FLOOR, -2f, 0);
        node("par.s", 12.4f, GF_FLOOR, -10f, 0);
        node("par.e", 16.2f, GF_FLOOR, -6f, 0);
        node("door.pargal", 12f, GF_FLOOR, 3.2f, 0);

        // ---- stairs ----------------------------------------------------------
        node("stair.0", -4f, GF_FLOOR, -11.6f, 0);
        node("stair.1", -4f, 1.5f, -9.2f, 1);
        node("stair.2", -4f, 3.0f, -6.6f, 1);
        node("stair.3", -4f, FF_FLOOR, -3.8f, 2);

        node("cell.0", -14f, GF_FLOOR, -5.2f, 0);
        node("cell.1", -14f, -1.5f, -7.6f, 0);
        node("cell.2", -14f, -3.0f, -10.2f, 0);
        node("cell.3", -13.5f, BASEMENT_FLOOR + 0.05f, -11.3f, 3);

        // ---- basement ---------------------------------------------------------
        node("bas.a", -10.5f, BASEMENT_FLOOR, -9.6f, 3);
        node("bas.b", -11f, BASEMENT_FLOOR, -4.5f, 3);
        node("bas.0", -10.2f, BASEMENT_FLOOR, -11.3f, 3);
        node("bas.c", -10f, BASEMENT_FLOOR, 2.5f, 3);
        node("bas.d", -4f, BASEMENT_FLOOR, 2.5f, 3);
        node("bas.e", 2f, BASEMENT_FLOOR, 2.5f, 3);
        node("bas.f", 6f, BASEMENT_FLOOR, 2.5f, 3);
        node("bas.g", 11f, BASEMENT_FLOOR, -1f, 3);
        node("bas.h", 11f, BASEMENT_FLOOR, 5.5f, 3);
        node("bas.i", 2f, BASEMENT_FLOOR, -6f, 3);
        node("bas.j", -4f, BASEMENT_FLOOR, -6f, 3);
        node("bas.k", 10f, BASEMENT_FLOOR, -7.5f, 3);
        node("bas.l", -13f, BASEMENT_FLOOR, -8.6f, 3);

        // ---- first floor -------------------------------------------------------
        node("ld.n", 0f, FF_FLOOR, -1.5f, 2);
        node("ld.c", 0f, FF_FLOOR, -8f, 2);
        node("ld.e", 3.6f, FF_FLOOR, -10.5f, 2);
        node("ld.s", 0f, FF_FLOOR, -12.6f, 2);
        node("door.ldcorr", 0f, FF_FLOOR, 3.4f, 2);

        node("uc.1", -15f, FF_FLOOR, 4f, 2);
        node("uc.2", -9f, FF_FLOOR, 4f, 2);
        node("uc.3", -3f, FF_FLOOR, 4f, 2);
        node("uc.4", 3f, FF_FLOOR, 4f, 2);
        node("uc.5", 9f, FF_FLOOR, 4f, 2);
        node("uc.6", 15f, FF_FLOOR, 4f, 2);

        node("mb.door", -12f, FF_FLOOR, 6.2f, 2);
        node("mb.c", -13f, FF_FLOOR, 9.6f, 2);
        node("mb.n", -13f, FF_FLOOR, 12.4f, 2);
        node("mb.w", -16.2f, FF_FLOOR, 10.6f, 2);
        node("door.mbcorr", -12f, FF_FLOOR, 4.8f, 2);

        node("nur.door", 0f, FF_FLOOR, 6.4f, 2);
        node("nur.c", 0f, FF_FLOOR, 9.6f, 2);
        node("nur.n", 0f, FF_FLOOR, 12.4f, 2);
        node("nur.e", 3.4f, FF_FLOOR, 9.6f, 2);

        node("stu.door", 12f, FF_FLOOR, 6.2f, 2);
        node("stu.c", 12.4f, FF_FLOOR, 9.6f, 2);
        node("stu.n", 12.4f, FF_FLOOR, 12.6f, 2);
        node("door.stucorr", 12f, FF_FLOOR, 4.8f, 2);

        node("srv.door", -12f, FF_FLOOR, 1.2f, 2);
        node("srv.c", -12.4f, FF_FLOOR, -2f, 2);
        node("srv.s", -13.5f, FF_FLOOR, -9.5f, 2);
        node("door.srvcorr", -12f, FF_FLOOR, 3.4f, 2);
        node("door.srvland", -6.8f, FF_FLOOR, -7f, 2);

        node("gue.c", 12.4f, FF_FLOOR, -2f, 2);
        node("gue.s", 14f, FF_FLOOR, -9.5f, 2);
        node("door.gueland", 6.8f, FF_FLOOR, -7f, 2);

        // ---- links: ground floor ------------------------------------------------
        link("hall.s", "hall.c", "hall.w", "hall.e", "hall.n");
        link("hall.s", "door.hall");
        link("door.hall", "gal.3", "gal.4");
        link("gal.1", "gal.2", "gal.3", "gal.4", "gal.5", "gal.6");
        link("gal.2", "door.libgal");
        link("door.libgal", "lib.door");
        link("lib.door", "lib.c");
        link("lib.c", "lib.w", "lib.n");
        link("hall.w", "door.libhall");
        link("door.libhall", "lib.c");
        link("gal.5", "door.dingal");
        link("door.dingal", "din.door");
        link("din.door", "din.c");
        link("din.c", "din.n", "din.e");
        link("hall.e", "door.dinhall");
        link("door.dinhall", "din.c");
        link("gal.2", "door.kitgal");
        link("door.kitgal", "kit.door");
        link("kit.door", "kit.c");
        link("kit.stair", "kit.c", "kit.s");
        link("kit.stair", "cell.0");
        link("kit.c", "door.kitstair");
        link("door.kitstair", "st.s");
        link("gal.3", "door.stairgal");
        link("gal.4", "door.stairgal");
        link("door.stairgal", "st.c");
        link("st.c", "st.mid");
        link("st.mid", "st.s");
        link("st.s", "stair.0");
        link("st.s", "door.stairparl");
        link("door.stairparl", "par.s");
        link("gal.5", "door.pargal");
        link("door.pargal", "par.c");
        link("par.c", "par.s", "par.e");

        // ---- links: stairs --------------------------------------------------------
        link("stair.0", "stair.1");
        link("stair.1", "stair.2");
        link("stair.2", "stair.3");
        link("stair.3", "ld.n");
        link("st.s", "stair.0");

        link("cell.0", "cell.1");
        link("cell.1", "cell.2");
        link("cell.2", "cell.3");
        link("cell.3", "bas.a");

        // ---- links: basement --------------------------------------------------------
        link("cell.3", "bas.0");
        link("bas.0", "bas.a");
        link("bas.a", "bas.b");
        link("bas.b", "bas.c");
        link("bas.b", "bas.j");
        link("bas.b", "bas.l");
        link("bas.c", "bas.d");
        link("bas.d", "bas.e");
        link("bas.d", "bas.j");
        link("bas.e", "bas.f");
        link("bas.e", "bas.i");
        link("bas.f", "bas.g");
        link("bas.g", "bas.h");
        link("bas.g", "bas.k");
        link("bas.i", "bas.j");

        // ---- links: first floor -------------------------------------------------------
        link("ld.n", "ld.c", "door.ldcorr");
        link("ld.c", "ld.e", "ld.s");
        link("door.ldcorr", "uc.3", "uc.4");
        link("uc.1", "uc.2", "uc.3", "uc.4", "uc.5", "uc.6");
        link("uc.2", "door.mbcorr");
        link("door.mbcorr", "mb.door");
        link("mb.door", "mb.c");
        link("mb.c", "mb.n", "mb.w");
        link("uc.3", "nur.door");
        link("nur.door", "nur.c");
        link("nur.c", "nur.n", "nur.e");
        link("uc.5", "door.stucorr");
        link("door.stucorr", "stu.door");
        link("stu.door", "stu.c");
        link("stu.c", "stu.n");
        link("uc.2", "door.srvcorr");
        link("door.srvcorr", "srv.door");
        link("srv.door", "srv.c");
        link("srv.c", "srv.s");
        link("srv.c", "door.srvland");
        link("door.srvland", "ld.c");
        link("ld.c", "door.gueland");
        link("door.gueland", "gue.c");
        link("gue.c", "gue.s");
    }

    private void node(String key, float x, float y, float z, int floor) {
        waypoints.put(key, nav.add(x, y, z, floor));
    }

    /** Links every consecutive pair of the given waypoint keys. */
    private void link(String... keys) {
        for (int i = 0; i + 1 < keys.length; i++) {
            Integer a = waypoints.get(keys[i]);
            Integer b = waypoints.get(keys[i + 1]);
            if (a == null || b == null) {
                throw new IllegalStateException("Unknown waypoint link: " + keys[i] + " -> " + keys[i + 1]);
            }
            nav.link(a, b);
        }
    }

    // =======================================================================
    //  building blocks
    // =======================================================================

    /** A doorway cut into a wall. */
    private record Gate(float center, float width, float height) {
        static Gate door(float center, float width) {
            return new Gate(center, width, DOOR_HEIGHT);
        }

        static Gate opening(float center, float width, float height) {
            return new Gate(center, width, height);
        }
    }

    private void wallAlongX(float z, float x0, float x1, float y0, float y1, Material material, Gate... gates) {
        List<Gate> list = new ArrayList<>(Arrays.asList(gates));
        list.sort(Comparator.comparingDouble(Gate::center));
        float cursor = Math.min(x0, x1);
        float end = Math.max(x0, x1);
        for (Gate gate : list) {
            float start = gate.center() - gate.width() * 0.5f;
            float stop = gate.center() + gate.width() * 0.5f;
            if (start > cursor + 0.01f) {
                wallSegment((cursor + start) * 0.5f, z, start - cursor, WALL, y0, y1, material);
            }
            float lintel = y0 + gate.height();
            if (y1 > lintel + 0.01f) {
                wallSegment(gate.center(), z, gate.width(), WALL, lintel, y1, material);
            }
            cursor = Math.max(cursor, stop);
        }
        if (cursor < end - 0.01f) {
            wallSegment((cursor + end) * 0.5f, z, end - cursor, WALL, y0, y1, material);
        }
    }

    private void wallAlongZ(float x, float z0, float z1, float y0, float y1, Material material, Gate... gates) {
        List<Gate> list = new ArrayList<>(Arrays.asList(gates));
        list.sort(Comparator.comparingDouble(Gate::center));
        float cursor = Math.min(z0, z1);
        float end = Math.max(z0, z1);
        for (Gate gate : list) {
            float start = gate.center() - gate.width() * 0.5f;
            float stop = gate.center() + gate.width() * 0.5f;
            if (start > cursor + 0.01f) {
                wallSegment(x, (cursor + start) * 0.5f, WALL, start - cursor, y0, y1, material);
            }
            float lintel = y0 + gate.height();
            if (y1 > lintel + 0.01f) {
                wallSegment(x, gate.center(), WALL, gate.width(), lintel, y1, material);
            }
            cursor = Math.max(cursor, stop);
        }
        if (cursor < end - 0.01f) {
            wallSegment(x, (cursor + end) * 0.5f, WALL, end - cursor, y0, y1, material);
        }
    }

    private void wallSegment(float cx, float cz, float sizeX, float sizeZ, float y0, float y1, Material material) {
        staticBox("wall", cx, (y0 + y1) * 0.5f, cz, sizeX, y1 - y0, sizeZ, material, true);
    }

    private void windowOnNorthWall(float x, float floorY) {
        Node window = meshes.window(1.5f, 1.9f);
        place(window, x, floorY + 1.1f, Z_MAX - 0.22f, 180f);
    }

    private void railing(float x0, float x1, float z, float floorY, boolean alongX) {
        for (float x = x0; x <= x1; x += 0.45f) {
            staticBox("baluster", x, floorY + 0.5f, z, 0.06f, 1.0f, 0.06f, materials.darkWood(), false);
        }
        staticBox("handrail", (x0 + x1) * 0.5f, floorY + 1.02f, z, x1 - x0, 0.08f, 0.12f, materials.darkWood(), false);
    }

    private void railing(float x, float floorY) {
        for (float z = -12f; z <= -4f; z += 0.45f) {
            staticBox("baluster", x, floorY + 0.5f, z, 0.06f, 1.0f, 0.06f, materials.darkWood(), false);
        }
        staticBox("handrail", x, floorY + 1.02f, -8f, 0.12f, 0.08f, 8f, materials.darkWood(), false);
    }

    private void ceiling(float x0, float x1, float z0, float z1, float bottomY, Material material) {
        slab(x0, x1, z0, z1, bottomY + SLAB, SLAB, material);
    }

    private void slab(float x0, float x1, float z0, float z1, float topY, float thickness, Material material) {
        Geometry geometry = meshes.box(root, "slab",
                (x0 + x1) * 0.5f, topY - thickness * 0.5f, (z0 + z1) * 0.5f,
                x1 - x0, thickness, z1 - z0, material);
        RigidBodyControl control = new RigidBodyControl(new BoxCollisionShape(
                new Vector3f((x1 - x0) * 0.5f, thickness * 0.5f, (z1 - z0) * 0.5f)), 0f);
        geometry.addControl(control);
        context.physicsSpace.add(geometry);
    }

    private void featureFloor(float x0, float x1, float z0, float z1, Material material) {
        featureFloor(x0, x1, z0, z1, material, GF_FLOOR + 0.02f);
    }

    private void featureFloor(float x0, float x1, float z0, float z1, Material material, float y) {
        meshes.box(root, "floor-finish", (x0 + x1) * 0.5f, y - 0.01f, (z0 + z1) * 0.5f,
                x1 - x0, 0.02f, z1 - z0, material);
    }

    private Geometry staticBox(String name, float cx, float cy, float cz,
                               float sx, float sy, float sz, Material material, boolean collide) {
        Geometry geometry = meshes.box(root, name, cx, cy, cz, sx, sy, sz, material);
        if (collide) {
            RigidBodyControl control = new RigidBodyControl(
                    new BoxCollisionShape(new Vector3f(sx * 0.5f, sy * 0.5f, sz * 0.5f)), 0f);
            geometry.addControl(control);
            context.physicsSpace.add(geometry);
        }
        return geometry;
    }

    private void attachCollider(Spatial node, Vector3f center, Vector3f halfExtents) {
        Geometry collider = new Geometry("prop-collider",
                new com.jme3.scene.shape.Box(halfExtents.x, halfExtents.y, halfExtents.z));
        collider.setLocalTranslation(center);
        collider.setMaterial(materials.voidBlack());
        collider.setCullHint(Spatial.CullHint.Always);
        RigidBodyControl control = new RigidBodyControl(
                new BoxCollisionShape(halfExtents.clone()), 0f);
        collider.addControl(control);
        node.attachChild(collider);
        context.physicsSpace.add(collider);
    }

    private <T extends Spatial> T place(T spatial, float x, float y, float z, float yawDegrees) {
        spatial.setLocalTranslation(x, y, z);
        if (yawDegrees != 0f) {
            spatial.setLocalRotation(new Quaternion().fromAngleAxis(yawDegrees * FastMath.DEG_TO_RAD, Vector3f.UNIT_Y));
        }
        if (spatial.getParent() == null) {
            root.attachChild(spatial);
        }
        return spatial;
    }
}
