# Sector Strike 1.1 — Sketchfab model credits

The model files in this directory are **not covered by the project's MIT license**.
They are adaptations of the following works, licensed under **Creative Commons
Attribution 4.0 International (CC BY 4.0)**:
https://creativecommons.org/licenses/by/4.0/

## Original models

| Local file | Original work | Creator | Original Sketchfab page |
|---|---|---|---|
| ak47.glb | FPS Character Animation Pack Ak-47 | Cristian David Duque Camacho / DuqueCD7 | https://sketchfab.com/3d-models/fps-character-animation-pack-ak-47-b95778a564094fc3a49d1d6a3b6a30ab |
| m4a1.glb | Assault rifle M4A1 | bobeer | https://sketchfab.com/3d-models/assault-rifle-m4a1-1b858701dd7142d9b82bbe3fd121a97b |
| makarov.glb | Makarov PM | Martin Trafas | https://sketchfab.com/3d-models/makarov-pm-dbf03ce95c834cb7b07edba799dcd46a |
| swat.glb | S.W.A.T. Operator | SpatialNeglect / Mateusz Woliński | https://sketchfab.com/3d-models/swat-operator-9e82fabf26194896b5ad4a364d864eab |

The SWAT creator additionally credits ErhanMatur, Bzovius, SrGeneroso, shedmon,
Albin and Mayess for clothing/tactical pieces, and bobeer for the original M4.
We retain those acknowledgements. The packaged SWAT derivative has its original
weapon removed; Sector Strike attaches the AK model separately.

## Downloaded files and upstream processing

Sketchfab pages were inspected to confirm creators, model identities and the
CC BY 4.0 license. Direct authenticated Sketchfab downloads were not used.
The GLB derivatives were retrieved from a public redistributor, not scraped
from the Sketchfab viewer:

https://github.com/nikolajevs/DPILS/tree/f877b744f4072520a4832fb845cf11f061a5d5a1/models

Pinned source commit: f877b744f4072520a4832fb845cf11f061a5d5a1

Upstream attribution and processing notes:
https://github.com/nikolajevs/DPILS/blob/f877b744f4072520a4832fb845cf11f061a5d5a1/models/README.md

File mapping: fp_ak47.glb → ak47.glb; fp_m4.glb → m4a1.glb;
fp_pistol.glb → makarov.glb; Soldier.glb → swat.glb.
The local GLBs are byte-for-byte copies of these pinned mirror files. SHA-256
checksums are recorded in manifest.json. No upstream application code was copied.

The upstream publisher resized/re-encoded textures to WebP, packed geometry
with meshopt, normalized weapon axes/units, stripped display objects, added
AK47_static, simplified the SWAT mesh and retargeted character animations.
Upstream weapon files contain embedded creator, license and source metadata.

Sector Strike changes at runtime: clones and rescales the models, rotates +Z
weapon axes toward -Z, repositions viewmodels, uses the AK static mesh and authored
rifle arms, applies a frozen idle pose to those arms, drives the SWAT Carry/Walk
clips, locks upper-body pose while moving, attaches a separate rifle, and uses
independent body/head hitboxes. Pistol viewmodel hands remain original procedural
geometry. Original map geometry and menu key art are unchanged.

## Animation attribution retained with swat.glb

The mirrored SWAT GLB also contains retargeted clips based on these Sketchfab
uploads. Upstream credits all of the following under CC BY 4.0. Sector Strike
uses Carry and Walk; attribution is retained for the other shipped clips too.

- fauze — Rifle Idle (Idle / Carry): https://sketchfab.com/3d-models/rifle-idle-d9ed346ee92c4606baca727b0ad6ed7b
- fauze — ST Pistol Walk: https://sketchfab.com/3d-models/st-pistol-walk-94486ec326714092aec96746e3315c3c
- fauze — Jumping: https://sketchfab.com/3d-models/jumping-9d8127cec9f04c3db3287cab301b4529
- fauze — Falling Back Death(1): https://sketchfab.com/3d-models/falling-back-death1-61732876c5ad4d548c433252be7f2d25
- fauze — Walk Left: https://sketchfab.com/models/78cb1d884e43412e9f3ed7a73ae5424f
- fauze — Walk Right: https://sketchfab.com/models/9a272afe0d3f442e886d2c1a2b1ba1d5
- fauze — ST Idle Crouching Aiming: https://sketchfab.com/models/f2cf924280234133abb31688626a597f
- vadimfedenko — Synth Running Forward 2.0: https://sketchfab.com/models/6826f3a868fc4071aac3de237bb3f577
- vadimfedenko — Synth Strafe Left 2.0: https://sketchfab.com/models/10c339229d6d4f3f9344aa6d6c46711a
- vadimfedenko — Synth Running Backward 2.0: https://sketchfab.com/models/794a943660ee4b0f92c4db8d8874c43a
- Appsbypaulhamilton — Walking Backwards: https://sketchfab.com/models/244e1a6443bd43019243e13713ebbf58
- merks11 — Crouched Walking character: https://sketchfab.com/models/a06d785a52184d7e86f77debcbc18e51
- roffa — Crouched Sneaking Left: https://sketchfab.com/models/f2f87e2623c547b489d761cff0948d81

CC BY 4.0 permits sharing and adapting, including commercial use, provided
appropriate credit, a license link and indication of changes are supplied.
No creator endorsement of Sector Strike is implied.
