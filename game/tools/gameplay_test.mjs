// Drives the shipped bundle through a real gameplay loop: menu -> play -> fire,
// switch weapons, change every quality preset, take damage, die, restart.
import fs from 'fs'; import path from 'path'; import vm from 'vm';
const root = path.resolve('app');
const errors = []; const logs = [];
let URLcount = 0;

function ctx2d() {
  const g = { addColorStop() {} };
  return new Proxy({ createRadialGradient: () => g, createLinearGradient: () => g,
    createPattern: () => ({}), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    measureText: () => ({ width: 10 }) },
    { get(t, k) { return k in t ? t[k] : () => {}; }, set() { return true; } });
}
const registry = {}; const listeners = {};
function makeEl(tag) {
  return { tagName: (tag || 'div').toUpperCase(), id: '', style: {}, dataset: {}, children: [],
    textContent: '', innerHTML: '', offsetWidth: 1, width: 1280, height: 720,
    classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ if(v===undefined) v=!this._s.has(c); v?this._s.add(c):this._s.delete(c); return v; },
      contains(c){return this._s.has(c);} },
    appendChild(c){ this.children.push(c); return c; }, remove(){},
    addEventListener(){}, setAttribute(){}, removeAttribute(){}, querySelectorAll(){ return []; },
    focus(){}, requestPointerLock(){}, getBoundingClientRect(){ return { left:0,top:0,width:1280,height:720 }; },
    getContext(t){ return t === '2d' ? ctx2d() : glStub(); }, toDataURL(){ return 'data:,'; } };
}
const glStub = () => new Proxy({}, {
  get(t, k) {
    if (k === 'getParameter') return () => 'Fake GPU';
    if (k === 'getExtension') return () => ({ UNMASKED_RENDERER_WEBGL: 1, loseContext() {} });
    if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
    if (k === 'getProgramParameter') return (p, n) => (n === 0x8B86 || n === 0x8B89) ? 0 : true;
    if (k === 'getShaderParameter') return () => true;
    if (k === 'getProgramInfoLog' || k === 'getShaderInfoLog') return () => '';
    if (k === 'getActiveAttrib') return () => ({ name: 'a', size: 1, type: 5126 });
    if (k === 'getActiveUniform') return () => ({ name: 'u', size: 1, type: 5126 });
    if (k === 'getUniformLocation') return () => ({});
    if (k === 'getAttribLocation') return () => 0;
    if (k === 'readPixels') return (x, y, w, h, f, tt, out) => { out[0] = 40; out[1] = 45; out[2] = 40; out[3] = 255; };
    if (k === 'canvas') return { width: 1280, height: 720 };
    if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) return 1;
    return () => ({});
  }, set() { return true; },
});
class FakeImage {
  constructor() { this.width = 1024; this.height = 1024; this._src = ''; }
  set src(v) { this._src = v; if (v.startsWith('data:image') || v.startsWith('blob:')) { this.width = 1; this.height = 1; }
    setTimeout(() => { if (this.onload) this.onload(); }, 0); }
  get src() { return this._src; }
}
const documentStub = {
  getElementById(id) { return registry[id] || (registry[id] = Object.assign(makeEl('div'), { id })); },
  createElement(tag) { return makeEl(tag); }, createElementNS(n, t) { return makeEl(t); },
  querySelectorAll(sel) { return []; }, addEventListener(n, f) { listeners[n] = f; },
  body: makeEl('body'), documentElement: makeEl('html'),
  pointerLockElement: null, exitPointerLock() {}, hidden: false, visibilityState: 'visible',
};
registry['viewport'] = Object.assign(makeEl('canvas'), { id: 'viewport' });
registry['minimap'] = Object.assign(makeEl('canvas'), { id: 'minimap' });

const sandbox = {
  console: { log: () => {}, warn: () => {}, info() {}, debug() {},
             error: (...a) => errors.push(a.map(x => (x && x.stack) || String(x)).join(' ')) },
  document: documentStub,
  navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', deviceMemory: 8, hardwareConcurrency: 8 },
  location: { href: 'http://127.0.0.1:8099/index.html', protocol: 'http:' },
  performance, setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 0), cancelAnimationFrame: clearTimeout,
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; } },
  Image: FakeImage,
  fetch: async (u) => {
    const url = (typeof u === 'object' && u.url) ? u.url : String(u);
    const rel = url.replace(/^https?:\/\/[^/]+\//, '').replace(/^\.?\//, '');
    const file = path.join(root, rel.split('?')[0]);
    if (!fs.existsSync(file)) return new Response('nf', { status: 404 });
    const r = new Response(fs.readFileSync(file), { status: 200 });
    Object.defineProperty(r, 'url', { value: 'http://127.0.0.1:8099/' + rel });
    return r;
  },
  XMLHttpRequest: class { open(){} send(){} setRequestHeader(){} addEventListener(){} },
  Response, Headers: class { constructor() {} }, Request: class { constructor(u) { this.url = String(u); } },
  ProgressEvent: class { constructor(t, o) { Object.assign(this, o || {}); } },
  Blob: (await import('node:buffer')).Blob,
  URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:dz/' + (++URLcount), revokeObjectURL() {} }),
  createImageBitmap: async () => ({ width: 1024, height: 1024, close() {} }),
  TextDecoder, TextEncoder, Math, JSON, Date, Object, Array, Map, Set, Promise,
  Float32Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  ArrayBuffer, DataView, Symbol, Number, String, Boolean, Error, TypeError,
  RegExp, parseInt, parseFloat, isNaN, isFinite,
  addEventListener(n, f) { listeners[n] = f; },
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  focus() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
};
sandbox.window = sandbox; sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'game.bundle.js'), 'utf8'), sandbox, { filename: 'game.bundle.js' });
if (listeners.DOMContentLoaded) listeners.DOMContentLoaded();
// poll instead of a fixed sleep: boot time depends on CPU load
for (let i = 0; i < 120; i++) {
  if (i % 10 === 0)   if (sandbox.game && sandbox.game.state === 'menu') break;
  await new Promise(r => setTimeout(r, 500));
}

const g = sandbox.game;
const results = [];
const check = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

check('menu reached', g.state === 'menu', g.state);
check('3 zombie models loaded', Object.keys(g.gltfs).length === 3);

// start the game
g.startGame();
await new Promise(r => setTimeout(r, 4000));
check('state playing', g.state === 'playing', g.state);
check('wave started', g.wave === 1 && g.waveTotal >= 8, `wave=${g.wave} total=${g.waveTotal}`);
check('zombies spawned', g.zombies.zombies.length > 0, `count=${g.zombies.zombies.length}`);

// shoot a lot: aim at the nearest zombie through the mouse flags used by the game
g.input.keys['KeyW'] = true;
for (let i = 0; i < 120; i++) {
  if (i % 20 === 0)   g.input.mouse.left = true;
  if (i % 3 === 0 && g.zombies.zombies.length) {
    const z = g.zombies.zombies.find(z => !z.dead);
    if (z) {
      const dx = z.position.x - g.player.position.x, dz = z.position.z - g.player.position.z;
      g.player.yaw = Math.atan2(-dx, -dz);
      g.player.pitch = 0;
    }
  }
  await new Promise(r => setTimeout(r, 25));
  if (i % 20 === 5)   if (false) {
    const scene = g.scene, lights = scene.children.filter(c => c.isLight).length;
      }
  if (false) {
    const z = g.zombies.zombies.find(z => !z.dead);
      }
}
g.input.mouse.left = false;
check('shots fired / ammo consumed', g.player.weapons[0].ammo < 30 || g.player.weapons[0].reloading, `ammo=${g.player.weapons[0].ammo}`);
// Deterministic hit test: freeze the simulation (paused) so nothing moves,
// place a zombie 6 m in front of the camera and fire through handleShot().
g.state = 'paused';
const V3 = g.player.position.constructor;
const target = g.zombies.spawn('walker', new V3(0, 0, -6));
g.player.camera.position.set(0, g.player.eyeHeight, 0);
g.player.camera.rotation.order = 'YXZ';
g.player.camera.rotation.set(0, 0, 0);
g.player.camera.updateMatrixWorld(true);
const hpBefore = target.hp;
for (let i = 0; i < 6; i++) {
  g.handleShot(g.camera.getWorldPosition(new V3()), g.camera.getWorldDirection(new V3()), g.player.weapons[0]);
}
check('handleShot damages a zombie in front', target.hp < hpBefore || target.dead,
  `hp ${Math.round(hpBefore)} -> ${Math.round(target.hp)} dead=${target.dead}`);
g.state = 'playing';

// weapon switching
g.player.selectWeapon(1); await new Promise(r => setTimeout(r, 300));
check('weapon switch works', g.player.currentIndex === 1);
g.player.selectWeapon(2); await new Promise(r => setTimeout(r, 300));
g.player.selectWeapon(0);

// every quality preset
for (const k of ['potato', 'low', 'medium', 'high', 'ultra', 'mega']) {
  g.applyQuality(k, true);
  await new Promise(r => setTimeout(r, 250));
  check(`preset ${k}`, g.qualityKey === k && g.renderer.shadowMap.enabled === (k !== 'potato' && k !== 'low'));
}
// settings screen open/close
g.openSettings(); check('settings opens', !registry['settings'].classList.contains('hidden'));
g.closeSettings(); check('settings closes', registry['settings'].classList.contains('hidden'));

// damage + death + restart
// keep playing first: opening/closing the settings screen pauses the game
g.state = 'playing';
g.player.applyDamage(1000);
await new Promise(r => setTimeout(r, 800));
check('death handled', g.state === 'dead', g.state);
g.startGame();
await new Promise(r => setTimeout(r, 1500));
check('restart works', g.state === 'playing' && g.wave === 1 && g.kills === 0);
g.toMenu();
await new Promise(r => setTimeout(r, 500));
check('back to menu', g.state === 'menu');

const failed = results.filter(r => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\nreal game errors: ${errors.length}`);
if (errors.length) console.log(errors.slice(0, 4).join('\n---\n'));
console.log(failed.length || errors.length ? '\nGAMEPLAY TEST FAILED' : '\nGAMEPLAY TEST PASSED');
process.exit(failed.length || errors.length ? 1 : 0);
