import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { World } from './level.js';
import { Player } from './player.js';
import { ZombieManager, ZOMBIE_TYPES } from './zombies.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { QUALITY_PRESETS, QUALITY_ORDER, loadQualityKey, saveQualityKey } from './quality.js';

const $ = (id) => document.getElementById(id);

// Element.remove() does not exist in older WebView runtimes; removing a node
// used to throw inside the kill handler and break the frame.
const removeNode = (node) => {
  if (!node) return;
  if (node.parentNode) node.parentNode.removeChild(node);
  else if (typeof node.remove === 'function') node.remove();
};

class Game {
  constructor() {
    this.state = 'loading'; // loading | menu | playing | paused | dead
    this.time = 0;
    this.lastTs = 0;
    this.wave = 1;
    this.kills = 0;
    this.score = 0;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.waveActive = false;
    this.betweenWaves = false;
    this.betweenTimer = 0;
    this.waveTotal = 0;
    this.waveSpawned = 0;
    this.waveKilled = 0;
    this.pickupTimer = 20;
    this.pickups = [];
    this.hitMarkerTimeout = 0;
    this.mouseDown = false;
    this.bloodOverlay = 0;
    this.qualityKey = loadQualityKey();
    this.quality = QUALITY_PRESETS[this.qualityKey];
    this._autoQualityDone = false;
    this._fpsSamples = [];
    this._lastFpsShown = 0;

    this._initRenderer();
    this._initInput();
    this.audio = new AudioEngine();
    this._load();
  }

  _initRenderer() {
    this.canvas = $('viewport');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !!this.quality.antialias,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !!this.quality.shadows;
    this.renderer.shadowMap.type = this.quality.shadowType === 'pcfsoft'
      ? THREE.PCFSoftShadowMap
      : this.quality.shadowType === 'pcf' ? THREE.PCFShadowMap : THREE.BasicShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.quality.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.03, 600);
    this.scene.add(this.camera);
    this.clock = new THREE.Clock();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.applyResolution();
    });
    this.applyResolution();
  }

  _initInput() {
    this.input = { keys: {}, mouse: { left: false, right: false }, clicked: false, clickedHandled: true, wheelDelta: 0 };
    this.pointerLocked = false;

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      $('click-to-play').classList.toggle('hidden', this.pointerLocked || this.state !== 'playing');
      if (!this.pointerLocked && this.state === 'playing') {
        this.pause();
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.pointerLocked && this.player && this.state === 'playing') {
        this.player.look(e.movementX || 0, e.movementY || 0);
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      if (!this.pointerLocked) { this.requestLock(); return; }
      if (e.button === 0) { this.input.mouse.left = true; this.input.clicked = true; this.input.clickedHandled = false; }
      if (e.button === 2) this.input.mouse.right = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.input.mouse.left = false;
      if (e.button === 2) this.input.mouse.right = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => {
      if (this.state === 'playing') this.input.wheelDelta = e.deltaY;
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      this.input.keys[e.code] = true;
      if (e.code === 'Escape') {
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused' && $('settings').classList.contains('hidden')) this.resume();
      }
      if (e.code === 'KeyR' && this.player) this.player.startReload();
      if (e.code === 'KeyF' && this.player) this.player.toggleFlashlight();
      if (e.code === 'F3') {
        if ($('settings').classList.contains('hidden')) this.openSettings();
        else this.closeSettings();
        e.preventDefault();
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.input.keys[e.code] = false; });
    window.addEventListener('blur', () => {
      this.input.keys = {}; this.input.mouse.left = false; this.input.mouse.right = false;
    });

    // UI buttons
    $('btn-play').addEventListener('click', () => this.startGame());
    $('btn-settings').addEventListener('click', () => this.openSettings());
    $('btn-settings-close').addEventListener('click', () => this.closeSettings());
    $('btn-settings-apply').addEventListener('click', () => {
      this.applyQuality(this._pendingQuality || this.qualityKey, true);
    });
    $('btn-pause-settings').addEventListener('click', () => this.openSettings());
    this._buildQualityCards();
    $('btn-resume').addEventListener('click', () => this.resume());
    $('btn-restart').addEventListener('click', () => this.startGame());
    $('btn-again').addEventListener('click', () => this.startGame());
    $('btn-quit').addEventListener('click', () => this.toMenu());
    $('sens').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      $('sens-val').textContent = v.toFixed(1);
      if (this.player) this.player.setSensitivity(v);
    });
    $('vol').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      $('vol-val').textContent = Math.round(v * 100) + '%';
      this.audio.setVolume(v);
    });
  }

  async _load() {
    console.log('[boot] load start');
    const loader = new GLTFLoader();
    const assets = [
      ...Object.entries(ZOMBIE_TYPES).map(([k, v]) => [k, `assets/models/${v.file}`]),
    ];
    let loaded = 0;
    const total = assets.length + 1;
    const setProgress = (txt) => {
      $('load-fill').style.width = Math.round((loaded / total) * 100) + '%';
      $('load-text').textContent = txt;
    };
    setProgress('ЗАГРУЗКА МИРА…');

    console.log('[boot] loading', assets.length, 'assets');
    this.gltfs = {};
    const loadOne = async (key, url) => {
      const t0 = performance.now();
      try {
        const gltf = await Promise.race([
          loader.loadAsync(url),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 30s')), 30000)),
        ]);
        this.gltfs[key] = gltf;
        console.log(`[asset] ${url} ok in ${Math.round(performance.now() - t0)} ms`);
      } catch (e) {
        console.error('failed to load', url, e);
        this._missingAssets = (this._missingAssets || []).concat(url);
      }
      loaded++;
      setProgress(`МОДЕЛИ ${loaded}/${assets.length}`);
    };
    await Promise.all(assets.map(([k, u]) => loadOne(k, u)));
    if (this._missingAssets && this._missingAssets.length) {
      const msg = 'Не загрузились модели:\n' + this._missingAssets.join('\n') +
        '\n\nЕсли файл открыт как file:// — запустите DeadZone.exe. ' +
        'Иначе смотрите %LOCALAPPDATA%\\DeadZone\\launcher.log.';
      console.error(msg);
      if (typeof window.__dzFatal === 'function') window.__dzFatal('Модели не загрузились', msg);
    }

    console.log('[boot] assets done', Object.keys(this.gltfs).length);
    setProgress('ПОСТРОЙКА ЛОКАЦИИ…');
    this.world = new World(this.scene, this.renderer);
    this.effects = new Effects(this.scene);

    setProgress('ЗАГРУЗКА ОРУЖИЯ…');
    this.player = new Player({
      scene: this.scene, camera: this.camera, world: this.world,
      audio: this.audio, effects: this.effects, input: this.input,
    });
    try {
      await this.player.loadViewModels(loader);
    } catch (e) {
      console.error('viewmodel load failed', e);
      this._missingAssets = (this._missingAssets || []).concat('оружие');
    }
    this.player.onShootCallback = (o, d, w) => this.handleShot(o, d, w);
    this.player.onDamageCallback = (amt) => this.onPlayerDamaged(amt);
    this.player.onWeaponSwitch = (w) => this.updateWeaponUI(w);
    this.player.onReloadStart = () => {};
    loaded++;
    setProgress('ГОТОВО');

    this.minimapCtx = $('minimap').getContext('2d');

    this.zombies = new ZombieManager({
      scene: this.scene, world: this.world, audio: this.audio, effects: this.effects,
      gltfs: this.gltfs, wave: 1,
    });
    this.zombies.onKill = (z, head) => this.onZombieKilled(z, head);
    this.zombies.onPlayerDamage = (amt, z) => this.player.applyDamage(amt, z ? z.position : null);

    this._setupMenuScene();
    this._menuZombies = [];
    const V = this.player.position.constructor;
    const spots = [[-6, -13], [-1.5, -17], [4.5, -12], [8, -19], [-10, -21]];
    for (let i = 0; i < spots.length; i++) {
      const z = this.zombies.spawn(i === 4 ? 'brute' : (i === 2 ? 'runner' : 'walker'), new V(spots[i][0] * 1.4, 0, spots[i][1] - 4));
      if (z) {
        z.speed = 0.35 + Math.random() * 0.3;
        z.menuMode = true;          // scenery only: no damage, no attack sound spam
        this._menuZombies.push(z);
      }
    }
    this.applyQuality(this.qualityKey, false);
    await new Promise((r) => setTimeout(r, 250));
    $('loading').classList.add('hidden');
    $('menu').classList.remove('hidden');
    this.state = 'menu';
    this._animate();
  }

  _setupMenuScene() {
    // brighten the scene a little while the menu is up
    if (this.menuLight === undefined) {
      this.menuLight = new THREE.DirectionalLight(0xbcd0ff, 0.9);
      this.menuLight.position.set(-8, 12, 6);
      this.scene.add(this.menuLight);
    }
    // slow orbit camera for the menu background
    this.menuCamAngle = 0;
    this.camera.position.set(0, 1.68, 8);
    this.camera.rotation.set(0, Math.PI, 0);
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------
  // GRAPHICS QUALITY
  // ---------------------------------------------------------------
  applyResolution() {
    const q = this.quality;
    const pr = Math.min(window.devicePixelRatio || 1, q.pixelRatio) * (q.resolutionScale || 1);
    this.renderer.setPixelRatio(Math.max(0.35, pr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  applyQuality(key, persist = true) {
    const preset = QUALITY_PRESETS[key] || QUALITY_PRESETS.medium;
    this.qualityKey = preset.key;
    this.quality = preset;
    if (persist) saveQualityKey(preset.key);

    const r = this.renderer;
    r.shadowMap.enabled = !!preset.shadows;
    r.shadowMap.type = preset.shadowType === 'pcfsoft' ? THREE.PCFSoftShadowMap
      : preset.shadowType === 'pcf' ? THREE.PCFShadowMap : THREE.BasicShadowMap;
    r.toneMappingExposure = preset.exposure;
    this.applyResolution();

    if (this.world && this.world.setQuality) this.world.setQuality(preset);
    if (this.effects && this.effects.setQuality) this.effects.setQuality(preset);
    if (this.zombies) {
      this.zombies.shadows = !!preset.shadows && preset.shadowMapSize >= 1024;
      this.zombies.activeCap = preset.key === 'potato' ? 14 : preset.key === 'low' ? 18 : 26;
      if (this.zombies.setShadows) this.zombies.setShadows(!!preset.shadows);
    }
    // keep the ground material ground-truth dark only when there is no fill light
    if (this.scene.fog && preset.fog) this.scene.fog.density = preset.fog;

    this._updateQualityUI();
    // one full frame with the new settings, then flush shader recompiles
    try {
      if (this.world) this.renderer.compile(this.scene, this.camera);
    } catch (e) { /* compile() is best effort */ }
    this._fpsSamples = [];
    this._autoQualityDone = true;
    console.log('[quality]', preset.key);
  }

  _buildQualityCards() {
    const list = $('quality-list');
    if (!list) return;
    list.innerHTML = '';
    for (const key of QUALITY_ORDER) {
      const q = QUALITY_PRESETS[key];
      const card = document.createElement('div');
      card.className = 'q-card';
      card.dataset.key = key;
      card.innerHTML = `<div class="q-name">${q.label}</div><div class="q-hint">${q.hint}</div>`;
      card.addEventListener('click', () => {
        this._pendingQuality = key;
        this.applyQuality(key, true);
      });
      list.appendChild(card);
    }
    this._updateQualityUI();
  }

  _updateQualityUI() {
    const list = $('quality-list');
    if (list) {
      for (const el of list.children) el.classList.toggle('active', el.dataset.key === this.qualityKey);
    }
    const det = $('quality-detail');
    if (det) {
      const q = this.quality;
      det.innerHTML =
        `<b>Разрешение рендера:</b> ${Math.round(q.pixelRatio * 100)}% · ` +
        `<b>Тени:</b> ${q.shadows ? q.shadowMapSize + ' px' : 'выкл'} · ` +
        `<b>Лампы:</b> ${q.lamps} · <b>Частицы:</b> ${Math.round(q.particles * 100)}% · ` +
        `<b>Анизотропия:</b> x${q.anisotropy} · <b>Свечение:</b> ${q.bloom ? 'вкл' : 'выкл'}\n` +
        `Текущий FPS: ${this._fps || '—'}`;
    }
  }

  openSettings() {
    if (this.state === 'playing') this.pause();
    // never trap the user: release the mouse so the settings UI is clickable
    if (document.pointerLockElement) document.exitPointerLock();
    this._settingsReturnState = this.state;
    this._returnScreen = this.state === 'paused' ? 'pause'
      : this.state === 'playing' ? 'hud' : 'menu';
    this._pendingQuality = this.qualityKey;
    $('menu').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('settings').classList.remove('hidden');
    this._updateQualityUI();
    this._startFpsMeter();
  }

  closeSettings() {
    $('settings').classList.add('hidden');
    this._stopFpsMeter();
    if (this.state === 'paused') $('pause').classList.remove('hidden');
    else $('menu').classList.remove('hidden');
  }

  _startFpsMeter() { this._fpsMeterOn = true; this._fpsFrames = 0; this._fpsT0 = performance.now(); }
  _stopFpsMeter() { this._fpsMeterOn = false; }

  _tickFps(dt, nowMs) {
    // always keep a light fps estimate for the auto-quality logic
    this._fpsSamples.push(dt);
    if (this._fpsSamples.length > 90) this._fpsSamples.shift();
    if (this._fpsMeterOn) {
      this._fpsFrames++;
      if (nowMs - this._fpsT0 > 500) {
        this._fps = Math.round((this._fpsFrames * 1000) / (nowMs - this._fpsT0));
        this._fpsFrames = 0;
        this._fpsT0 = nowMs;
        const el = $('fps-readout');
        if (el) el.innerHTML = `FPS: <b>${this._fps}</b>`;
        const det = $('quality-detail');
        if (det) this._updateQualityUI();
      }
    }
    // Automatic one-step downgrade when the machine cannot keep up with the
    // default preset (the first ~6 s of gameplay only).
    if (!this._autoQualityDone && this.state === 'playing' && this._fpsSamples.length >= 60) {
      const avg = this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length;
      const fps = 1 / Math.max(0.0001, avg);
      const idx = QUALITY_ORDER.indexOf(this.qualityKey);
      if (fps < 24 && idx > 0) {
        const next = QUALITY_ORDER[Math.max(0, idx - 2)];
        console.warn('[quality] low fps', Math.round(fps), '->', next);
        this.applyQuality(next, true);
        this._toast(`Графика снижена до «${QUALITY_PRESETS[next].label}» — компьютер не тянет высокие настройки (F3)`);
      } else {
        this._autoQualityDone = true;
      }
    }
  }

  _toast(text) {
    let el = document.getElementById('dz-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dz-toast';
      el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:60;' +
        'background:rgba(0,0,0,.8);border:1px solid rgba(200,255,61,.5);color:#dcffd8;' +
        'font:12px/1.5 inherit;letter-spacing:.06em;padding:8px 18px;max-width:80vw;text-align:center';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.display = 'block';
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { el.style.display = 'none'; }, 6000);
  }

  requestLock() {
    if (this.state !== 'playing') return;
    this.canvas.requestPointerLock?.();
  }

  startGame() {
    if (this._startingUp) return;      // double click on "ИГРАТЬ" must not double-start
    this._startingUp = true;
    setTimeout(() => { this._startingUp = false; }, 600);
    // Audio must never be able to block the game (no device / policy block).
    try {
      this.audio.init();
      this.audio.resume();
      this.audio.waveStart();
    } catch (e) {
      console.warn('[audio] disabled:', e);
    }
    this.state = 'playing';
    this.kills = 0; this.score = 0; this.wave = 1;
    this.spawnQueue = []; this.pickups.forEach((p) => this.scene.remove(p.mesh)); this.pickups = [];
    this.zombies.clear();
    this._menuZombies = [];
    this.zombies.setWave(1);
    this.zombies.killCount = 0;
    this.player.alive = true;
    this.player.maxHealth = 100;
    this.player.health = 100;
    this.player.perks = { jug: false, speed: false, dmg: false };
    this.player.damageMult = 1;
    this.player.position.set(0, 0, 8);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI;
    this.player.pitch = 0;
    this.player.weapons.forEach((w) => { w.ammo = w.mag; w.reserveAmmo = w.reserve; w.reloading = false; });
    this.player.selectWeapon(0, true);

    $('menu').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('gameover').classList.add('hidden');
    $('hud').classList.remove('hidden');
    if (this.menuLight) this.menuLight.intensity = 0;
    this._updateHUD(true);

    this.requestLock();
    this._startWave(1);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    $('pause').classList.remove('hidden');
    this.input.keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    $('pause').classList.add('hidden');
    this.requestLock();
    try { this.audio.resume(); } catch (e) { /* ignore */ }
  }

  toMenu() {
    this.state = 'menu';
    // coming back from a death must not leave the player at 0 HP
    this.player.alive = true;
    this.player.health = this.player.maxHealth;
    this.zombies.clear();
    $('pause').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('gameover').classList.add('hidden');
    $('menu').classList.remove('hidden');
    if (this.menuLight) this.menuLight.intensity = 0.9;
    if (document.pointerLockElement) document.exitPointerLock();
    this._setupMenuScene();
    this._menuZombies = [];
    const V = this.player.position.constructor;
    const spots = [[-6, -13], [-1.5, -17], [4.5, -12], [8, -19], [-10, -21]];
    for (let i = 0; i < spots.length; i++) {
      const z = this.zombies.spawn(i === 4 ? 'brute' : (i === 2 ? 'runner' : 'walker'), new V(spots[i][0], 0, spots[i][1]));
      if (z) { z.menuMode = true; this._menuZombies.push(z); }
    }
  }

  // ---------------------------------------------------------------
  _startWave(n) {
    this.wave = n;
    this.zombies.setWave(n);
    this.waveActive = true;
    this.betweenWaves = false;
    this.waveSpawned = 0;
    this.waveKilled = 0;
    const base = 6 + Math.floor(n * 2.2);
    this.waveTotal = Math.min(this.zombies.activeCap + 6, base);
    this.spawnQueue = [];
    for (let i = 0; i < this.waveTotal; i++) {
      let type = 'walker';
      const r = Math.random();
      if (n >= 2 && r < Math.min(0.42, 0.13 + n * 0.045)) type = 'runner';
      if (n >= 4 && r > 0.86) type = 'brute';
      this.spawnQueue.push({ type, delay: i * (0.45 - Math.min(0.28, n * 0.02)) });
    }
    this.spawnTimer = 0.6;
    this.audio.waveStart();
    this.showWaveBanner(n);
    $('objective').textContent = n === 1
      ? 'Выживи. Убивай зомби. Подбирай припасы.'
      : `Волна ${n}: ${this.waveTotal} заражённых приближаются`;
    this._updateHUD(true);
  }

  showWaveBanner(n) {
    const el = $('wave-banner');
    el.innerHTML = `<div class="wb-main">ВОЛНА ${n}</div><div class="wb-sub">${n === 1 ? 'НАЧАЛОСЬ' : 'ВЫЖИВАЙ'}</div>`;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = 'wb 3s ease-out forwards';
    clearTimeout(this._wbTimer);
    this._wbTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  _endWave() {
    if (this.betweenWaves) return;
    this.waveActive = false;
    this.betweenWaves = true;
    this.betweenTimer = 6.5;
    this.audio.pickup();
    this.showWaveBanner(this.wave);
    $('objective').textContent = `Волна ${this.wave} зачищена! Следующая через 6 сек...`;
    // reward: health + ammo + spawn pickups
    this.player.heal(22);
    this.player.addAmmo(0.35);
    this._spawnPickups(3);
    this.score += 120 * this.wave;
  }

  _pickSpawnPos() {
    const p = this.player.position;
    const lim = this.world.worldSize - 4;
    // sample a ring 17-30 m around the player, inside the arena, not inside a wall
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 17 + Math.random() * 13;
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
      if (this.world.pointBlocked(x, z, 0.8, 1.0)) continue;
      // don't spawn right in front of the player's face
      return new THREE.Vector3(x, 0, z);
    }
    // fallback: ring at the arena edge
    const sp = this.world.spawnPoints[(Math.random() * this.world.spawnPoints.length) | 0];
    return sp.clone();
  }

  // ---------------------------------------------------------------
  handleShot(origin, dir, weapon) {
    const raycaster = new THREE.Raycaster(origin, dir, 0.05, weapon.range);
    const worldHits = this.world.raycast(raycaster);
    const zHit = this.zombies.testHit(origin, dir, weapon.range);
    const worldDist = worldHits.length ? worldHits[0].distance : Infinity;

    if (zHit && zHit.t < worldDist) {
      const z = zHit.zombie;
      const point = origin.clone().addScaledVector(dir, zHit.t);
      let dmg = weapon.damage * this.player.damageMult;
      if (zHit.head) dmg *= 2.9;
      // limb falloff at distance
      if (zHit.t > 40) dmg *= 0.75;
      z.takeDamage(dmg, point, zHit.head, dir.clone().setY(0.2));
      this.effects.tracer(this._muzzleWorldPos(weapon), point);
      this.showHitmarker(zHit.head);
      return { zombie: z };
    } else if (worldHits.length) {
      const h = worldHits[0];
      const kind = h.object.material?.map === this.world.mat.wood.map ? 'wood'
        : h.object.material?.metalness > 0.4 ? 'metal' : 'concrete';
      this.effects.impact(h.point, h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0), kind);
      this.effects.tracer(this._muzzleWorldPos(weapon), h.point);
    } else {
      this.effects.tracer(this._muzzleWorldPos(weapon), origin.clone().addScaledVector(dir, weapon.range));
    }
    return null;
  }

  _muzzleWorldPos(weapon) {
    const m = weapon.model?.userData?.muzzle;
    const p = new THREE.Vector3();
    if (m) m.getWorldPosition(p);
    else this.camera.getWorldPosition(p).add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(1.2));
    return p;
  }

  showHitmarker(headshot) {
    const el = $('hitmarker');
    el.style.filter = headshot ? 'hue-rotate(300deg) brightness(1.6)' : 'none';
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  onZombieKilled(z, headshot) {
    this.kills++;
    this.waveKilled++;
    const base = z.typeKey === 'brute' ? 450 : z.typeKey === 'runner' ? 150 : 100;
    this.score += headshot ? Math.round(base * 1.6) : base;
    this.audio.fleshHit();
    if (headshot) this.audio.headshot();
    const feed = document.createElement('div');
    feed.className = 'kf';
    feed.innerHTML = headshot ? `В ГОЛОВУ <b>${z.def.label}</b>` : `<b>${z.def.label}</b> уничтожен`;
    $('killfeed').appendChild(feed);
    setTimeout(() => removeNode(feed), 2200);
    const feedBox = $('killfeed');
    while (feedBox.children.length > 6) removeNode(feedBox.firstChild);

    // drops
    if (Math.random() < 0.16) this._spawnPickupAt(z.position, 'health');
    if (Math.random() < 0.2) this._spawnPickupAt(z.position, 'ammo');

    this._updateHUD();
    if (this.waveActive && this.waveKilled >= this.waveTotal && this.spawnQueue.length === 0) {
      this._endWave();
    }
  }

  onPlayerDamaged(amt) {
    this.audio.playerHurt();
    this.bloodOverlay = Math.min(1, this.bloodOverlay + amt / 45);
    this._updateHUD();
    if (!this.player.alive) this._onPlayerDeath();
  }

  _onPlayerDeath() {
    if (this.state === 'dead') return;   // the frame loop may call this repeatedly
    this.state = 'dead';
    this.audio.gameOver();
    if (document.pointerLockElement) document.exitPointerLock();
    $('gameover').classList.remove('hidden');
    $('go-round').textContent = this.wave;
    $('go-kills').textContent = this.kills;
    $('go-score').textContent = this.score;
    // dramatic camera fall
    this.deathT = 0;
  }

  // ---------------------------------------------------------------
  _spawnPickupAt(pos, kind) {
    const isHealth = kind === 'health';
    const geo = isHealth
      ? new THREE.BoxGeometry(0.32, 0.32, 0.32)
      : new THREE.BoxGeometry(0.42, 0.26, 0.3);
    const mat = isHealth
      ? new THREE.MeshStandardMaterial({ color: 0x22cc55, emissive: 0x22ff66, emissiveIntensity: 0.9, roughness: 0.4 })
      : new THREE.MeshStandardMaterial({ color: 0xd8a520, emissive: 0xffc23a, emissiveIntensity: 0.8, roughness: 0.5, metalness: 0.3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, 0.5, pos.z);
    mesh.castShadow = true;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.55, 24),
      new THREE.MeshBasicMaterial({ color: isHealth ? 0x33ff77 : 0xffcc44, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.42;
    mesh.add(ring);
    const light = new THREE.PointLight(isHealth ? 0x33ff77 : 0xffc944, 3.2, 4.5, 2);
    light.position.y = 0.2;
    mesh.add(light);
    this.scene.add(mesh);
    this.pickups.push({ mesh, kind, life: 40, phase: Math.random() * 6 });
  }

  _spawnPickups(n) {
    const anchors = this.world.pickupAnchors;
    for (let i = 0; i < n; i++) {
      const a = anchors[(Math.random() * anchors.length) | 0];
      const pos = a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
      if (this.world.pointBlocked(pos.x, pos.z, 0.5, 1)) continue;
      this._spawnPickupAt(pos, Math.random() < 0.5 ? 'health' : 'ammo');
    }
  }

  _updatePickups(dt, t) {
    const pp = this.player.position;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      p.mesh.rotation.y += dt * 1.6;
      p.mesh.position.y = 0.5 + Math.sin(t * 2.2 + p.phase) * 0.12;
      p.mesh.children[0].scale.setScalar(1 + Math.sin(t * 3 + p.phase) * 0.08);
      if (p.life <= 0) {
        this.scene.remove(p.mesh); this.pickups.splice(i, 1); continue;
      }
      const d = p.mesh.position.distanceTo(pp);
      if (d < 1.4) {
        if (p.kind === 'health') {
          if (this.player.health >= this.player.maxHealth) continue;
          this.player.heal(30);
          this.audio.pickup();
        } else {
          this.player.addAmmo(0.25);
          this.audio.pickup();
        }
        this.score += 25;
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
        this._updateHUD();
      }
    }
  }

  // ---------------------------------------------------------------
  update(dt, t) {
    if (this.state === 'menu' || this.state === 'loading') {
      // menu orbit
      this.menuCamAngle += dt * 0.05;
      this.camera.position.set(Math.sin(this.menuCamAngle) * 5.5, 2.6 + Math.sin(t * 0.23) * 0.35, 1.5);
      this.camera.lookAt(0, 1.1, -19);
      if (this._menuZombies) {
        for (const z of this._menuZombies) z.update(dt, new THREE.Vector3(0, 0, -16 + Math.sin(t * 0.2) * 2), t);
      }
      this.world?.update(dt, t);
      this.effects?.update(dt);
      return;
    }
    if (this.state === 'paused') {
      return;
    }

    if (this.state === 'dead') {
      this.deathT = (this.deathT || 0) + dt;
      const k = Math.min(1, this.deathT / 1.1);
      this.camera.position.y = this.player.position.y + this.player.eyeHeight - k * 1.45;
      this.camera.rotation.z = k * 0.9;
      this.camera.rotation.x = k * 0.25;
      this.zombies.update(dt, this.player.position, t);
      this.world.update(dt, t);
      this.effects.update(dt);
      this.updateHUDContinuous();
      return;
    }

    // ---- playing
    this.time = t;
    this.player.update(dt, t, this.input.mouse.left);
    this.world.update(dt, t, this.player.position);
    this.zombies.update(dt, this.player.position, t);
    this.effects.update(dt);
    this._updatePickups(dt, t);

    // spawn logic
    if (this.spawnQueue.length && this.zombies.aliveCount < this.zombies.activeCap) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const item = this.spawnQueue.shift();
        const pos = this._pickSpawnPos();
        this.zombies.spawn(item.type, pos);
        this.waveSpawned++;
        this.spawnTimer = Math.max(0.28, 0.95 - this.wave * 0.06) * (0.7 + Math.random() * 0.6);
      }
    }

    // between waves countdown
    if (this.betweenWaves) {
      this.betweenTimer -= dt;
      $('objective').textContent = `Волна ${this.wave} зачищена! Следующая через ${Math.ceil(this.betweenTimer)} сек...`;
      if (this.betweenTimer <= 0) {
        this.betweenWaves = false;
        this._startWave(this.wave + 1);
      }
    }

    // health regen after 7s no damage
    const now = performance.now() / 1000;
    if (now - this.player.lastDamageTime > 7 && this.player.health < this.player.maxHealth && this.player.alive) {
      this.player.heal(dt * 6.5);
      this._updateHUD();
    }

    // score for surviving
    this.score += dt * 4;

    // hit feedback timers
    this.bloodOverlay = Math.max(0, this.bloodOverlay - dt * 0.8);
    this.updateHUDContinuous(t);
    this._drawMinimap();
  }

  updateHUDContinuous(t = 0) {
    const hp = $('hp-fill');
    const hpr = this.player.health / this.player.maxHealth;
    hp.style.width = Math.max(0, hpr * 100) + '%';
    hp.style.background = hpr > 0.5 ? 'linear-gradient(90deg,#7fbf2a,#c8ff3d)'
      : hpr > 0.25 ? 'linear-gradient(90deg,#d8a020,#ffd84a)' : 'linear-gradient(90deg,#a02020,#ff4030)';
    $('hp-num').textContent = Math.ceil(this.player.health);
    $('lowheatlh').style.opacity = hpr < 0.35 ? (0.35 + Math.sin(t * 5) * 0.15) : 0;
    $('dmg-flash').style.opacity = this.bloodOverlay * 0.85;
    $('crosshair').classList.toggle('ads', this.player.ads);

    const ws = this.player.getWeaponState();
    $('ammo').textContent = ws.ammo;
    $('ammo').classList.toggle('empty', ws.ammo === 0);
    $('ammo-reserve').textContent = ws.reserve;
    $('reload-hint').classList.toggle('hidden', !(ws.ammo <= 0 || ws.reloading));
    $('reload-hint').textContent = ws.reloading ? 'ПЕРЕЗАРЯДКА...' : 'ПЕРЕЗАРЯДКА — R';
    $('kills').textContent = this.kills;
    $('score').textContent = Math.floor(this.score);
    $('round').textContent = this.wave;
    document.querySelectorAll('.slot').forEach((el) => {
      el.classList.toggle('active', parseInt(el.dataset.slot) === ws.index);
    });
    $('weapon-name').textContent = ws.name;
  }

  _updateHUD(force = false) {
    if (!this.player) return;
    this.updateHUDContinuous(this.time || 0);
    const perks = this.player.perks;
    $('perk-jug').classList.toggle('hidden', !perks.jug);
    $('perk-speed').classList.toggle('hidden', !perks.speed);
    $('perk-dmg').classList.toggle('hidden', !perks.dmg);
  }

  updateWeaponUI(w) {
    $('weapon-name').textContent = w.name;
    const el = $('crosshair');
    el.style.opacity = w.scope ? '0.55' : '1';
  }

  _drawMinimap() {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const W = 180, R = W / 2;
    const range = 44;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,16,12,0.85)'; ctx.fillRect(0, 0, W, W);
    const px = this.player.position.x, pz = this.player.position.z;
    const yaw = this.player.yaw;
    const scale = R / range;

    const toMap = (x, z) => {
      const dx = x - px, dz = z - pz;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      return [R + rx * scale, R + rz * scale];
    };

    // buildings
    ctx.fillStyle = 'rgba(80,92,84,0.55)';
    for (const b of (this.world.buildings || [])) {
      const [x, y] = toMap(b.x, b.z);
      ctx.fillRect(x - (b.w / 2) * scale, y - (b.d / 2) * scale, b.w * scale, b.d * scale);
    }
    // pickups
    for (const p of this.pickups) {
      const [x, y] = toMap(p.mesh.position.x, p.mesh.position.z);
      ctx.fillStyle = p.kind === 'health' ? '#3dff7a' : '#ffd24a';
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    }
    // zombies
    for (const z of this.zombies.zombies) {
      if (z.dead) continue;
      const [x, y] = toMap(z.position.x, z.position.z);
      const d = Math.hypot(x - R, y - R);
      if (d > R) continue;
      ctx.fillStyle = z.typeKey === 'brute' ? '#ff7b2e' : z.typeKey === 'runner' ? '#ff4a3a' : '#e84b4b';
      ctx.beginPath(); ctx.arc(x, y, z.typeKey === 'brute' ? 4.5 : 3.2, 0, Math.PI * 2); ctx.fill();
    }
    // player + view cone
    ctx.fillStyle = 'rgba(200,255,61,0.16)';
    ctx.beginPath();
    ctx.moveTo(R, R);
    ctx.arc(R, R, 34, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c8ff3d';
    ctx.beginPath();
    ctx.moveTo(R, R - 6); ctx.lineTo(R + 5, R + 5); ctx.lineTo(R, R + 2); ctx.lineTo(R - 5, R + 5);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------
  // Frame watchdog: detects an all-black first frame and tells the user
  // exactly what happened instead of leaving a black window.
  // ---------------------------------------------------------------
  _afterFrame(dt) {
    this._tickFps(dt, performance.now());
    if (this._blackChecked) return;
    this._frameCount = (this._frameCount || 0) + 1;
    if (this._frameCount !== 3) return;
    this._blackChecked = true;
    const info = this.renderer.info;
    const drawn = (info.render.triangles || 0) + (info.render.lines || 0) + (info.render.points || 0);
    if (drawn === 0) {
      const msg = 'Рендер выдал пустой кадр: ни одной отрисованной поверхности.\n' +
        'Вероятная причина — видеодрайвер/WebGL. Попробуйте пресет «КАРТОШКА» (F3) ' +
        'или запустить игру в браузере (DeadZone.exe --browser).';
      console.error(msg);
      this._toast('Пустой кадр: откройте настройки графики клавишей F3');
      if (typeof window.__dzFatal === 'function') window.__dzFatal('Пустой кадр рендера', msg);
      return;
    }
    this._probeBrightness();
  }

  // One-off luminance probe: catches "the game renders but the screen is black"
  // (too dark lighting, broken tone mapping, GPU weirdness).
  _probeBrightness() {
    const gl = this.renderer.getContext && this.renderer.getContext();
    if (!gl || !gl.readPixels) return;
    const W = this.renderer.domElement.width || 1280;
    const H = this.renderer.domElement.height || 720;
    const px = new Uint8Array(4);
    let sum = 0, n = 0;
    try {
      for (let gy = 1; gy <= 5; gy++) {
        for (let gx = 1; gx <= 7; gx++) {
          const x = Math.floor((W * gx) / 8);
          const y = Math.floor((H * gy) / 6);
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          sum += (px[0] * 0.299 + px[1] * 0.587 + px[2] * 0.114);
          n++;
        }
      }
    } catch (e) {
      return;
    }
    if (!n) return;
    const lum = sum / n;
    this._luma = Math.round(lum);
    console.log('[probe] mean luminance', lum.toFixed(1));
    if (lum > 3.5) return;
    // Screen is essentially black although geometry was drawn: lift the image.
    const boost = Math.min(2.2, this.quality.exposure + 0.55);
    this.renderer.toneMappingExposure = boost;
    if (this.world && this.world.amb) this.world.amb.intensity = 1.15;
    if (this.world && this.world.hemi) this.world.hemi.intensity = 1.5;
    this._toast('Кадр был почти чёрным — яркость поднята автоматически. Настройки: F3');
    console.warn('[probe] auto-brightened to exposure', boost);
    if (typeof window.chrome !== 'undefined' && window.chrome.webview) {
      window.chrome.webview.postMessage(JSON.stringify({
        kind: 'darkframe', message: 'mean luminance ' + lum.toFixed(1), where: this.qualityKey,
      }));
    }
  }

  _animate() {
    requestAnimationFrame((ts) => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    try {
      this.update(dt, this.time);
      this.renderer.render(this.scene, this.camera);
      this._afterFrame(dt);
      this.renderer.info.reset();   // so the next frame's numbers are its own
    } catch (e) {
      // Report the first fatal frame error instead of a silent black screen.
      if (!this._frameErrorShown) {
        this._frameErrorShown = true;
        if (typeof window.__dzFatal === 'function') {
          window.__dzFatal('Кадр игры упал с ошибкой', (e && e.stack) || String(e));
        }
      }
      console.error(e);
    }
  }
}

export { Game };

// boot
window.addEventListener('DOMContentLoaded', () => {
  try {
    window.game = new Game();
  } catch (e) {
    console.error(e);
    if (typeof window.__dzFatal === 'function') {
      window.__dzFatal('Не удалось запустить игру', (e && e.stack) || String(e));
    }
  }
});
