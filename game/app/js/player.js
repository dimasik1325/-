import * as THREE from 'three';

const WEAPON_DEFS = [
  {
    id: 'ar', name: 'BULLPUP AR', model: 'gun_bullpup.glb',
    damage: 34, rpm: 620, mag: 30, reserve: 210, reloadTime: 1.85, auto: true,
    spread: 0.011, moveSpread: 0.02, pellets: 1, recoil: 0.85, adsFov: 58,
    sound: 'ar', range: 160, vm: { pos: [0.19, -0.185, -0.47], rot: [0.012, 0.055, 0.04] },
  },
  {
    id: 'lmg', name: 'HEAVY LMG', model: 'gun_lmg.glb',
    damage: 44, rpm: 520, mag: 75, reserve: 375, reloadTime: 3.3, auto: true,
    spread: 0.018, moveSpread: 0.03, pellets: 1, recoil: 1.15, adsFov: 62,
    sound: 'lmg', range: 150, vm: { pos: [0.195, -0.20, -0.51], rot: [0.012, 0.055, 0.04] },
  },
  {
    id: 'marksman', name: 'MARKSMAN DMR', model: 'gun_marksman.glb',
    damage: 135, rpm: 95, mag: 8, reserve: 64, reloadTime: 2.5, auto: false,
    spread: 0.0025, moveSpread: 0.03, pellets: 1, recoil: 2.3, adsFov: 34,
    sound: 'marksman', range: 200, vm: { pos: [0.18, -0.18, -0.47], rot: [0.012, 0.05, 0.035] }, scope: true,
  },
];

export class Player {
  constructor({ scene, camera, world, audio, effects, input }) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.audio = audio;
    this.effects = effects;
    this.input = input;

    this.position = new THREE.Vector3(0, 0, 8);
    this.velocity = new THREE.Vector3();
    this.eyeHeight = 1.68;
    this.radius = 0.38;
    this.yaw = Math.PI; // face -z
    this.pitch = 0;
    this.sensitivity = 1.0;

    this.maxHealth = 100;
    this.health = 100;
    this.alive = true;
    this.regenTimer = 0;
    this.lastDamageTime = 0;

    this.speedWalk = 4.4;
    this.speedSprint = 7.0;
    this.jumpVel = 5.2;
    this.onGround = true;
    this.bobPhase = 0;
    this.stepAccum = 0;

    this.perks = { jug: false, speed: false, dmg: false };
    this.damageMult = 1;

    this.weapons = WEAPON_DEFS.map((d) => ({
      ...d,
      file: d.model,
      ammo: d.mag,
      reserveAmmo: d.reserve,
      reloading: false,
      reloadTimer: 0,
      cooldown: 0,
      model: null,
    }));
    this.currentIndex = 0;
    this.ads = false;
    this.adsT = 0;
    this.fovBase = 78;

    this.recoil = { pitch: 0, yaw: 0, kick: 0, kickRot: 0 };
    this.shake = 0;
    this.viewModel = new THREE.Group();
    camera.add(this.viewModel);
    this.arms = null;
    this.armsMixer = null;
    this.armsActions = {};
    this.gunPivot = new THREE.Group();
    this.viewModel.add(this.gunPivot);

    // weapon-mounted flashlight
    this.flashlight = new THREE.SpotLight(0xfff2dd, 26, 42, Math.PI / 7.5, 0.45, 1.25);
    this.flashlight.position.set(0.18, -0.02, 0.0);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0.06, -0.02, -12);
    camera.add(this.flashlight);
    camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
    this.flashlightOn = true;

    // viewmodel lighting rig (so the gun is readable in the dark)
    const vmLight = new THREE.PointLight(0xf2ecff, 1.05, 2.6, 2);
    vmLight.position.set(0.42, 0.3, 0.1);
    camera.add(vmLight);
    this.vmLight = vmLight;
    const vmFill = new THREE.DirectionalLight(0xdfe8ff, 1.15);
    vmFill.position.set(-0.7, 0.9, 0.7);
    camera.add(vmFill);
    vmFill.target.position.set(0, 0, -1);
    camera.add(vmFill.target);

    this.shootQueue = 0;
    this.lastShotTime = -1;
    this.onShootCallback = null;
    this.onDamageCallback = null;
    this.onKillCallback = null;
  }

  get weapon() { return this.weapons[this.currentIndex]; }

  // -------------------------------------------------------------------
  async loadViewModels(loader) {
    // gun models
    for (const w of this.weapons) {
      let gltf = null;
      try {
        gltf = await loader.loadAsync(`assets/models/${w.file}`);
      } catch (e) {
        console.error('weapon model failed:', w.file, e);
        continue;
      }
      const obj = gltf.scene;
      obj.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
          o.frustumCulled = false;
          if (o.material) {
            o.material = o.material.clone();
            o.material.roughness = Math.min(0.9, (o.material.roughness ?? 0.5));
            o.material.envMapIntensity = 1.0;
          }
        }
      });
      // normalize: find longest axis, scale to ~0.95m, orient barrel to -Z
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const holder = new THREE.Group();
      // move center to origin
      obj.position.sub(center);
      holder.add(obj);
      const long = Math.max(size.x, size.y, size.z);
      const s = (w.gripLen || 0.54) / long;
      holder.scale.setScalar(s);
      holder.visible = false;
      this.gunPivot.add(holder);
      w.model = holder;
      w.modelSize = size.clone().multiplyScalar(s);
      w.modelUserData = { gun: true };

      // muzzle anchor: front (min z after normalization)
      const muzzle = new THREE.Object3D();
      const b2 = new THREE.Box3().setFromObject(holder);
      muzzle.position.set(0, (b2.max.y + b2.min.y) / 2 * 0.2, b2.min.z + 0.04);
      holder.add(muzzle);
      holder.userData.muzzle = muzzle;
    }

    // arms (disabled: the standalone weapon viewmodel reads better and stays licence-clean)
    if (false) try {
      const gltf = await loader.loadAsync('assets/models/arms.glb');
      const arms = gltf.scene;
      arms.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false; o.receiveShadow = false;
          o.frustumCulled = false;
          if (o.material) {
            o.material = o.material.clone();
            o.material.roughness = 0.72;
            o.material.metalness = 0.0;
            o.material.vertexColors = true;
          }
        }
      });
      this.arms = arms;
      this.armsMixer = new THREE.AnimationMixer(arms);
      for (const clip of gltf.animations) {
        this._stripRootMotion(clip);
        this.armsActions[clip.name] = this.armsMixer.clipAction(clip);
      }
      if (this.armsActions.Idle) this.armsActions.Idle.play();
      // scale to a sane size, position under camera
      const box = new THREE.Box3().setFromObject(arms);
      const size = box.getSize(new THREE.Vector3());
      const s = 1.35 / Math.max(size.x, size.y, size.z);
      arms.scale.multiplyScalar(s);
      arms.position.set(0, -0.05, -0.02);
      arms.rotation.set(0, 0, 0);
      this.armsUserData = { s };
      this.gunPivot.add(arms);
    } catch (e) {
      console.warn('arms failed to load', e);
    }

    this.selectWeapon(0, true);
  }

  _stripRootMotion(clip) {
    clip.tracks = clip.tracks.filter((t) => {
      const n = t.name.toLowerCase();
      return !(n.startsWith('rig.position') || n.includes('root.position'));
    });
  }

  selectWeapon(i, instant = false) {
    if (i < 0 || i >= this.weapons.length) return;
    if (i === this.currentIndex && !instant) return;
    this.currentIndex = i;
    this.weapons.forEach((w, idx) => {
      if (w.model) w.model.visible = idx === i;
    });
    const w = this.weapon;
    this.viewModel.position.y = instant ? 0 : -0.35;
    this.switchT = instant ? 1 : 0;
    if (this.onWeaponSwitch) this.onWeaponSwitch(w);
  }

  setSensitivity(v) { this.sensitivity = v; }

  applyDamage(amount, fromDir = null) {
    if (!this.alive) return;
    this.health -= amount;
    this.lastDamageTime = performance.now() / 1000;
    this.shake = Math.min(1.2, this.shake + 0.55);
    // Death must be flagged BEFORE the callback: the callback is what shows the
    // game-over screen, and it checks this.alive (previously the player could
    // sit at 0 HP forever because the flag was set after the callback).
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
    }
    if (this.onDamageCallback) this.onDamageCallback(amount, fromDir);
  }

  heal(n) {
    this.health = Math.min(this.maxHealth, this.health + n);
  }

  addAmmo(frac = 0.5) {
    for (const w of this.weapons) {
      w.reserveAmmo = Math.min(Math.round(w.reserve * 2.5), w.reserveAmmo + Math.round(w.reserve * frac));
    }
  }

  toggleFlashlight() { this.flashlightOn = !this.flashlightOn; }

  look(dx, dy) {
    const s = 0.0021 * this.sensitivity * (this.ads ? 0.62 : 1);
    this.yaw -= dx * s;
    this.pitch -= dy * s;
    const lim = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  // -------------------------------------------------------------------
  update(dt, time, mouseDown) {
    if (!this.alive) return;
    const input = this.input;
    const w = this.weapon;

    // --- movement
    let mx = 0, mz = 0;
    if (input.keys['KeyW'] || input.keys['ArrowUp']) mz -= 1;
    if (input.keys['KeyS'] || input.keys['ArrowDown']) mz += 1;
    if (input.keys['KeyA'] || input.keys['ArrowLeft']) mx -= 1;
    if (input.keys['KeyD'] || input.keys['ArrowRight']) mx += 1;
    const sprinting = (input.keys['ShiftLeft'] || input.keys['ShiftRight']) && mz < 0 && !this.ads;
    let speed = sprinting ? this.speedSprint : this.speedWalk;
    if (this.perks.speed) speed *= 1.16;
    if (this.ads) speed *= 0.55;

    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // rotate the local input vector by yaw (three.js rotation about +Y)
    const dirX = mx * cos + mz * sin;
    const dirZ = -mx * sin + mz * cos;

    const accel = this.onGround ? 40 : 8;
    const targetVx = dirX * speed, targetVz = dirZ * speed;
    this.velocity.x += (targetVx - this.velocity.x) * Math.min(1, accel * dt);
    this.velocity.z += (targetVz - this.velocity.z) * Math.min(1, accel * dt);

    // gravity + jump
    this.velocity.y -= 19.6 * dt;
    if ((input.keys['Space']) && this.onGround) {
      this.velocity.y = this.jumpVel;
      this.onGround = false;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    this.world.resolveCircle(this.position, this.radius);
    if (this.position.y <= 0) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.onGround = true;
    }

    // footsteps
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.onGround && horizSpeed > 1 && !this.ads) {
      this.stepAccum += horizSpeed * dt;
      if (this.stepAccum > 2.4) {
        this.stepAccum = 0;
        this.audio.footstep(false);
      }
    }
    this.bobPhase += horizSpeed * dt * 1.9;

    this.flashlight.intensity = this.flashlightOn ? 26 : 0;

    // --- ads
    const wantAds = input.mouse.right && !w.reloading;
    this.ads = wantAds;
    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 11);

    // --- shooting
    w.cooldown -= dt;
    if (w.reloading) {
      w.reloadTimer -= dt;
      if (w.reloadTimer <= 0) this.finishReload();
    } else {
      if (input.keys['KeyR']) this.startReload();
      const canFire = w.auto ? mouseDown : (this.input.clicked && !this.input.clickedHandled);
      if (canFire && w.cooldown <= 0) {
        if (w.ammo > 0) {
          this.fire(time);
        } else {
          w.cooldown = 0.32;
          this.audio.emptyClick();
          this.startReload();
        }
      }
    }
    if (this.input.clicked) this.input.clickedHandled = true;

    // --- weapon switch
    if (input.keys['Digit1']) this.selectWeapon(0);
    if (input.keys['Digit2']) this.selectWeapon(1);
    if (input.keys['Digit3']) this.selectWeapon(2);
    if (input.wheelDelta) {
      const n = this.weapons.length;
      this.selectWeapon((this.currentIndex + (input.wheelDelta > 0 ? 1 : -1) + n) % n);
      input.wheelDelta = 0;
    }
    if (this.switchT !== undefined && this.switchT < 1) {
      this.switchT = Math.min(1, this.switchT + dt * 6);
    }

    // --- recoil recovery
    this.recoil.pitch *= Math.pow(0.0015, dt);
    this.recoil.yaw *= Math.pow(0.0015, dt);
    this.recoil.kick *= Math.pow(0.0008, dt);
    this.recoil.kickRot *= Math.pow(0.0008, dt);
    this.shake *= Math.pow(0.02, dt);

    // --- camera
    const bobAmt = this.ads ? 0.15 : 1;
    const bobY = Math.sin(this.bobPhase * 2) * 0.022 * bobAmt * Math.min(1, horizSpeed / 4);
    const bobX = Math.cos(this.bobPhase) * 0.016 * bobAmt * Math.min(1, horizSpeed / 4);
    this.camera.position.set(
      this.position.x + bobX * 0.4,
      this.position.y + this.eyeHeight + bobY,
      this.position.z
    );
    const sh = this.shake;
    const shakeX = (Math.random() - 0.5) * 0.05 * sh;
    const shakeY = (Math.random() - 0.5) * 0.05 * sh;
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + this.recoil.yaw + shakeX * 0.4;
    this.camera.rotation.x = this.pitch + this.recoil.pitch + shakeY * 0.4;
    this.camera.rotation.z = Math.sin(this.bobPhase) * 0.006 * bobAmt * Math.min(1, horizSpeed / 4) + shakeX * 0.6;

    // fov
    const targetFov = THREE.MathUtils.lerp(this.fovBase, this.ads ? w.adsFov : this.fovBase, this.adsT);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // --- viewmodel animation
    this.updateViewmodel(dt, time, horizSpeed, bobAmt);
  }

  updateViewmodel(dt, time, speed, bobAmt) {
    const w = this.weapon;
    const vm = this.viewModel;
    const ads = this.adsT;
    const t = time;

    // sway from mouse movement / walk
    const swayX = Math.sin(this.bobPhase) * 0.012 * Math.min(1, speed / 4) * (1 - ads * 0.8);
    const swayY = Math.abs(Math.cos(this.bobPhase)) * 0.01 * Math.min(1, speed / 4) * (1 - ads * 0.8);
    const idle = Math.sin(t * 1.7) * 0.004 + Math.sin(t * 0.9) * 0.003;

    // hip vs ads positions
    const hip = w.vm.pos;
    const adsPos = w.id === 'marksman' ? [0, -0.052, -0.36] : [0, -0.105, -0.29];
    const px = THREE.MathUtils.lerp(hip[0], adsPos[0], ads) + swayX;
    const py = THREE.MathUtils.lerp(hip[1], adsPos[1], ads) + swayY + idle - this.recoil.kick * 0.06;
    const pz = THREE.MathUtils.lerp(hip[2], adsPos[2], ads) + this.recoil.kick * 0.06;

    const switchDrop = (this.switchT !== undefined && this.switchT < 1) ? (1 - this.switchT) * -0.45 : 0;

    if (w.model) {
      const g = w.model.parent; // holder
      g.position.set(px, py + switchDrop, pz);
      g.scale.setScalar(1);
      const rot = w.vm.rot || [0, 0, 0];
      g.rotation.set(
        rot[0] + this.recoil.kickRot * -0.55 - ads * 0.008,
        rot[1],
        rot[2] + Math.sin(t * 1.1) * 0.006
      );
    }

    // arms follow slightly offset
    if (this.arms) {
      this.arms.position.set(
        px * 0.85 + 0.02,
        py * 0.7 - 0.06 + switchDrop * 0.8,
        pz * 0.55 - 0.02
      );
      this.arms.rotation.set(-this.recoil.kickRot * 0.5, -0.02, 0);
      // play walk / idle
      const moving = speed > 0.6;
      const target = moving ? 'Walk' : 'Idle';
      if (this.armsMixer) {
        if (this._armsState !== target) {
          const from = this._armsState ? this.armsActions[this._armsState] : null;
          const to = this.armsActions[target];
          if (to) {
            to.reset().setEffectiveWeight(1).fadeIn(0.2).play();
            if (from) from.fadeOut(0.2);
            this._armsState = target;
          }
        }
        this.armsMixer.update(dt * (moving ? Math.min(1.5, speed / 4) : 1));
      }
    }

    // reload animation (procedural dip)
    if (w.reloading) {
      const p = 1 - w.reloadTimer / w.reloadTime;
      const dip = Math.sin(p * Math.PI);
      if (w.model) w.model.parent.position.y -= dip * 0.16;
      if (this.arms) this.arms.rotation.x -= dip * 0.5;
    }
    // firing animation
    if (w.model && time - this.lastShotTime < 0.08) {
      w.model.parent.position.z += 0.03;
    }
  }

  startReload() {
    const w = this.weapon;
    if (w.reloading || w.ammo >= w.mag || w.reserveAmmo <= 0) return;
    w.reloading = true;
    w.reloadTimer = w.reloadTime;
    this.audio.reload();
    if (this.onReloadStart) this.onReloadStart(w);
  }

  finishReload() {
    const w = this.weapon;
    const need = w.mag - w.ammo;
    const take = Math.min(need, w.reserveAmmo);
    w.ammo += take;
    w.reserveAmmo -= take;
    w.reloading = false;
  }

  fire(time) {
    const w = this.weapon;
    w.ammo--;
    w.cooldown = 60 / w.rpm;
    this.lastShotTime = time;

    // recoil
    const rec = w.recoil * (this.ads ? 0.55 : 1);
    this.recoil.pitch += rec * 0.0125;
    this.recoil.yaw += (Math.random() - 0.5) * rec * 0.01;
    this.recoil.kick = Math.min(1.4, this.recoil.kick + rec * 0.55);
    this.recoil.kickRot = Math.min(1.2, this.recoil.kickRot + rec * 0.4);
    this.shake = Math.min(0.55, this.shake + rec * 0.09);

    this.audio.gunshot(w.sound);

    // shoot raycast(s)
    const origin = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);

    const spreadBase = this.ads ? w.spread * 0.35 : w.spread;
    const moveFactor = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 6);
    const spread = spreadBase + w.moveSpread * moveFactor;

    const hits = [];
    for (let p = 0; p < (w.pellets || 1); p++) {
      const d = dir.clone();
      const ang = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      // tangent basis
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(d, up).normalize();
      const up2 = new THREE.Vector3().crossVectors(right, d).normalize();
      d.addScaledVector(right, Math.cos(ang) * r).addScaledVector(up2, Math.sin(ang) * r).normalize();
      if (this.onShootCallback) {
        const hit = this.onShootCallback(origin, d, w);
        if (hit) hits.push(hit);
      }
    }

    // muzzle flash
    if (this.effects) this.effects.muzzleFlash(this.camera, w);
    return hits;
  }

  getWeaponState() {
    const w = this.weapon;
    return {
      name: w.name, ammo: w.ammo, mag: w.mag, reserve: w.reserveAmmo,
      reloading: w.reloading, reloadProgress: w.reloading ? 1 - w.reloadTimer / w.reloadTime : 0,
      ads: this.adsT, index: this.currentIndex, scoped: w.scope,
    };
  }
}

export { WEAPON_DEFS };
