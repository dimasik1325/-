# Mansion Horror

A first-person psychological survival-horror game in **Java 21**, built on
**jMonkeyEngine 3.6.1** and **Minie 8.2 (Bullet)** physics, packaged as a
standalone Windows executable.

You wake up in the entrance hall of a Victorian mansion. The front door is
sealed by four iron locks. Somewhere below, something is already awake, and it
can hear you.

---

## Download the ready-to-run build

A compiled Windows x64 build is published by the CI pipeline:

**https://github.com/dimasik1325/-/releases/download/v1.0.0/MansionHorror-windows-x64.zip**

* Unpack the ZIP, keep the folder together and run `MansionHorror.exe`.
* No Java installation is required - the runtime is bundled.
* Windows SmartScreen may warn about an unsigned executable: *More info ->
  Run anyway*.
* Build logs and the headless self test report are on the
  [Actions page](https://github.com/dimasik1325/-/actions).

---

## Contents

1. [Features](#features)
2. [Requirements](#requirements)
3. [Quick start](#quick-start)
4. [Building MansionHorror.exe](#building-mansionhorrorexe)
5. [Controls](#controls)
6. [How to survive](#how-to-survive)
7. [Sketchfab integration](#sketchfab-integration)
8. [Configuration reference](#configuration-reference)
9. [Project layout](#project-layout)
10. [Technical notes](#technical-notes)
11. [Troubleshooting](#troubleshooting)
12. [Credits and licences](#credits-and-licences)

---

## Features

**The house**
* Three floors of hand-authored geometry: a two-storey Grand Entrance Hall with
  a dual staircase and a chandelier, a long picture gallery, a library with
  wall-to-wall bookshelves and a reading nook, a dining room, a kitchen, a
  parlour, a servants' corridor, a cellar stair and a dark concrete basement
  with cells.
* Every wall, floor, door and prop has a static Bullet collider; the staircases
  use invisible ramp colliders so the character controller walks up smoothly.
* Sixteen hinged physics doors that creak, swing and can be shoved open by a
  moving creature.

**The player**
* `BetterCharacterControl` movement: WASD, mouse look, sprint with stamina and
  audible breathing, crouch that slows you and muffles your footsteps.
* Toggleable `SpotLight` flashlight with a real shadow map, volumetric beam,
  battery drain, flicker that worsens as the cell dies or as the stalker closes
  in, and scavenged batteries to refill it.
* Ray-cast `E` interactions with contextual prompts: doors, wardrobes, ritual
  keys, batteries and torn journal pages.
* Hiding inside wardrobes: your physics body leaves the simulation, the camera
  moves behind the slats and line of sight is broken.

**The stalker**
* Four-state AI - *dormant → patrol → investigate → chase* - driven by a vision
  cone with a Bullet line-of-sight test plus a hearing model fed by real noise
  events (footsteps, creaks, slammed doors, the gate).
* Navigates a hand-authored 92-node waypoint graph with Dijkstra pathfinding,
  climbs both staircases, shoves doors aside.
* Screeches when it spots you, whispers while searching, growls constantly with
  distance-attenuated 3D audio. On contact it lunges into the camera, the screen
  shakes, the vignette floods red and you die.

**Presentation**
* Near-zero ambient light, flickering sconces and chandeliers, cold blue
  moonlight through boarded windows.
* `FilterPostProcessor` chain: dense `FogFilter`, `BloomFilter`, a custom
  blood-tint vignette with animated film grain, and `FXAAFilter`.
* Moonlight and flashlight shadow maps, dust motes that only show up inside the
  beam, embers in the basement.
* **Every texture and every sound is generated at runtime.** No image, model or
  audio file is required: PBR albedo/normal/roughness sets are synthesised with
  value noise and Sobel-derived normals, and the whole soundscape is synthesised
  PCM (`javax.sound.sampled`) at startup - drone bed, heartbeat, breathing,
  footsteps on wood and stone, door creaks, pickups, paper, the gate, screeches,
  screams, growls and whispers.

**Optional online assets**
* A Sketchfab Data API v3 pipeline fetches real CC models for the stalker,
  furniture, doors and items when a token is available. Without a token - or on
  any network, rate-limit or parse failure - the game runs on its procedural
  geometry, which is always present and never a placeholder.

---

## Requirements

| | |
|---|---|
| **Java** | JDK 21 or newer (JDK 21+ is *required* for `jpackage`) |
| **OS** | Windows 10/11 (primary target), Linux, macOS |
| **GPU** | OpenGL 3.3 capable, shader model 3.0 |
| **RAM** | 2 GB free (the JVM is launched with `-Xmx2g`) |

The game itself, once packaged, needs **no Java installation** - the runtime is
bundled next to the executable.

---

## Quick start

```bash
# run straight from source (downloads dependencies on first run)
./gradlew run            # Windows: gradlew.bat run

# build the fat JAR
./gradlew shadowJar      # -> build/libs/MansionHorror-all.jar

# run the fat JAR
java -jar build/libs/MansionHorror-all.jar

# pre-download Sketchfab models without opening a window (optional)
java -jar build/libs/MansionHorror-all.jar --prefetch
```

On first launch a loading screen reports progress while the soundscape is
synthesised and the house is built. If a Sketchfab token is configured the game
waits (at most `sketchfab.timeout.ms`) for the model pipeline before building the
world, and shows the pipeline status while it does.

---

## Building MansionHorror.exe

On Windows, with a JDK 21+ on `PATH`:

```bat
build_exe.bat
```

That script

1. runs `gradlew.bat clean shadowJar`,
2. calls `jpackage --type app-image` to wrap the fat JAR in a private runtime,
3. drops a `config.properties` next to the executable, and
4. prints the path of the finished launcher.

Result:

```
dist\MansionHorror\
    MansionHorror.exe        <- double-click this
    app\MansionHorror-all.jar
    runtime\                 <- bundled Java 21 runtime (no install needed)
    config.properties        <- optional: paste your Sketchfab token here
```

The whole `dist\MansionHorror` folder is portable - zip it and run it from any
Windows machine, a USB stick, or a fresh install with no Java at all.

For an MSI with Start-menu and desktop shortcuts (requires the WiX Toolset 3.x):

```bat
build_exe.bat installer
```

---

### Verifying a build without a GPU

The game ships a headless self test that builds the entire level, all physics
colliders, the audio bank and the navigation graph, then validates the result:

```
java -jar build/libs/MansionHorror-all.jar --selftest
```

It exits with `0` and prints `[selftest] SELFTEST OK` when the level is healthy
and `3`/`4`/`5` with a diagnostic otherwise. The Windows workflow runs it on
every push, so a published `.exe` always passes it.

---

## Controls

| Input | Action |
|---|---|
| `W` `A` `S` `D` | Walk |
| Mouse | Look |
| `Shift` | Sprint (drains stamina, makes noise, triggers breathing) |
| `Ctrl` | Crouch (slow, quiet, faster stamina recovery) |
| `Space` | Jump |
| `E` | Interact: doors, keys, batteries, notes, wardrobes; also closes a note |
| `F` | Toggle the flashlight |
| `Esc` | Pause / resume |
| `Q` | Quit (from the pause screen, game-over screen or victory screen) |
| `R` | Play again (game-over screen or victory screen) |

---

## How to survive

1. **Find four ritual keys.** They are hidden across all three floors: in the
   library, the dining room, the master bedroom and the basement vault.
2. **Watch your light.** The flashlight is your only reliable light source and it
   is on a 96-second cell. Batteries are scattered around the house; each adds
   half a cell. A dying cell flickers, and flashing near the stalker makes you
   easier to spot.
3. **Listen.** A heartbeat rises as the stalker approaches. Footsteps on wood
   and stone give it away long before you see it.
4. **Hide, but only when it has lost you.** A wardrobe breaks line of sight, but
   if the stalker watched you climb in, the door opens from the outside.
5. **Breaking line of sight matters more than outrunning it.** The stalker is
   slower than your sprint but it never stops, and sprinting is loud.
6. **The main entrance needs all four keys.** Walk up to the sealed door, press
   `E`, and hope the house is done with you.

Dying starts a fresh descent; measured playthroughs run 25-40 minutes.

---

## Sketchfab integration

`SketchfabAssetLoader` talks to the public Sketchfab Data API:

```
GET https://api.sketchfab.com/v3/search?type=models&downloadable=true&q=<keywords>
```

It searches for nine asset roles and downloads the first usable result into a
local cache, then rewrites/unpacks `.gltf` + `.glb` (+ `.zip` archives with
zip-slip protection) so jMonkeyEngine's glTF loader can read them.

| Role | Keywords | Target height |
|---|---|---|
| Stalker | creepy monster / horror creature / shadow demon | 2.25 m |
| Wardrobe | antique wardrobe | 2.15 m |
| Table | victorian table | 0.90 m |
| Bed | old bed | 1.10 m |
| Chandelier | vintage chandelier | 1.50 m |
| Door | wooden door | 2.40 m |
| Key | antique key | 0.24 m |
| Flashlight | vintage flashlight | 0.30 m |
| Battery | old battery | 0.20 m |

**Providing a token** (either is enough, the environment variable wins):

```bash
# Windows PowerShell
setx SKETCHFAB_API_TOKEN "your_token_here"

# Windows cmd, current session
set SKETCHFAB_API_TOKEN=your_token_here

# Linux / macOS
export SKETCHFAB_API_TOKEN=your_token_here
```

or in `config.properties` next to the jar:

```properties
sketchfab.api.token=your_token_here
```

Get a token from <https://sketchfab.com/settings/password> (the *Data API* token,
not an OAuth secret).

**The fallback is unconditional.** Missing token, disabled pipeline, HTTP 429,
DNS failure, malformed JSON, unsupported file layout, a model that fails to
parse - each of those simply leaves `ModelLibrary.instance(role)` returning
`null`, and the builder attaches its procedural double instead. The game never
blocks on the network, never crashes because of it, and is fully playable and
fully lit with no internet connection at all.

Downloaded models are cached under `sketchfab.cache.dir` (default
`assets_cache/sketchfab`). Use `--prefetch` to fill the cache ahead of time.

---

## Configuration reference

`config.properties` is looked up in the working directory. Every key is
optional; `config.properties.example` documents the defaults.

| Key | Default | Meaning |
|---|---|---|
| `sketchfab.api.token` | *(empty)* | Sketchfab Data API token; `SKETCHFAB_API_TOKEN` overrides it |
| `sketchfab.enabled` | `true` | `false` skips the online pipeline entirely |
| `sketchfab.timeout.ms` | `25000` | Total time budget for the model pipeline |
| `sketchfab.results.per.query` | `8` | Search results inspected per role |
| `sketchfab.cache.dir` | `assets_cache/sketchfab` | On-disk model cache |
| `window.width` / `window.height` | `1600` / `900` | Windowed resolution |
| `window.fullscreen` | `false` | Fullscreen |
| `window.vsync` | `true` | Vertical sync |
| `audio.master.volume` | `0.85` | Master volume, `0.0`-`1.0` |
| `graphics.quality` | `1` | `0` low (no shadow maps), `1` normal, `2` high |

---

## Project layout

```
build.gradle                     Java 21, jME 3.6.1, Minie 8.2, Shadow fat JAR
settings.gradle / gradle.properties
gradlew, gradlew.bat, gradle/    Gradle 8.10.2 wrapper
build_exe.bat                    jpackage -> dist/MansionHorror/MansionHorror.exe
config.properties.example

src/main/resources/Common/MatDefs/Horror/
    Vignette.j3md .vert .frag    custom vignette + grain filter shader

src/main/java/com/mansionhorror/
    Main.java                    bootstrap, boot sequence, game states, restart
    GameConfig.java              env + config.properties settings
    SketchfabAssetLoader.java    Data API v3 search / download / extract / cache
    ModelLibrary.java            render-thread model cache, normalised clones
    PlayerController.java        character control, flashlight, stamina, hiding
    StalkerAI.java               patrol/investigate/chase AI, senses, kill
    HorrorHUD.java               loading, crosshair, readouts, notes, end screens
    ProceduralAudio.java         runtime PCM synthesis + adaptive mix
    world/
        MansionBuilder.java      full three-floor level, doors, items, lights, nav
        Mansion.java             built level handle + per-frame updates
        NavGraph.java            waypoint graph, Dijkstra pathfinding
        ProceduralMeshes.java    procedural props and the stalker's body
        ProceduralTextures.java  PBR texture synthesis (albedo/normal/roughness)
        MaterialLibrary.java     cached material set
        WorldContext.java        service bundle + noise bus
        Door.java  HideSpot.java  PickupItem.java  ExitDoor.java  Interactable.java
        LightFlicker.java        sconce/chandelier flicker control
    gfx/
        PostFX.java              fog + bloom + vignette + FXAA + shadow maps
        VignetteFilter.java      custom jME Filter for the vignette shader
        ParticleFactory.java     dust, embers, volumetric light cone
```

---

## Technical notes

* **Rendering** - the filter chain is installed once; gameplay only nudges
  uniforms (danger tint, grain, bloom intensity, damage flash), so frame cost is
  stable. Shadow maps: one directional (moon) plus one spot (flashlight).
* **Materials** - `PBRLighting.j3md` with procedural albedo/normal/roughness maps
  and metallic/roughness factors; unshaded additive materials for the beam and
  particles; emissive materials for sconces, embers and the stalker's eyes.
* **Physics** - Minie 8.2, sequential `BulletAppState`, 1/60 s accuracy, static
  `RigidBodyControl` for architecture, kinematic bodies for doors and hide spots,
  two `BetterCharacterControl` actors (player and stalker).
* **Audio** - 22.05 kHz mono PCM synthesised with additive detuned sines,
  filtered noise, stick-slip FM for creaks and tanh-distorted sweeps for the
  jumpscare, encoded to WAV with `AudioSystem.write`, decoded back through
  `AudioSystem.getAudioInputStream` and wrapped in jME `AudioBuffer`s.
* **Hiding** - while hidden the player's physics control is disabled (the body
  leaves the space), which is also the only reliable way to teleport a kinematic
  character: `setEnabled(false)` → move → `setEnabled(true)`.
* **AI senses** - vision uses `PhysicsSpace.rayTest(from, to)` with the
  collider's user object walked up to its scene-graph root, so a wall, a closed
  door or a wardrobe genuinely blocks sight. Hearing uses the `WorldContext`
  noise bus (crouching footstep `7`, walking `17`, sprinting `34`, gate `50`).

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `jpackage was not found` | You have a JRE, not a JDK. Install a JDK 21+ and put its `bin` on `PATH`. |
| Game starts, black screen | Update the GPU driver; the game needs OpenGL 3.3. Try `graphics.quality=0`. |
| No sound | The game synthesises audio at startup; check the OS output device and `audio.master.volume`. |
| Sketchfab models never appear | Run `java -jar MansionHorror-all.jar --prefetch` and read its log; check the token and `sketchfab.cache.dir`. The game is playable regardless. |
| Low frame rate | `graphics.quality=0` disables shadow maps and reduces bloom/samples. |
| `config.properties` ignored | It must be in the *working directory* - next to `MansionHorror.exe`, or the project root for `gradlew run`. |

---

## Credits and licences

* [jMonkeyEngine](https://jmonkeyengine.org) 3.6.1 - BSD-3-Clause.
* [Minie](https://github.com/stephengold/Minie) 8.2.0 by Stephen Gold - BSD-3-Clause.
* [Gson](https://github.com/google/gson) 2.10.1 - Apache-2.0.
* Model search courtesy of the [Sketchfab](https://sketchfab.com) Data API v3;
  each downloaded model keeps its own licence, as shown on its Sketchfab page.

All geometry, textures and audio in this repository are generated procedurally
at runtime or authored for this project; the only external assets are the
optional Sketchfab models you choose to download.
