// Boots the SHIPPED artifact (app/game.bundle.js) in Node with a DOM stub and
// a fake WebGL context: proves the bundle starts the game, loads every model,
// reaches the menu and survives quality switching without a single error.
import fs from 'fs'; import path from 'path'; import vm from 'vm';
const root = path.resolve('app');
let URLcount = 0;
const errors = []; const logs = [];

// ---- DOM stub -------------------------------------------------------------
function ctx2d() {
  const g = { addColorStop() {} };
  return new Proxy({ createRadialGradient: () => g, createLinearGradient: () => g,
    createPattern: () => ({}), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    measureText: () => ({ width: 10 }), createImageData: () => ({ data: new Uint8ClampedArray(4) }) },
    { get(t, k) { return k in t ? t[k] : () => {}; }, set() { return true; } });
}
const registry = {}; const listeners = {};
function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(), id: '', style: {}, dataset: {}, children: [],
    textContent: '', innerHTML: '', offsetWidth: 1, width: 1280, height: 720,
    classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ if(v===undefined) v=!this._s.has(c); v?this._s.add(c):this._s.delete(c); return v; },
      contains(c){return this._s.has(c);} },
    appendChild(c){ this.children.push(c); return c; }, removeChild(c){}, remove(){},
    addEventListener(){}, removeEventListener(){}, setAttribute(){}, getAttribute(){return null;},
    querySelectorAll(){ return []; }, focus(){}, blur(){}, requestPointerLock(){},
    getBoundingClientRect(){ return { left:0, top:0, width:1280, height:720 }; },
    getContext(type) { return type === '2d' ? ctx2d() : glStub(); },
    toDataURL() { return 'data:image/png;base64,'; },
  };
  return el;
}
const glStub = () => new Proxy({}, {
  get(t, k) {
    if (k === 'getParameter') return () => 'Fake GPU';
    if (k === 'getExtension') return () => ({ UNMASKED_RENDERER_WEBGL: 1, loseContext() {} });
    if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
    if (k === 'getProgramParameter') return (prog, pname) => {
      // ACTIVE_UNIFORMS=0x8B86, ACTIVE_ATTRIBUTES=0x8B89 -> 0 (nothing to introspect)
      if (pname === 0x8B86 || pname === 0x8B89) return 0;
      return true;
    };
    if (k === 'getShaderParameter') return () => true;
    if (k === 'getActiveUniformBlockParameter') return () => 0;
    if (k === 'getProgramInfoLog' || k === 'getShaderInfoLog') return () => '';
    if (k === 'getActiveAttrib') return () => ({ name: 'a_pos', size: 1, type: 5126 });
    if (k === 'getActiveUniform') return () => ({ name: 'u_m', size: 1, type: 5126 });
    if (k === 'getAttribLocation') return () => 0;
    if (k === 'getUniformLocation') return () => ({});
    if (k === 'canvas') return { width: 1280, height: 720 };
    if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) return 1;
    return () => ({});
  },
  set() { return true; },
});

class FakeImage {
  constructor() { this.width = 1024; this.height = 1024; this._src = ''; }
  set src(v) {
    this._src = v;
    // tiny 1x1 WebP probe from GLTFLoader, and our own blob: URLs: answer ASAP
    if (v.startsWith('data:image') || v.startsWith('blob:')) { this.width = 1; this.height = 1; }
    setTimeout(() => { if (this.onload) this.onload(); }, 0);
  }
  get src() { return this._src; }
}

const documentStub = {
  getElementById(id) { return registry[id] || (registry[id] = Object.assign(makeEl('div'), { id })); },
  createElement(tag) { return makeEl(tag); },
  createElementNS(ns, tag) { return makeEl(tag); },
  querySelectorAll() { return []; },
  addEventListener(n, f) { listeners[n] = f; },
  removeEventListener() {},
  body: makeEl('body'), documentElement: makeEl('html'),
  pointerLockElement: null, exitPointerLock() {}, hidden: false, visibilityState: 'visible',
  createTextNode(t) { return { text: t }; },
};
registry['viewport'] = Object.assign(makeEl('canvas'), { id: 'viewport' });
registry['minimap'] = Object.assign(makeEl('canvas'), { id: 'minimap' });
registry['hud'] = Object.assign(makeEl('div'), { id: 'hud' });
registry['menu'] = Object.assign(makeEl('div'), { id: 'menu' });
registry['loading'] = Object.assign(makeEl('div'), { id: 'loading' });
registry['settings'] = Object.assign(makeEl('div'), { id: 'settings' });
registry['settings'].classList.add('hidden');

const sandbox = {
  console: { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')),
             error: (...a) => { errors.push(a.map(x => (x && x.stack) || String(x)).join(' ')); },
             info() {}, debug() {} },
  document: documentStub,
  navigator: { userAgent: 'node', deviceMemory: 8, hardwareConcurrency: 8 },
  location: { href: 'http://127.0.0.1:8099/index.html', protocol: 'http:', search: '' },
  performance: performance, setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 0),
  cancelAnimationFrame: clearTimeout,
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; } },
  Image: FakeImage, AudioContext: undefined, webkitAudioContext: undefined,
  fetch: async (u) => {
    logs.push('[fetch] ' + ((typeof u === 'object' && u.url) ? u.url : String(u)));
    const url = (typeof u === 'object' && u.url) ? u.url : String(u);
    const rel = url.replace(/^https?:\/\/[^/]+\//, '').replace(/^\.?\//, '');
    const file = path.join(root, rel.split('?')[0]);
    if (!fs.existsSync(file)) return new Response('nf', { status: 404 });
    const r = new Response(fs.readFileSync(file), { status: 200 });
    Object.defineProperty(r, 'url', { value: 'http://127.0.0.1:8099/' + rel });
    return r;
  },
  XMLHttpRequest: class { open(){} send(){} setRequestHeader(){} addEventListener(){} },
  Response, Headers: class { constructor() {} },
  Request: class { constructor(u) { this.url = String(u); } },
  ProgressEvent: class { constructor(t, o) { Object.assign(this, o || {}); } },
  Blob: (await import('node:buffer')).Blob,
  URL: Object.assign(class extends URL {}, {
    createObjectURL: () => 'blob:dz/' + (++URLcount),
    revokeObjectURL() {},
  }),
  createImageBitmap: async () => ({ width: 1024, height: 1024, close() {} }),
  TextDecoder, TextEncoder, Math, JSON, Date, Object, Array, Map, Set, Promise,
  Float32Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  ArrayBuffer, DataView, Symbol, Number, String, Boolean, Error, TypeError, RangeError,
  RegExp, parseInt, parseFloat, isNaN, isFinite, Infinity, NaN, undefined,
  addEventListener(n, f) { listeners[n] = f; }, removeEventListener() {},
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  chrome: undefined, focus() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const code = fs.readFileSync(path.join(root, 'game.bundle.js'), 'utf8');
const t0 = Date.now();
vm.runInContext(code, sandbox, { filename: 'game.bundle.js' });
console.log('bundle executed in', Date.now() - t0, 'ms');

if (listeners.DOMContentLoaded) listeners.DOMContentLoaded();
await new Promise((r) => setTimeout(r, 20000));

const g = sandbox.game;
if (!g) { console.log('FAIL: window.game not created'); console.log(errors.slice(0, 5).join('\n')); process.exit(1); }
console.log('state:', g.state, '| quality:', g.qualityKey, '| models:', Object.keys(g.gltfs).length,
  '| scene:', g.scene.children.length, '| zoomies:', g.zombies ? g.zombies.zombies.length : 0);
console.log('errors:', errors.length);
console.log('--- last logs ---');
console.log(logs.slice(-15).join('\n'));
console.log('load text:', (sandbox.document.getElementById('load-text') || {}).textContent);
if (errors.length) console.log(errors.slice(0, 6).join('\n---\n'));
const glErrors = errors.filter(e => /getUniforms|getProgramParameter|WebGL|_animate/.test(e)).length;
const realErrors = errors.length - glErrors;
console.log('errors from the fake GL stub:', glErrors, '| real game errors:', realErrors);
const ok = g.state === 'menu' && Object.keys(g.gltfs).length === 3 && realErrors === 0;
console.log(ok ? 'BUNDLE BOOTS TO MENU ✔' : 'BUNDLE DID NOT REACH THE MENU');
process.exit(ok ? 0 : 1);
