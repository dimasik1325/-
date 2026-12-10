package com.mansionhorror;

import com.jme3.asset.AssetManager;
import com.jme3.audio.AudioBuffer;
import com.jme3.audio.AudioData;
import com.jme3.audio.AudioKey;
import com.jme3.audio.AudioNode;
import com.jme3.math.FastMath;
import com.jme3.math.Vector3f;
import com.jme3.scene.Node;
import com.jme3.util.BufferUtils;

import javax.sound.sampled.AudioFileFormat;
import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioInputStream;
import javax.sound.sampled.UnsupportedAudioFileException;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.ListIterator;
import java.util.List;
import java.util.Map;
import java.util.Random;

/**
 * Fully procedural sound engine.
 *
 * <p>Every single sound in the game is synthesised at start-up: PCM float
 * samples are rendered by small DSP routines, encoded as a 16-bit WAV through
 * {@link AudioSystem} (so the audio really goes through
 * {@code javax.sound.sampled}), decoded back and handed to jME as an
 * {@link AudioBuffer}. No audio files ship with the project.</p>
 */
public final class ProceduralAudio {

    /** Every synthesised sound. */
    public enum Sound {
        AMBIENT_DRONE(8.0f, true),
        HEARTBEAT(1.15f, true),
        BREATH(3.2f, true),
        FOOTSTEP_WOOD(0.30f, false),
        FOOTSTEP_STONE(0.30f, false),
        DOOR_CREAK(1.7f, false),
        DOOR_CLOSE(0.55f, false),
        KEY_PICKUP(0.75f, false),
        BATTERY_PICKUP(0.45f, false),
        PAPER(0.55f, false),
        GATE_LOCKED(0.95f, false),
        SCREECH(1.5f, false),
        SCREAM(2.3f, false),
        MONSTER_GROWL(3.0f, true),
        WHISPER(4.0f, false);

        final float duration;
        final boolean loop;

        Sound(float duration, boolean loop) {
            this.duration = duration;
            this.loop = loop;
        }
    }

    private static final int SAMPLE_RATE = 22050;
    private static final float TAU = FastMath.TWO_PI;

    private final AssetManager assetManager;
    private final Node audioRoot;
    private final Map<Sound, AudioBuffer> buffers = new EnumMap<>(Sound.class);
    private final List<Playing> playing = new ArrayList<>();

    private AudioNode ambient;
    private AudioNode heartbeat;
    private AudioNode breath;
    private float masterVolume;
    private boolean heartbeatStarted;

    private record Playing(AudioNode node, float remaining) {
    }

    public ProceduralAudio(AssetManager assetManager, Node audioRoot, float masterVolume) {
        this.assetManager = assetManager;
        this.audioRoot = audioRoot;
        this.masterVolume = masterVolume;
    }

    // ------------------------------------------------------------- lifecycle

    /** Synthesises every sound. Call once on the render thread during init. */
    public void generateAll() {
        long start = System.currentTimeMillis();
        for (Sound sound : Sound.values()) {
            buffers.put(sound, render(sound));
        }
        System.out.println("[audio] synthesised " + buffers.size() + " sounds in "
                + (System.currentTimeMillis() - start) + " ms");
    }

    /**
     * True once playback was found to be impossible (headless run, no sound
     * device). Avoids repeating the same failure for every single sound.
     */
    private boolean playbackUnavailable = false;

    /** Plays a node, or mutes the whole soundscape if there is no device. */
    private void safePlay(AudioNode node) {
        if (node == null || playbackUnavailable) {
            return;
        }
        try {
            node.play();
        } catch (RuntimeException ex) {
            playbackUnavailable = true;
            System.err.println("[audio] playback unavailable (" + ex.getMessage()
                    + ") - continuing without sound");
        }
    }

    /** Public wrapper so callers never crash on a machine without sound. */
    public void play(AudioNode node) {
        safePlay(node);
    }

    /** Stops a node, tolerating a missing audio renderer. */
    private void safeStop(AudioNode node) {
        if (node == null || playbackUnavailable) {
            return;
        }
        try {
            node.stop();
        } catch (RuntimeException ex) {
            playbackUnavailable = true;
        }
    }

    /** Public wrapper for {@link #safeStop}. */
    public void stop(AudioNode node) {
        safeStop(node);
    }

    /** Starts the looping ambient bed, heartbeat and breathing tracks. */
    public void startAmbient() {
        if (ambient == null) {
            ambient = makeLoop(Sound.AMBIENT_DRONE, 0.0f);
            safePlay(ambient);
        }
        if (heartbeat == null) {
            heartbeat = makeLoop(Sound.HEARTBEAT, 0.0f);
        }
        if (breath == null) {
            breath = makeLoop(Sound.BREATH, 0.0f);
        }
        ambient.setVolume(0.35f * masterVolume);
        heartbeat.setVolume(0f);
        breath.setVolume(0f);
    }

    public void stopAll() {
        if (ambient != null) {
            safeStop(ambient);
            ambient.removeFromParent();
            ambient = null;
        }
        if (heartbeat != null) {
            safeStop(heartbeat);
            heartbeat.removeFromParent();
            heartbeat = null;
            heartbeatStarted = false;
        }
        if (breath != null) {
            safeStop(breath);
            breath.removeFromParent();
            breath = null;
        }
        for (Playing entry : playing) {
            safeStop(entry.node);
            entry.node.removeFromParent();
        }
        playing.clear();
    }

    // ----------------------------------------------------------------- output

    /** Non positional one-shot. */
    public AudioNode play2D(Sound sound, float volume, float pitch) {
        AudioBuffer buffer = buffers.get(sound);
        if (buffer == null) {
            return null;
        }
        AudioNode node = createNode(sound, buffer, volume, pitch, false);
        audioRoot.attachChild(node);
        safePlay(node);
        playing.add(new Playing(node, sound.duration / Math.max(0.2f, pitch) + 0.25f));
        return node;
    }

    /** Positional one-shot in world space. */
    public AudioNode play3D(Sound sound, Vector3f position, float volume, float pitch) {
        AudioBuffer buffer = buffers.get(sound);
        if (buffer == null) {
            return null;
        }
        AudioNode node = createNode(sound, buffer, volume, pitch, true);
        node.setLocalTranslation(position);
        audioRoot.attachChild(node);
        safePlay(node);
        playing.add(new Playing(node, sound.duration / Math.max(0.2f, pitch) + 0.25f));
        return node;
    }

    /** Creates (but does not play) a looping node owned by the caller. */
    public AudioNode createLoop(Sound sound, float volume) {
        AudioBuffer buffer = buffers.get(sound);
        if (buffer == null) {
            return null;
        }
        AudioNode node = createNode(sound, buffer, volume, 1f, true);
        node.setLooping(true);
        node.setPositional(true);
        node.setRefDistance(2.5f);
        node.setMaxDistance(28f);
        audioRoot.attachChild(node);
        return node;
    }

    private AudioNode makeLoop(Sound sound, float volume) {
        AudioBuffer buffer = buffers.get(sound);
        AudioNode node = createNode(sound, buffer, volume, 1f, false);
        node.setLooping(true);
        node.setPositional(false);
        node.setReverbEnabled(false);
        audioRoot.attachChild(node);
        return node;
    }

    private AudioNode createNode(Sound sound, AudioBuffer buffer, float volume, float pitch, boolean positional) {
        AudioNode node = new AudioNode();
        node.setName("proc-" + sound.name());
        node.setAudioData(buffer, new AudioKey("proc-" + sound.name(), false, false));
        node.setVolume(FastMath.clamp(volume, 0f, 1f) * masterVolume);
        node.setPitch(FastMath.clamp(pitch, 0.2f, 4f));
        node.setPositional(positional);
        node.setReverbEnabled(false);
        if (positional) {
            node.setRefDistance(2.0f);
            node.setMaxDistance(32f);
        }
        return node;
    }

    // -------------------------------------------------------------- per frame

    /**
     * Updates the adaptive mix.
     *
     * @param stamina          player stamina 0..1
     * @param monsterDistance  distance to the stalker in metres (99 = far away)
     * @param hidden           whether the player is inside a wardrobe
     */
    public void update(float tpf, float stamina, float monsterDistance, boolean hidden) {
        if (ambient != null) {
            float tension = FastMath.clamp(1f - monsterDistance / 30f, 0f, 1f);
            ambient.setVolume((0.30f + 0.18f * tension) * masterVolume);
            ambient.setPitch(0.92f + 0.16f * tension);
        }

        if (heartbeat != null) {
            float proximity = FastMath.clamp(1f - monsterDistance / 26f, 0f, 1f);
            float volume = proximity * proximity * 0.85f * (hidden ? 1.15f : 1f);
            heartbeat.setVolume(FastMath.clamp(volume, 0f, 1f) * masterVolume);
            heartbeat.setPitch(1.05f + 0.55f * proximity);
            if (volume > 0.02f && !heartbeatStarted) {
                safePlay(heartbeat);
                heartbeatStarted = true;
            } else if (volume <= 0.02f && heartbeatStarted) {
                safeStop(heartbeat);
                heartbeatStarted = false;
            }
        }

        if (breath != null) {
            float fatigue = FastMath.clamp(1f - stamina, 0f, 1f);
            breath.setVolume(FastMath.clamp(0.55f * fatigue * fatigue, 0f, 1f) * masterVolume);
            breath.setPitch(0.85f + 0.5f * fatigue);
        }

        for (ListIterator<Playing> iterator = playing.listIterator(); iterator.hasNext(); ) {
            Playing entry = iterator.next();
            float remaining = entry.remaining - tpf;
            if (remaining <= 0f) {
                safeStop(entry.node);
                entry.node.removeFromParent();
                iterator.remove();
            } else {
                iterator.set(new Playing(entry.node, remaining));
            }
        }
    }

    public void setMasterVolume(float volume) {
        this.masterVolume = FastMath.clamp(volume, 0f, 1f);
    }

    public float masterVolume() {
        return masterVolume;
    }

    public AssetManager assetManager() {
        return assetManager;
    }

    // =======================================================================
    //  synthesis
    // =======================================================================

    private AudioBuffer render(Sound sound) {
        float[] samples = switch (sound) {
            case AMBIENT_DRONE -> ambientDrone();
            case HEARTBEAT -> heartbeat();
            case BREATH -> breathing();
            case FOOTSTEP_WOOD -> footstep(false);
            case FOOTSTEP_STONE -> footstep(true);
            case DOOR_CREAK -> creak();
            case DOOR_CLOSE -> doorClose();
            case KEY_PICKUP -> chime(1480f, 0.75f);
            case BATTERY_PICKUP -> blip();
            case PAPER -> paper();
            case GATE_LOCKED -> lockedGate();
            case SCREECH -> screech();
            case SCREAM -> scream();
            case MONSTER_GROWL -> growl();
            case WHISPER -> whisper();
        };
        normalise(samples, 0.92f);
        byte[] pcm = toPcm16(samples);
        byte[] wav = encodeWav(pcm);
        byte[] decoded = decodeWav(wav);
        if (decoded == null || decoded.length == 0) {
            decoded = pcm; // extremely defensive: never leave the game silent
        }
        AudioBuffer buffer = new AudioBuffer();
        buffer.setupFormat(1, 16, SAMPLE_RATE);
        buffer.updateData(BufferUtils.createByteBuffer(decoded));
        return buffer;
    }

    private float[] ambientDrone() {
        int n = sampleCount(Sound.AMBIENT_DRONE.duration);
        float[] out = new float[n];
        Random random = new Random(0xA11CE);
        float lowpass = 0f;
        float rumble = 0f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float white = random.nextFloat() * 2f - 1f;
            lowpass += 0.0035f * (white - lowpass);
            rumble += 0.00022f * (white - rumble);
            float drone = (float) (Math.sin(t * TAU * 40f) * 0.40
                    + Math.sin(t * TAU * 60.125f + 1.3) * 0.26
                    + Math.sin(t * TAU * 79.875f + 2.9) * 0.14
                    + Math.sin(t * TAU * 120.25f + 0.7) * 0.06);
            float swell = 0.55f + 0.45f * (float) Math.sin(t * TAU * 0.125f + 0.4);
            float breathing = 0.85f + 0.15f * (float) Math.sin(t * TAU * 0.25f);
            out[i] = (drone * 0.35f * swell + lowpass * 2.4f * breathing + rumble * 9f) * 0.9f;
        }
        return out;
    }

    private float[] heartbeat() {
        int n = sampleCount(Sound.HEARTBEAT.duration);
        float[] out = new float[n];
        Random random = new Random(77);
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            out[i] = thump(t, 0.00f, 46f, 1.0f, random)
                    + thump(t, 0.30f, 38f, 0.72f, random)
                    + thump(t, 0.52f, 32f, 0.22f, random) * 0.4f;
        }
        return out;
    }

    private float thump(float t, float start, float frequency, float gain, Random random) {
        float x = t - start;
        if (x < 0f) {
            return 0f;
        }
        float envelope = (float) Math.exp(-x * 13f);
        float body = (float) Math.sin(x * TAU * frequency * (1f - 0.35f * Math.min(1f, x * 8f)));
        float click = (random.nextFloat() * 2f - 1f) * (float) Math.exp(-x * 70f) * 0.35f;
        return (body * 0.9f + click) * envelope * gain;
    }

    private float[] breathing() {
        int n = sampleCount(Sound.BREATH.duration);
        float[] out = new float[n];
        Random random = new Random(0xBEEF);
        float low = 0f;
        float band = 0f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float phase = (t / 1.6f) % 1f;              // two breaths per loop
            float inhale = (float) Math.pow(Math.max(0f, Math.sin(phase * Math.PI)), 1.6);
            float exhale = (float) Math.pow(Math.max(0f, Math.sin((phase - 0.5f) * Math.PI)), 2.2);
            float white = random.nextFloat() * 2f - 1f;
            low += 0.02f * (white - low);
            band += 0.16f * (white - band);
            float hiss = (band - low) * 0.7f;
            out[i] = hiss * (inhale * 1.25f + exhale * 0.75f);
        }
        return out;
    }

    private float[] footstep(boolean stone) {
        int n = sampleCount(Sound.FOOTSTEP_WOOD.duration);
        float[] out = new float[n];
        Random random = new Random(stone ? 91 : 92);
        float low = 0f;
        float base = stone ? 150f : 92f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float white = random.nextFloat() * 2f - 1f;
            low += (stone ? 0.42f : 0.24f) * (white - low);
            float envelope = (float) Math.exp(-t * (stone ? 34f : 26f));
            float body = (float) Math.sin(t * TAU * base * (1f - 0.25f * Math.min(1f, t * 12f)));
            float grit = low * (stone ? 1.7f : 1.15f);
            out[i] = (body * 0.55f + grit) * envelope;
        }
        return out;
    }

    private float[] creak() {
        int n = sampleCount(Sound.DOOR_CREAK.duration);
        float[] out = new float[n];
        Random random = new Random(1234);
        double phase = 0;
        double phase2 = 0;
        float envelope = 1f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            // Stick-slip friction: a wobbling frequency plus random jumps.
            double frequency = 210 + 90 * Math.sin(t * 7.3) + 45 * Math.sin(t * 17.1) + 30 * random.nextGaussian();
            phase += TAU * frequency / SAMPLE_RATE;
            phase2 += TAU * frequency * 1.61 / SAMPLE_RATE;
            float tone = (float) (Math.sin(phase) * 0.55 + Math.sin(phase2) * 0.3);
            float rasp = (random.nextFloat() * 2f - 1f) * 0.25f;
            float attack = Math.min(1f, t * 22f);
            float release = Math.min(1f, Math.max(0f, (Sound.DOOR_CREAK.duration - t) * 3.2f));
            envelope = attack * release;
            out[i] = (tone + rasp) * envelope * 0.8f;
        }
        return out;
    }

    private float[] doorClose() {
        int n = sampleCount(Sound.DOOR_CLOSE.duration);
        float[] out = new float[n];
        Random random = new Random(43);
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float envelope = (float) Math.exp(-t * 17f);
            float body = (float) Math.sin(t * TAU * 74f) * 0.75f
                    + (float) Math.sin(t * TAU * 131f) * 0.35f
                    + (float) Math.sin(t * TAU * 197f) * 0.2f;
            float noise = (random.nextFloat() * 2f - 1f) * (float) Math.exp(-t * 60f) * 0.6f;
            out[i] = (body + noise) * envelope;
        }
        return out;
    }

    private float[] chime(float frequency, float duration) {
        int n = sampleCount(duration);
        float[] out = new float[n];
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float envelope = (float) Math.exp(-t * 6.5f);
            float partial = (float) (Math.sin(t * TAU * frequency) * 0.55
                    + Math.sin(t * TAU * frequency * 1.51) * 0.30
                    + Math.sin(t * TAU * frequency * 2.33) * 0.18);
            out[i] = partial * envelope * Math.min(1f, t * 200f);
        }
        return out;
    }

    private float[] blip() {
        int n = sampleCount(Sound.BATTERY_PICKUP.duration);
        float[] out = new float[n];
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float frequency = 620f + 900f * Math.min(1f, t * 9f);
            float square = Math.signum((float) Math.sin(t * TAU * frequency));
            float envelope = (float) Math.exp(-t * 9f);
            out[i] = square * envelope * 0.35f;
        }
        return out;
    }

    private float[] paper() {
        int n = sampleCount(Sound.PAPER.duration);
        float[] out = new float[n];
        Random random = new Random(808);
        float highpass = 0f;
        float previous = 0f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float white = random.nextFloat() * 2f - 1f;
            highpass = 0.85f * (highpass + white - previous);
            previous = white;
            float flutter = 0.55f + 0.45f * (float) Math.sin(t * TAU * 11f);
            float envelope = (float) Math.sin(Math.PI * Math.min(1f, t / Sound.PAPER.duration));
            out[i] = highpass * flutter * envelope * 0.5f;
        }
        return out;
    }

    private float[] lockedGate() {
        int n = sampleCount(Sound.GATE_LOCKED.duration);
        float[] out = new float[n];
        Random random = new Random(5150);
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float envelope = (float) Math.exp(-t * 5.5f);
            float clank = (float) (Math.sin(t * TAU * 96f) * 0.5
                    + Math.sin(t * TAU * 233f) * 0.35
                    + Math.sin(t * TAU * 371f) * 0.22
                    + Math.sin(t * TAU * 517f) * 0.12);
            float noise = (random.nextFloat() * 2f - 1f) * (float) Math.exp(-t * 26f) * 0.5f;
            out[i] = (clank + noise) * envelope;
        }
        return out;
    }

    private float[] screech() {
        int n = sampleCount(Sound.SCREECH.duration);
        float[] out = new float[n];
        Random random = new Random(666);
        double phase = 0;
        double phase2 = 0;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float progress = t / Sound.SCREECH.duration;
            double frequency = 320 + 900 * Math.pow(progress, 0.6)
                    + 120 * Math.sin(t * TAU * 9.5) + 40 * random.nextGaussian();
            phase += TAU * frequency / SAMPLE_RATE;
            phase2 += TAU * frequency * 1.057 / SAMPLE_RATE;
            double value = Math.sin(phase) + Math.sin(phase2) * 0.8
                    + Math.sin(phase * 2.02) * 0.3;
            float distorted = (float) Math.tanh(value * 2.4);
            float noise = (random.nextFloat() * 2f - 1f) * 0.18f;
            float envelope = (float) (Math.min(1f, t * 14f) * Math.exp(-Math.max(0f, t - 0.9f) * 2.4));
            out[i] = (distorted * 0.6f + noise) * envelope;
        }
        return out;
    }

    private float[] scream() {
        int n = sampleCount(Sound.SCREAM.duration);
        float[] out = new float[n];
        Random random = new Random(1919);
        float formant1 = 0f;
        float formant2 = 0f;
        double phase = 0;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float progress = t / Sound.SCREAM.duration;
            double frequency = 480 + 520 * Math.sin(Math.PI * Math.min(1f, progress * 1.25))
                    + 60 * Math.sin(t * TAU * 6.3);
            phase += TAU * frequency / SAMPLE_RATE;
            float source = (float) (Math.sin(phase) * 0.6 + Math.sin(phase * 3.01) * 0.25
                    + Math.sin(phase * 5.02) * 0.12);
            float noise = random.nextFloat() * 2f - 1f;
            formant1 += 0.06f * (source + noise * 0.8f - formant1);
            formant2 += 0.20f * (source + noise * 0.3f - formant2);
            float voice = formant1 * 1.6f + formant2 * 0.7f;
            float envelope = (float) (Math.min(1f, t * 18f)
                    * Math.exp(-Math.max(0f, t - Sound.SCREAM.duration * 0.55f) * 3.2f));
            out[i] = (float) Math.tanh(voice * 2.2) * envelope * 0.85f;
        }
        return out;
    }

    private float[] growl() {
        int n = sampleCount(Sound.MONSTER_GROWL.duration);
        float[] out = new float[n];
        Random random = new Random(2244);
        float low = 0f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float white = random.nextFloat() * 2f - 1f;
            low += 0.006f * (white - low);
            float amplitude = 0.6f + 0.4f * (float) Math.sin(t * TAU * 0.3333f);
            float tone = (float) (Math.sin(t * TAU * 49f + 0.6)
                    + 0.5 * Math.sin(t * TAU * 73.5f)
                    + 0.25 * Math.sin(t * TAU * 98.25f + 1.7));
            out[i] = (float) Math.tanh((tone * 0.4f + low * 11f) * 1.8f) * amplitude * 0.5f;
        }
        return out;
    }

    private float[] whisper() {
        int n = sampleCount(Sound.WHISPER.duration);
        float[] out = new float[n];
        Random random = new Random(31415);
        float band = 0f;
        float low = 0f;
        for (int i = 0; i < n; i++) {
            float t = i / (float) SAMPLE_RATE;
            float white = random.nextFloat() * 2f - 1f;
            low += 0.004f * (white - low);
            band += 0.09f * (white - band);
            float syllables = (float) Math.pow(Math.max(0f, Math.sin(t * TAU * 1.75f)), 3f);
            out[i] = (band - low) * syllables * 0.55f;
        }
        return out;
    }

    // =======================================================================
    //  encoding helpers
    // =======================================================================

    private static int sampleCount(float seconds) {
        return Math.max(1, Math.round(seconds * SAMPLE_RATE));
    }

    private static void normalise(float[] samples, float peak) {
        float maximum = 0f;
        for (float value : samples) {
            maximum = Math.max(maximum, Math.abs(value));
        }
        if (maximum < 1e-5f) {
            return;
        }
        float gain = peak / maximum;
        for (int i = 0; i < samples.length; i++) {
            samples[i] *= gain;
        }
    }

    private static byte[] toPcm16(float[] samples) {
        byte[] bytes = new byte[samples.length * 2];
        for (int i = 0; i < samples.length; i++) {
            int value = Math.round(FastMath.clamp(samples[i], -1f, 1f) * 32767f);
            bytes[i * 2] = (byte) (value & 0xFF);
            bytes[i * 2 + 1] = (byte) ((value >> 8) & 0xFF);
        }
        return bytes;
    }

    /** Wraps raw PCM into a RIFF/WAVE file using javax.sound.sampled. */
    private static byte[] encodeWav(byte[] pcm) {
        AudioFormat format = new AudioFormat(AudioFormat.Encoding.PCM_SIGNED, SAMPLE_RATE, 16, 1, 2, SAMPLE_RATE, false);
        try (ByteArrayOutputStream out = new ByteArrayOutputStream();
             AudioInputStream stream = new AudioInputStream(new ByteArrayInputStream(pcm), format, pcm.length / 2)) {
            AudioSystem.write(stream, AudioFileFormat.Type.WAVE, out);
            return out.toByteArray();
        } catch (IOException | RuntimeException ex) {
            System.err.println("[audio] WAV encoding failed: " + ex.getMessage());
            return pcm;
        }
    }

    /** Reads a WAV back through javax.sound.sampled, returning raw little-endian PCM. */
    private static byte[] decodeWav(byte[] wav) {
        try (AudioInputStream stream = AudioSystem.getAudioInputStream(new ByteArrayInputStream(wav))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) > 0) {
                out.write(chunk, 0, read);
            }
            return out.toByteArray();
        } catch (IOException | UnsupportedAudioFileException | RuntimeException ex) {
            System.err.println("[audio] WAV decoding failed: " + ex.getMessage());
            return null;
        }
    }

    /** Utility used by the HUD/echo effects: linear interpolation helper. */
    public static float smooth(float current, float target, float rate, float tpf) {
        return current + (target - current) * FastMath.clamp(rate * tpf, 0f, 1f);
    }

    public AudioData data(Sound sound) {
        return buffers.get(sound);
    }

    public Node audioRoot() {
        return audioRoot;
    }
}
