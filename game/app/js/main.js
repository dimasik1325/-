import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { World } from './level.js';
import { Player } from './player.js';
import { ZombieManager, ZOMBIE_TYPES } from './zombies.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';

const $ = (id) => document.getElementById(id);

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

    this._initRenderer();
    this._initInput();
    this.audio = new AudioEngine();
    this._load();
  }

  _initRenderer() {
    this.canvas = $('viewport');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: true, powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.38;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.03, 600);
    this.scene.add(this.camera);
    this.clock = new THREE.Clock();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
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
        else if (this.state === 'paused') this.resume();
      }
      if (e.code === 'KeyR' && this.player) this.player.startReload();
      if (e.code === 'KeyF' && this.player) this.player.toggleFlashlight();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.input.keys[e.code] = false; });
    window.addEventListener('blur', () => {
      this.input.keys = {}; this.input.mouse.left = false; this.input.mouse.right = false;
    });

    // UI buttons
    $('btn-play').addEventListener('click', () => this.startGame());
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

    this.gltfs = {};
    for (const [key, url] of assets) {
      try {
        this.gltfs[key] = await loader.loadAsync(url);
      } catch (e) {
        console.error('failed to load', url, e);
      }
      loaded++;
      setProgress(`МОДЕЛИ ЗОМБИ ${loaded}/${assets.length}`);
    }

    setProgress('ПОСТРОЙКА ЛОКАЦИИ…');
    this.world = new World(this.scene, this.renderer);
    this.effects = new Effects(this.scene);

    setProgress('ЗАГРУЗКА ОРУЖИЯ…');
    this.player = new Player({
      scene: this.scene, camera: this.camera, world: this.world,
      audio: this.audio, effects: this.effects, input: this.input,
    });
    await this.player.loadViewModels(loader);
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
        this._menuZombies.push(z);
      }
    }
    await new Promise((r) => setTimeout(r, 250));
    $('loading').classList.add('hidden');
    $('menu').classList.remove('hidden');
    this.state = 'menu';
    this._animate();
  }

  _setupMenuScene() {
    // brighten the scene a little while the menu is up
    if (this.world && this.world.menuLight === undefined) {
      this.world.menuLight = new THREE.DirectionalLight(0xbcd0ff, 0.9);
      this.world.menuLight.position.set(-8, 12, 6);
      this.scene.add(this.world.menuLight);
    }
    // slow orbit camera for the menu background
    this.menuCamAngle = 0;
    this.camera.position.set(0, 1.68, 8);
    this.camera.rotation.set(0, Math.PI, 0);
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();
  }

  requestLock() {
    if (this.state !== 'playing') return;
    this.canvas.requestPointerLock?.();
  }

  startGame() {
    this.audio.init();
    this.audio.resume();
    this.audio.waveStart();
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
    if (this.world && this.world.menuLight) this.world.menuLight.intensity = 0;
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
    this.audio.resume();
  }

  toMenu() {
    this.state = 'menu';
    this.zombies.clear();
    $('pause').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('gameover').classList.add('hidden');
    $('menu').classList.remove('hidden');
    if (this.world && this.world.menuLight) this.world.menuLight.intensity = 0.9;
    if (document.pointerLockElement) document.exitPointerLock();
    this._setupMenuScene();
    this._menuZombies = [];
    const V = this.player.position.constructor;
    const spots = [[-6, -13], [-1.5, -17], [4.5, -12], [8, -19], [-10, -21]];
    for (let i = 0; i < spots.length; i++) {
      const z = this.zombies.spawn(i === 4 ? 'brute' : (i === 2 ? 'runner' : 'walker'), new V(spots[i][0], 0, spots[i][1]));
      if (z) this._menuZombies.push(z);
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
    setTimeout(() => feed.remove(), 2200);
    while ($('killfeed').children.length > 6) $('killfeed').firstChild.remove();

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

  _animate() {
    requestAnimationFrame((ts) => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    try {
      this.update(dt, this.time);
      this.renderer.render(this.scene, this.camera);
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
