# Asset provenance / Происхождение ресурсов

- `public/images/sector-cover.jpg` — AI-generated original menu key art made for this project. It is promotional art, not a gameplay screenshot.
- `src/world.js` — original procedural map geometry: buildings, skyline, containers, crates and barrels. No Valve assets are included.
- `public/models/*.glb` — CC BY 4.0 Sketchfab models: AK-47 with rifle arms by Cristian David Duque Camacho, M4A1 by bobeer, Makarov PM by Martin Trafas, SWAT operator by SpatialNeglect. Retrieved as published GLB derivatives from a pinned GitHub mirror, not from an authenticated Sketchfab download. Full attribution, animation contributors, processing notes and sources: [public/models/ATTRIBUTION.md](public/models/ATTRIBUTION.md). File integrity: [manifest.json](public/models/manifest.json).
- `src/models.js` — GLTFLoader/Meshopt integration, normalization, cloned skeletal animation, separate head/body hitboxes and original pistol hands.
- Wall, ground, and signage textures are generated locally using Canvas in `src/world.js`.
- Weapon illustrations in the armory are original inline SVG drawings.
- Sound effects are synthesized locally using Web Audio in `src/audio.js`.
- Sketchfab model pages were inspected for identity and CC BY 4.0 licensing in the 1.1 update. Direct file downloads require Sketchfab authentication; published attributed GLB mirrors are used instead. All files are bundled locally for offline play. Third-party models retain their CC BY license; the root MIT license covers project code, not these assets.
- Three.js is MIT licensed; Electron is MIT licensed. Their upstream license notices are retained by npm / Electron packaging.

Sector Strike is an independent original prototype inspired by the tactical FPS genre. It is not Counter-Strike 2, is not affiliated with Valve, and does not reproduce the complete game.
