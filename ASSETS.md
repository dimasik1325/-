# Asset provenance / Происхождение ресурсов

- `public/images/sector-cover.jpg` — AI-generated original menu key art made for this project. It is promotional art, not a gameplay screenshot.
- `src/world.js` — original procedural 3D models: buildings, skyline, containers, crates, barrels, operators, AK-style rifle, M4-style rifle, suppressed pistol. No Valve assets are included.
- Wall, ground, and signage textures are generated locally using Canvas in `src/world.js`.
- Weapon illustrations in the armory are original inline SVG drawings.
- Sound effects are synthesized locally using Web Audio in `src/audio.js`.
- No Sketchfab models were downloaded or redistributed: that host is unavailable from the development environment. The user-provided search URL is not an individual model license. Original geometry avoids unverified licensing.
- Three.js is MIT licensed; Electron is MIT licensed. Their upstream license notices are retained by npm / Electron packaging.

Sector Strike is an independent original prototype inspired by the tactical FPS genre. It is not Counter-Strike 2, is not affiliated with Valve, and does not reproduce the complete game.
