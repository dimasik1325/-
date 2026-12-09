// Verifies the graphics presets against the real World/Effects/Game code.
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const root = path.resolve('app');
const listeners = {};
const registry = {};
function ctx2d() {
  const g = { addColorStop() {} };
  return new Proxy({
    createRadialGradient: () => g, createLinearGradient: () => g, createPattern: () => ({}),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }), measureText: () => ({ width: 10 }),
  }, { get(t, k) { return k in t ? t[k] : () => {}; }, set() { return true; } });
}
function el(id) {
  return { id, style: {}, dataset: {}, children: [], textContent: '', innerHTML: '', offsetWidth: 1,
    classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);}, toggle(c,v){v?this._s.add(c):this._s.delete(c);}, contains(c){return this._s.has(c);} },
    appendChild(c){this.children.push(c);return c;}, remove(){}, addEventListener(){},
    getContext: () => ctx2d(), querySelectorAll: () => [] };
}
global.Image = class { constructor(){ this.width=4; this.height=4; this.src=''; } };
global.document = {
  getElementById: (id) => (registry[id] = registry[id] || el(id)),
  createElement: (t) => el(t), querySelectorAll: () => [],
  addEventListener: (n, f) => { listeners[n] = f; },
  body: el('body'), documentElement: el('html'), pointerLockElement: null,
};
global.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2,
  addEventListener: (n, f) => { listeners[n] = f; },
  localStorage: { getItem: () => null, setItem: () => {} } };
global.localStorage = global.window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: { deviceMemory: 16, hardwareConcurrency: 16 }, configurable: true });
global.performance = global.performance || { now: () => Date.now() };
global.requestAnimationFrame = () => 0;
global.self = global.window;

// fake WebGL renderer (the GPU is not available in this sandbox)
function fakeRenderer() {
  return {
    info: { render: { triangles: 1200, lines: 0, points: 0 }, autoReset: false, reset() {} },
    shadowMap: { enabled: true, type: 0 },
    toneMappingExposure: 1.5,
    domElement: el('canvas'),
    capabilities: { getMaxAnisotropy: () => 16 },
    setPixelRatio() {}, setSize() {}, render() {}, compile() {}, dispose() {},
    getRenderTarget() { return null; }, setRenderTarget() {}, clear() {},
  };
}
let failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); };

const THREE = await import(pathToFileURL(path.join(root, 'vendor/three/three.module.js')).href);
const { World } = await import(pathToFileURL(path.join(root, 'js/level.js')).href);
const { Effects } = await import(pathToFileURL(path.join(root, 'js/effects.js')).href);
const { Game } = await import(pathToFileURL(path.join(root, 'js/main.js')).href);
const { QUALITY_PRESETS, QUALITY_ORDER } = await import(pathToFileURL(path.join(root, 'js/quality.js')).href);

const scene = new THREE.Scene();
const renderer = fakeRenderer();
const world = new World(scene, renderer);
const effects = new Effects(scene);
const camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.03, 600);
console.log('world built: lamps', world.lampLights.length, '| children', scene.children.length);

// fake Game instance: only the fields applyQuality() touches
const fake = Object.create(Game.prototype);
Object.assign(fake, {
  renderer, world, effects, camera, scene,
  zombies: { activeCap: 26, shadowsEnabled: true, setShadows(on) { this.shadowsEnabled = on; } },
  qualityKey: 'high', quality: QUALITY_PRESETS.high,
  _updateQualityUI() {}, _fpsSamples: [], _autoQualityDone: false,
});
fake._toast = () => {};

for (const key of QUALITY_ORDER) {
  try {
    fake.applyQuality(key, false);
    const q = QUALITY_PRESETS[key];
    check(fake.qualityKey === key, `${key}: qualityKey not switched`);
    check(renderer.shadowMap.enabled === !!q.shadows, `${key}: shadowMap.enabled`);
    check(Math.abs(renderer.toneMappingExposure - q.exposure) < 1e-6, `${key}: exposure`);
    const onLamps = world.lampLights.filter(l => l.light.visible).length;
    const expected = Math.min(q.lamps, world.lampLights.length);
    check(onLamps === expected, `${key}: lamp count ${onLamps} != ${expected}`);
    const onExtra = world.extraLights.filter(e => e.light.visible).length;
    const expectedExtra = Math.max(0, q.lamps - world.lampLights.length);
    check(onExtra === expectedExtra, `${key}: extra lights ${onExtra} != ${expectedExtra}`);
    check(effects.maxDecals === q.decals, `${key}: decals`);
    check(fake.zombies.shadowsEnabled === !!q.shadows, `${key}: zombie shadows`);
    check(Math.abs(scene.fog.density - q.fog) < 1e-6, `${key}: fog`);
    console.log(`  ${key.padEnd(7)} ok  shadows=${q.shadows?q.shadowMapSize:'off'} lamps=${onLamps}+${onExtra} exposure=${q.exposure}`);
  } catch (e) {
    failures.push(`${key}: threw ${e.stack.split('\n')[0]}`);
  }
}

// fps-based auto downgrade path
const lowDt = 1 / 15;                     // 15 fps
fake.qualityKey = 'mega';
fake._autoQualityDone = false;
fake.state = 'playing';
fake._fpsSamples = new Array(60).fill(lowDt);
fake._fpsMeterOn = false;
fake._tickFps(1 / 60, performance.now());
console.log('auto-downgrade ->', fake.qualityKey);
check(fake.qualityKey === 'high', 'auto downgrade did not lower quality');

console.log(failures.length ? 'FAILURES:\n' + failures.join('\n') : 'ALL QUALITY CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
