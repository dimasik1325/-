// Parses every game asset with the same three.js + GLTFLoader that the game uses,
// in Node (no GPU): catches corrupt GLBs, missing extensions, broken animations.
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const root = path.resolve('app');
const fails = [];

// --- minimal browser surface for TextureLoader/ImageLoader -----------------
class FakeImage {
  constructor() { this.width = 0; this.height = 0; this._src = ''; }
  set src(v) {
    this._src = v;
    if (v.startsWith('data:image/webp')) { this.width = 1; this.height = 1; }
    else if (v.startsWith('data:image/png')) { this.width = 1; this.height = 1; }
    else { this.width = 1024; this.height = 1024; }
    setTimeout(() => { this.onload && this.onload(); }, 0);
  }
  get src() { return this._src; }
}
global.self = global;
global.window = global;
window.devicePixelRatio = 1;
global.Image = FakeImage;
global.createImageBitmap = async (blob) => { const i = new FakeImage(); i.width = 1024; i.height = 1024; return i; };
global.Blob = (await import('node:buffer')).Blob;
global.Headers = class { constructor() {} };
global.ProgressEvent = class { constructor(t, o) { Object.assign(this, o || {}); } };
global.Request = class { constructor(u) { this.url = String(u); } };
const ctx2d = () => new Proxy({ createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 1 }),
  getImageData: () => ({ data: new Uint8ClampedArray(4) }) },
  { get(t, k) { return k in t ? t[k] : () => {}; }, set() { return true; } });
global.document = { createElement: (t) => ({ getContext: () => t === '2d' ? ctx2d() : {},
  style: {}, setAttribute() {}, appendChild() {}, width: 0, height: 0 }),
  createElementNS: (ns, t) => ({ getContext: () => ctx2d(), style: {}, width: 0, height: 0 }),
  body: { appendChild() {} }, getElementById: () => null };

global.fetch = async (u) => {
  const rel = (typeof u === 'object' && u.url ? u.url : String(u)).replace(/^https?:\/\/[^/]+\//, '');
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return new Response('nf', { status: 404 });
  const r = new Response(fs.readFileSync(file), { status: 200 });
  Object.defineProperty(r, 'url', { value: 'http://127.0.0.1:8099/' + rel });
  return r;
};

const THREE = await import(pathToFileURL(path.join(root, 'vendor/three/three.module.js')).href);
const { GLTFLoader } = await import(pathToFileURL(path.join(root, 'vendor/three/addons/loaders/GLTFLoader.js')).href);

const files = fs.readdirSync(path.join(root, 'assets/models')).filter(f => f.endsWith('.glb')).sort();
const loader = new GLTFLoader();
for (const f of files) {
  await new Promise((resolve) => {
    const t0 = Date.now();
    loader.load('assets/models/' + f,
      (gltf) => {
        let meshes = 0, bones = 0, skinned = 0, tex = 0, verts = 0;
        gltf.scene.traverse((o) => {
          if (o.isMesh) { meshes++; verts += o.geometry.attributes.position.count; }
          if (o.isBone) bones++;
          if (o.isSkinnedMesh) skinned++;
        });
        const mats = new Set(); gltf.scene.traverse(o => { if (o.material) mats.add(o.material.uuid); });
        for (const m of [...mats].map(u => gltf.scene.getObjectByProperty('uuid', u))) {}
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        console.log(`${f.padEnd(20)} OK  meshes=${meshes} skinned=${skinned} bones=${bones} verts=${verts} ` +
          `anims=${gltf.animations.length} h=${size.y.toFixed(2)} (${Date.now() - t0} ms)`);
        if (gltf.animations.length === 0) console.log('   !! no animations');
        if (!meshes) { fails.push(f + ': no meshes'); }
        resolve();
      },
      undefined,
      (err) => { console.log(`${f.padEnd(20)} FAIL ${err && (err.message || err)}`); fails.push(f + ': ' + (err && err.message)); resolve(); });
  });
}
console.log(fails.length ? '\nFAILURES:\n' + fails.join('\n') : '\nALL ASSETS PARSE OK');
process.exit(fails.length ? 1 : 0);
