package com.mansionhorror;

import com.jme3.asset.AssetManager;
import com.jme3.font.BitmapFont;
import com.jme3.font.BitmapText;
import com.jme3.font.Rectangle;
import com.jme3.material.Material;
import com.jme3.material.RenderState;
import com.jme3.math.ColorRGBA;
import com.jme3.math.FastMath;
import com.jme3.renderer.queue.RenderQueue;
import com.jme3.scene.Geometry;
import com.jme3.scene.Node;
import com.jme3.scene.shape.Quad;

import com.mansionhorror.world.MaterialLibrary;
import com.mansionhorror.world.ProceduralTextures;

/**
 * Immediate-mode style HUD built from {@link BitmapText} nodes and coloured
 * quads. It owns the loading screen, the in-game readouts, the note reader and
 * the two end screens.
 */
public final class HorrorHUD {

    private final AssetManager assetManager;
    private final Node guiNode;
    private final BitmapFont font;
    private final int width;
    private final int height;
    private final Material whiteMaterial;

    private Node crosshair;
    private BitmapText promptText;
    private BitmapText objectiveText;
    private BitmapText keysText;
    private BitmapText statusText;
    private BitmapText messageText;
    private BitmapText hintText;

    private Node batteryGroup;
    private Geometry batteryFill;
    private Node staminaGroup;
    private Geometry staminaFill;

    private Node notePanel;
    private BitmapText noteTitle;
    private BitmapText noteBody;

    private Node hiddenOverlay;
    private BitmapText hiddenText;

    private Node loadingPanel;
    private BitmapText loadingTitle;
    private BitmapText loadingStatus;
    private Geometry loadingBarFill;

    private Node pausePanel;

    private Node endPanel;
    private BitmapText endTitle;
    private BitmapText endSubtitle;
    private BitmapText endHint;

    private float messageTimer;
    private float clock;

    public HorrorHUD(AssetManager assetManager, Node guiNode, BitmapFont font,
                     int width, int height, ProceduralTextures textures) {
        this.assetManager = assetManager;
        this.guiNode = guiNode;
        this.font = font;
        this.width = width;
        this.height = height;
        this.whiteMaterial = new Material(assetManager, MaterialLibrary.UNSHADED_DEF);
        this.whiteMaterial.setTexture("ColorMap", textures.white());
        this.whiteMaterial.setColor("Color", ColorRGBA.White);
        this.whiteMaterial.getAdditionalRenderState().setBlendMode(RenderState.BlendMode.Alpha);
        this.whiteMaterial.setTransparent(true);
    }

    // ----------------------------------------------------------------- build

    public void build() {
        buildCrosshair();
        buildReadouts();
        buildNotePanel();
        buildHiddenOverlay();
        buildLoadingPanel();
        buildEndPanel();
        buildPausePanel();
    }

    private void buildCrosshair() {
        crosshair = new Node("crosshair");
        guiNode.attachChild(crosshair);
        float alpha = 0.55f;
        Geometry horizontal = quad("crosshair-h", 10f, 1.5f, new ColorRGBA(1f, 0.96f, 0.9f, alpha));
        horizontal.setLocalTranslation(width * 0.5f - 5f, height * 0.5f - 0.75f, 0f);
        crosshair.attachChild(horizontal);
        Geometry vertical = quad("crosshair-v", 1.5f, 10f, new ColorRGBA(1f, 0.96f, 0.9f, alpha));
        vertical.setLocalTranslation(width * 0.5f - 0.75f, height * 0.5f - 5f, 0f);
        crosshair.attachChild(vertical);
    }

    private void buildReadouts() {
        promptText = text("prompt", 21f, new ColorRGBA(0.95f, 0.90f, 0.80f, 1f));
        promptText.setLocalTranslation(width * 0.5f - 150f, height * 0.5f - 58f, 1f);
        promptText.setBox(new Rectangle(0f, 0f, 300f, 60f));
        promptText.setAlignment(BitmapFont.Align.Center);
        promptText.setText("");

        objectiveText = text("objective", 18f, new ColorRGBA(0.78f, 0.75f, 0.70f, 0.9f));
        objectiveText.setLocalTranslation(28f, height - 40f, 1f);
        objectiveText.setText("Objective: find the four ritual keys.");

        keysText = text("keys", 20f, new ColorRGBA(0.92f, 0.80f, 0.50f, 1f));
        keysText.setLocalTranslation(width - 190f, height - 42f, 1f);
        keysText.setText("Keys 0/4");

        statusText = text("status", 18f, new ColorRGBA(0.82f, 0.80f, 0.78f, 0.95f));
        statusText.setLocalTranslation(28f, 96f, 1f);
        statusText.setText("");

        messageText = text("message", 20f, new ColorRGBA(0.95f, 0.86f, 0.72f, 1f));
        messageText.setLocalTranslation(width * 0.5f - 260f, height * 0.72f, 1f);
        messageText.setBox(new Rectangle(0f, 0f, 520f, 70f));
        messageText.setAlignment(BitmapFont.Align.Center);
        messageText.setText("");

        hintText = text("hint", 15f, new ColorRGBA(0.62f, 0.60f, 0.58f, 0.85f));
        hintText.setLocalTranslation(28f, 26f, 1f);
        hintText.setText("WASD move   Shift sprint   Ctrl crouch   E interact   F flashlight   Esc pause");

        batteryGroup = bar("battery-bar", 28f, 62f, 220f, 12f, new ColorRGBA(0.85f, 0.80f, 0.45f, 0.9f));
        staminaGroup = bar("stamina-bar", 28f, 42f, 220f, 8f, new ColorRGBA(0.55f, 0.75f, 0.85f, 0.8f));
        batteryFill = (Geometry) batteryGroup.getChild("fill");
        staminaFill = (Geometry) staminaGroup.getChild("fill");
    }

    private void buildNotePanel() {
        notePanel = new Node("note-panel");
        notePanel.setLocalTranslation(0f, 0f, 0f);
        notePanel.attachChild(quad("note-bg", width * 0.52f, height * 0.62f, new ColorRGBA(0.05f, 0.045f, 0.04f, 0.93f)));
        notePanel.getChild("note-bg").setLocalTranslation(width * 0.24f, height * 0.19f, 0f);

        Geometry border = quad("note-border", width * 0.52f, 2f, new ColorRGBA(0.55f, 0.45f, 0.28f, 0.7f));
        border.setLocalTranslation(width * 0.24f, height * 0.19f + height * 0.62f - 2f, 1f);
        notePanel.attachChild(border);

        noteTitle = text("note-title", 30f, new ColorRGBA(0.95f, 0.85f, 0.62f, 1f));
        noteTitle.setLocalTranslation(width * 0.28f, height * 0.19f + height * 0.56f, 2f);
        notePanel.attachChild(noteTitle);

        noteBody = text("note-body", 19f, new ColorRGBA(0.88f, 0.85f, 0.78f, 1f));
        noteBody.setLocalTranslation(width * 0.28f, height * 0.19f + height * 0.50f, 2f);
        noteBody.setBox(new Rectangle(0f, 0f, width * 0.44f, height * 0.46f));
        notePanel.attachChild(noteBody);

        BitmapText close = text("note-close", 15f, new ColorRGBA(0.65f, 0.62f, 0.56f, 0.9f));
        close.setLocalTranslation(width * 0.28f, height * 0.21f, 2f);
        close.setText("[E] put the page down");
        notePanel.attachChild(close);

        notePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
        guiNode.attachChild(notePanel);
    }

    private void buildHiddenOverlay() {
        hiddenOverlay = new Node("hidden-overlay");
        Geometry tint = quad("hidden-tint", width, height, new ColorRGBA(0f, 0f, 0f, 0.45f));
        hiddenOverlay.attachChild(tint);
        // Wardrobe slats: three dark bars to sell the "looking out" feeling.
        for (int i = 0; i < 3; i++) {
            Geometry slat = quad("slat" + i, width, 26f, new ColorRGBA(0.02f, 0.02f, 0.02f, 0.92f));
            slat.setLocalTranslation(0f, height * (0.28f + i * 0.22f), 1f);
            hiddenOverlay.attachChild(slat);
        }
        hiddenText = text("hidden-text", 20f, new ColorRGBA(0.85f, 0.82f, 0.75f, 0.95f));
        hiddenText.setLocalTranslation(width * 0.5f - 150f, height * 0.5f + 40f, 2f);
        hiddenText.setText("Hold still.  [E] to leave");
        hiddenOverlay.attachChild(hiddenText);
        hiddenOverlay.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
        guiNode.attachChild(hiddenOverlay);
    }

    private void buildLoadingPanel() {
        loadingPanel = new Node("loading");
        Geometry background = quad("loading-bg", width, height, new ColorRGBA(0.015f, 0.014f, 0.017f, 1f));
        loadingPanel.attachChild(background);
        loadingTitle = text("loading-title", 58f, new ColorRGBA(0.86f, 0.80f, 0.68f, 1f));
        loadingTitle.setLocalTranslation(width * 0.5f - 250f, height * 0.66f, 2f);
        loadingTitle.setBox(new Rectangle(0f, 0f, 500f, 90f));
        loadingTitle.setAlignment(BitmapFont.Align.Center);
        loadingTitle.setText("MANSION HORROR");
        loadingPanel.attachChild(loadingTitle);

        BitmapText subtitle = text("loading-sub", 18f, new ColorRGBA(0.52f, 0.50f, 0.47f, 1f));
        subtitle.setLocalTranslation(width * 0.5f - 250f, height * 0.58f, 2f);
        subtitle.setBox(new Rectangle(0f, 0f, 500f, 40f));
        subtitle.setAlignment(BitmapFont.Align.Center);
        subtitle.setText("a Victorian haunting");
        loadingPanel.attachChild(subtitle);

        loadingStatus = text("loading-status", 16f, new ColorRGBA(0.72f, 0.70f, 0.66f, 1f));
        loadingStatus.setLocalTranslation(width * 0.5f - 300f, height * 0.40f, 2f);
        loadingStatus.setBox(new Rectangle(0f, 0f, 600f, 40f));
        loadingStatus.setAlignment(BitmapFont.Align.Center);
        loadingStatus.setText("preparing the house...");
        loadingPanel.attachChild(loadingStatus);

        Node barGroup = bar("loading-bar", width * 0.5f - 200f, height * 0.34f, 400f, 10f,
                new ColorRGBA(0.62f, 0.42f, 0.28f, 0.95f));
        loadingPanel.attachChild(barGroup);
        loadingBarFill = (Geometry) barGroup.getChild("fill");
        loadingBarFill.setLocalScale(0.02f, 1f, 1f);

        guiNode.attachChild(loadingPanel);
    }

    private void buildEndPanel() {
        endPanel = new Node("end-panel");
        Geometry background = quad("end-bg", width, height, new ColorRGBA(0.02f, 0.005f, 0.005f, 0.88f));
        endPanel.attachChild(background);
        endTitle = text("end-title", 66f, new ColorRGBA(0.72f, 0.06f, 0.05f, 1f));
        endTitle.setLocalTranslation(width * 0.5f - 400f, height * 0.62f, 2f);
        endTitle.setBox(new Rectangle(0f, 0f, 800f, 90f));
        endTitle.setAlignment(BitmapFont.Align.Center);
        endPanel.attachChild(endTitle);

        endSubtitle = text("end-sub", 22f, new ColorRGBA(0.82f, 0.78f, 0.72f, 1f));
        endSubtitle.setLocalTranslation(width * 0.5f - 400f, height * 0.50f, 2f);
        endSubtitle.setBox(new Rectangle(0f, 0f, 800f, 100f));
        endSubtitle.setAlignment(BitmapFont.Align.Center);
        endPanel.attachChild(endSubtitle);

        endHint = text("end-hint", 19f, new ColorRGBA(0.62f, 0.58f, 0.52f, 1f));
        endHint.setLocalTranslation(width * 0.5f - 300f, height * 0.30f, 2f);
        endHint.setBox(new Rectangle(0f, 0f, 600f, 40f));
        endHint.setAlignment(BitmapFont.Align.Center);
        endHint.setText("[R] descend again        [Esc] quit");
        endPanel.attachChild(endHint);

        endPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
        guiNode.attachChild(endPanel);
    }

    private void buildPausePanel() {
        pausePanel = new Node("pause-panel");
        Geometry background = quad("pause-bg", width, height, new ColorRGBA(0.01f, 0.01f, 0.012f, 0.72f));
        pausePanel.attachChild(background);
        BitmapText title = text("pause-title", 52f, new ColorRGBA(0.88f, 0.84f, 0.74f, 1f));
        title.setLocalTranslation(width * 0.5f - 250f, height * 0.58f, 1f);
        title.setBox(new Rectangle(0f, 0f, 500f, 70f));
        title.setAlignment(BitmapFont.Align.Center);
        title.setText("PAUSED");
        pausePanel.attachChild(title);
        BitmapText hint = text("pause-hint", 19f, new ColorRGBA(0.66f, 0.63f, 0.58f, 1f));
        hint.setLocalTranslation(width * 0.5f - 250f, height * 0.46f, 1f);
        hint.setBox(new Rectangle(0f, 0f, 500f, 60f));
        hint.setAlignment(BitmapFont.Align.Center);
        hint.setText("[Esc] resume        [Q] leave the house");
        pausePanel.attachChild(hint);
        pausePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
        guiNode.attachChild(pausePanel);
    }

    public void showPause() {
        pausePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Inherit);
    }

    public void hidePause() {
        pausePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
    }

    // -------------------------------------------------------------- utilities

    private BitmapText text(String name, float size, ColorRGBA color) {
        BitmapText bitmapText = new BitmapText(font, false);
        bitmapText.setName(name);
        bitmapText.setSize(size);
        bitmapText.setColor(color);
        bitmapText.setQueueBucket(RenderQueue.Bucket.Gui);
        return bitmapText;
    }

    private Geometry quad(String name, float w, float h, ColorRGBA color) {
        Geometry geometry = new Geometry(name, new Quad(w, h));
        Material material = whiteMaterial.clone();
        material.setColor("Color", color);
        geometry.setMaterial(material);
        geometry.setQueueBucket(RenderQueue.Bucket.Gui);
        return geometry;
    }

    /** Horizontal bar with a dark background and a coloured fill. */
    private Node bar(String name, float x, float y, float w, float h, ColorRGBA fillColor) {
        Node group = new Node(name);
        group.setLocalTranslation(x, y, 1f);
        Geometry background = quad(name + "-bg", w, h, new ColorRGBA(0.05f, 0.05f, 0.05f, 0.55f));
        group.attachChild(background);
        Geometry fill = quad("fill", w, h, fillColor);
        fill.setName("fill");
        fill.setLocalTranslation(0f, 0f, 0.5f);
        group.attachChild(fill);
        guiNode.attachChild(group);
        return group;
    }

    // ----------------------------------------------------------------- update

    public void update(float tpf) {
        clock += tpf;
        if (messageTimer > 0f) {
            messageTimer -= tpf;
            float alpha = FastMath.clamp(messageTimer, 0f, 1f);
            ColorRGBA color = messageText.getColor().clone();
            color.a = alpha;
            messageText.setColor(color);
            if (messageTimer <= 0f) {
                messageText.setText("");
            }
        }
        if (crosshair != null) {
            crosshair.setLocalScale(1f + 0.03f * FastMath.sin(clock * 2.4f), 1f + 0.03f * FastMath.sin(clock * 2.4f), 1f);
        }
    }

    public void setPrompt(String prompt) {
        if (prompt == null) {
            promptText.setText("");
            return;
        }
        if (!prompt.equals(promptText.getText())) {
            promptText.setText(prompt);
        }
    }

    public void setObjective(String objective) {
        if (objective != null && !objective.equals(objectiveText.getText())) {
            objectiveText.setText("Objective: " + objective);
        }
    }

    public void setKeys(int collected, int total) {
        String value = "Keys " + collected + "/" + total;
        if (!value.equals(keysText.getText())) {
            keysText.setText(value);
            keysText.setColor(collected >= total
                    ? new ColorRGBA(0.95f, 0.85f, 0.35f, 1f)
                    : new ColorRGBA(0.92f, 0.80f, 0.50f, 1f));
        }
    }

    public void setBattery(float fraction) {
        float value = FastMath.clamp(fraction, 0.001f, 1f);
        batteryFill.setLocalScale(value, 1f, 1f);
        Material material = batteryFill.getMaterial();
        material.setColor("Color", fraction < 0.18f
                ? new ColorRGBA(0.85f, 0.22f, 0.15f, 0.95f)
                : new ColorRGBA(0.85f, 0.80f, 0.45f, 0.9f));
    }

    public void setStamina(float fraction) {
        float value = FastMath.clamp(fraction, 0.001f, 1f);
        staminaFill.setLocalScale(value, 1f, 1f);
        Material material = staminaFill.getMaterial();
        material.setColor("Color", fraction < 0.25f
                ? new ColorRGBA(0.80f, 0.40f, 0.20f, 0.85f)
                : new ColorRGBA(0.55f, 0.75f, 0.85f, 0.8f));
    }

    public void setStatus(String status) {
        if (status == null) {
            statusText.setText("");
            return;
        }
        if (!status.equals(statusText.getText())) {
            statusText.setText(status);
        }
    }

    public void showMessage(String message, float seconds) {
        messageText.setText(message);
        ColorRGBA color = messageText.getColor().clone();
        color.a = 1f;
        messageText.setColor(color);
        messageTimer = Math.max(1f, seconds);
    }

    public void showNote(String title, String body) {
        noteTitle.setText(title);
        noteBody.setText(body);
        notePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Inherit);
        promptText.setText("");
    }

    public void closeNote() {
        notePanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
    }

    public boolean isNoteVisible() {
        return notePanel.getCullHint() != com.jme3.scene.Spatial.CullHint.Always;
    }

    public void setHidden(boolean hidden) {
        hiddenOverlay.setCullHint(hidden
                ? com.jme3.scene.Spatial.CullHint.Inherit
                : com.jme3.scene.Spatial.CullHint.Always);
    }

    public void setPlaying(boolean playing) {
        crosshair.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        promptText.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        objectiveText.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        keysText.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        statusText.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        hintText.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        batteryGroup.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
        staminaGroup.setCullHint(playing ? com.jme3.scene.Spatial.CullHint.Inherit : com.jme3.scene.Spatial.CullHint.Always);
    }

    public void showLoading(String status, float progress) {
        loadingPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Inherit);
        loadingStatus.setText(status);
        loadingBarFill.setLocalScale(FastMath.clamp(progress, 0.02f, 1f), 1f, 1f);
    }

    public void hideLoading() {
        loadingPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
    }

    public void showGameOver(String reason) {
        endTitle.setColor(new ColorRGBA(0.72f, 0.06f, 0.05f, 1f));
        endTitle.setText("YOU DIED");
        endSubtitle.setText(reason);
        endHint.setText("[R] descend again        [Esc] quit");
        endPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Inherit);
        setPlaying(false);
    }

    public void showVictory(String subtitle) {
        endTitle.setColor(new ColorRGBA(0.88f, 0.84f, 0.70f, 1f));
        endTitle.setText("YOU ESCAPED");
        endSubtitle.setText(subtitle);
        endHint.setText("[R] play again        [Esc] quit");
        endPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Inherit);
        setPlaying(false);
    }

    public void hideEndPanel() {
        endPanel.setCullHint(com.jme3.scene.Spatial.CullHint.Always);
    }

    public BitmapText messageText() {
        return messageText;
    }

    public float clock() {
        return clock;
    }
}
