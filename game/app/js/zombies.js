import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Zombie archetypes. clipMap maps logical clips to actual GLB clip names.
export const ZOMBIE_TYPES = {
  walker: {
    file: 'zombie_hazmat.glb', label: 'Ходок',
    hp: 105, speed: 2.05, damage: 16, radius: 0.42, height: 1.78,
    clips: { idle: ['Zombie_Idle'], walk: ['Zombie_Walk_Root'], attack: ['Zombie_Skill'], hit: [], death: [] },
    hitScale: 1, color: 0xffffff, attackRange: 2.1,
  },
  runner: {
    file: 'zombie_thin.glb', label: 'Бегун',
    hp: 72, speed: 4.2, damage: 12, radius: 0.4, height: 1.95,
    clips: {
      idle: ['idle'], walk: ['run', 'walk'], attack: ['attack1_l', 'attack1_r', 'attack2'],
      hit: ['hurt', 'hurt_b', 'hurt_head'], death: ['dead1', 'dead2', 'dead3'],
    },
    hitScale: 0.9, color: 0xcfd6c8, attackRange: 1.9,
  },
  brute: {
    file: 'zombie_brute.glb', label: 'Громила',
    hp: 340, speed: 1.75, damage: 34, radius: 0.62, height: 2.4,
    clips: { idle: ['Idle'], walk: ['Walk1'], attack: ['Attack1.001'], hit: [], death: [] },
    hitScale: 2.2, color: 0xd8c9bb, attackRange: 2.5,
  },
};

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

class Zombie {
  constructor(mgr, typeKey, typeDef, gltf) {
    this.mgr = mgr;
    this.typeKey = typeKey;
    this.def = typeDef;
    this.maxHp = typeDef.hp * (1 + (mgr.wave - 1) * 0.045);
    this.hp = this.maxHp;
    this.speed = typeDef.speed * (0.94 + Math.random() * 0.12);
    this.dead = false;
    this.removed = false;
    this.attackCooldown = 0;
    this.attackAnimT = 0;
    this.attacking = false;
    this.hitFlash = 0;

    const root = SkeletonUtils.clone(gltf.scene);
    // normalize scale so the model is `height` meters tall.
    // IMPORTANT: world matrices must be up to date, and the existing root scale
    // (GLB armatures often carry a unit conversion, e.g. 0.01) must be kept.
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const size = box.getSize(new THREE.Vector3());
    const s = typeDef.height / Math.max(0.01, size.y);
    root.scale.multiplyScalar(s);
    root.updateMatrixWorld(true);
    // drop feet to y=0
    const box2 = new THREE.Box3().setFromObject(root, true);
    root.position.y -= box2.min.y;
    root.updateMatrixWorld(true);
    if (window.__zdebug) console.log('[zombie]', typeDef.file, 'rawSize', size.toArray(), 's', s, 'rootScale', root.scale.toArray(), 'minY', box2.min.y);

    this.group = new THREE.Group();
    this.group.add(root);
    this.model = root;

    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = mgr.shadowsEnabled !== false;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.material) {
          o.material = o.material.clone();
          o.material.color.multiplyScalar(1);
          if (typeDef.color !== 0xffffff) o.material.color.set(typeDef.color);
          o.userData.zombie = this;
        }
      }
    });
    this.meshes = [];
    root.traverse((o) => { if (o.isMesh) this.meshes.push(o); });

    // animation
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    for (const clip of gltf.animations) {
      const fixed = ZombieManager.sanitizeClip(clip, root);
      if (!fixed) continue;
      const a = this.mixer.clipAction(fixed);
      this.actions[clip.name] = a;
    }
    this.currentAction = null;
    this._play('walk', 0.15);

    // simple collision radius
    this.radius = typeDef.radius;
    this.position = new THREE.Vector3();
    this.velocityY = 0;
    this.wanderAngle = Math.random() * Math.PI * 2;
    this.repathTimer = 0;
    this.desiredDir = new THREE.Vector3();
    this.headY = typeDef.height * 0.88;
  }

  _pick(logical) {
    const names = this.def.clips[logical] || [];
    for (const n of names) if (this.actions[n]) return this.actions[n];
    // fuzzy
    const keys = Object.keys(this.actions);
    for (const n of names) {
      const k = keys.find((x) => x.toLowerCase().includes(n.toLowerCase()));
      if (k) return this.actions[k];
    }
    return null;
  }

  _play(logical, fade = 0.18, once = false) {
    const action = this._pick(logical);
    if (!action || action === this.currentAction) return action;
    action.reset();
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    if (once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    if (this.currentAction) {
      action.crossFadeFrom(this.currentAction, fade, false);
    }
    action.play();
    this.currentAction = action;
    this.currentLogical = logical;
    return action;
  }

  spawnAt(pos, waveScale = 1) {
    this.position.copy(pos);
    this.group.position.copy(pos);
    this.group.rotation.y = Math.random() * Math.PI * 2;
  }

  takeDamage(amount, hitPoint, headshot, normal) {
    if (this.dead) return;
    this.hp -= amount;
    this.hitFlash = 0.12;
    this.mgr.onZombieHit(this, hitPoint, headshot);
    if (this.hp <= 0) {
      this.die(normal, headshot);
    } else {
      // flinch for types that have a hit anim, slight knockback
      if (this.def.clips.hit.length && !this.attacking) {
        const act = this._play('hit', 0.08, true);
        if (act) {
          this._hitTimer = 0.5;
        }
      }
      // knockback
      this.knock = new THREE.Vector3(normal.x, 0, normal.z).multiplyScalar(0.7);
    }
  }

  die(normal, headshot) {
    this.dead = true;
    this.deadTime = 0;
    this.attackCooldown = 999;
    const a = this._play('death', 0.1, true);
    if (a) {
      a.setEffectiveTimeScale(0.9 + Math.random() * 0.25);
    } else {
      // fallback: topple via physics-ish rotation
      this.topple = true;
      this.toppleVel = 2.5 + Math.random();
      this.toppleDir = normal ? new THREE.Vector3(normal.x, 0, normal.z).normalize() : new THREE.Vector3(1, 0, 0);
    }
    this.mgr.onZombieKilled(this, headshot);
  }

  update(dt, playerPos, time) {
    if (this.removed) return;

    if (this.dead) {
      this.deadTime += dt;
      this.mixer.update(dt);
      if (this.topple) {
        const ang = Math.min(Math.PI / 2, this.deadTime * this.toppleVel);
        this.group.rotation.z = ang * 1.0;
        this.group.position.y = -Math.sin(ang) * 0.25;
      }
      // fade & remove
      if (this.deadTime > 3.2) {
        const k = Math.max(0, 1 - (this.deadTime - 3.2) / 1.0);
        for (const m of this.meshes) {
          if (m.material) { m.material.transparent = true; m.material.opacity = k; }
        }
      }
      if (this.deadTime > 4.4) this.removed = true;
      return;
    }

    this.mixer.update(dt);
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      const k = Math.max(0, this.hitFlash / 0.12);
      for (const m of this.meshes) {
        if (m.material && m.material.emissive) {
          m.material.emissive.setRGB(0.55 * k, 0.03 * k, 0.03 * k);
        }
      }
    }
    if (this._hitTimer > 0) {
      this._hitTimer -= dt;
      if (this._hitTimer <= 0 && !this.attacking) {
        this._play('walk', 0.15);
      }
    }

    // knockback impulse
    if (this.knock) {
      this.position.addScaledVector(this.knock, dt * 6);
      this.knock.multiplyScalar(Math.pow(0.001, dt));
      if (this.knock.lengthSq() < 0.01) this.knock = null;
    }

    const toPlayer = _v.subVectors(playerPos, this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const dir = toPlayer.normalize();

    this.attackCooldown -= dt;

    if (this.attacking) {
      this.attackAnimT += dt;
      // attack lands mid-animation
      if (!this.attackLanded && this.attackAnimT > 0.38) {
        this.attackLanded = true;
        // Decorative zombies (main menu) must never hurt the real player.
        if (!this.menuMode && dist < this.def.attackRange + 1.1) {
          this.mgr.damagePlayer(this.def.damage * (1 + (this.mgr.wave - 1) * 0.035), this);
        }
      }
      if (this.attackAnimT > 1.05) {
        this.attacking = false;
        this._play('walk', 0.18);
      }
    } else {
      // movement with simple obstacle avoidance
      if (dist > this.def.attackRange) {
        this.repathTimer -= dt;
        let moveDir = dir;
        // avoid crowded: steer sideways if blocked ahead
        const ahead = _v2.copy(this.position).addScaledVector(dir, 1.2);
        if (this.mgr.world.pointBlocked(ahead.x, ahead.z, this.radius, 1.0)) {
          const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar((this.sidePref || (this.sidePref = Math.random() < 0.5 ? 1 : -1)));
          moveDir = dir.clone().multiplyScalar(0.35).add(side).normalize();
        }
        // separation from other zombies
        const sep = this.mgr.separation(this.position, this.radius * 2.1);
        moveDir.addScaledVector(sep, 0.75).normalize();

        const spd = this.speed * (this._hitTimer > 0 ? 0.25 : 1);
        this.position.addScaledVector(moveDir, spd * dt);
        this.group.rotation.y = Math.atan2(moveDir.x, moveDir.z);
        if (this.currentLogical !== 'walk') this._play('walk', 0.2);
      } else if (this.attackCooldown <= 0) {
        // attack
        this.attacking = true;
        this.attackLanded = false;
        this.attackAnimT = 0;
        this.attackCooldown = 1.5 + Math.random() * 0.5;
        this.group.rotation.y = Math.atan2(dir.x, dir.z);
        const a = this._play('attack', 0.1, true);
        if (a) a.setEffectiveTimeScale(1.1);
        if (!this.menuMode) this.mgr.audio.zombieAttack(this.position.x, 1.2, this.position.z, this.mgr.listenerPos);
      }
    }

    // collision with world + ground
    this.mgr.world.resolveCircle(this.position, this.radius);
    this.group.position.x = this.position.x;
    this.group.position.z = this.position.z;

    // simple ground snap (all props are on flat ground here)
    this.group.position.y = 0;

    // LOD-ish: disable shadows when far (or when the preset has no shadows)
    const wantShadow = this.mgr.shadowsEnabled !== false && dist <= 34;
    if (this._shadowState !== wantShadow) {
      this._shadowState = wantShadow;
      for (const m of this.meshes) m.castShadow = wantShadow;
    }
  }

  getHeadWorldPos() {
    return new THREE.Vector3(this.position.x, this.headY * (this.group.scale.y || 1), this.position.z);
  }
}

export class ZombieManager {
  // Some downloaded clips store bone translations in a different unit space
  // (e.g. centimetres) than the model's bind pose. Applying those explodes the
  // skeleton. We keep only rotation tracks, which are unit-agnostic, and remap
  // bone titles to the names actually present in the cloned hierarchy.
  static sanitizeClip(clip, root) {
    const boneNames = new Set();
    root.traverse((o) => { if (o.isBone || o.isObject3D) boneNames.add(o.name); });
    const tracks = [];
    for (const t of clip.tracks) {
      if (!t.name.endsWith('.quaternion')) continue;
      const dot = t.name.lastIndexOf('.');
      const boneName = t.name.slice(0, dot);
      // find matching node (exact, then by suffix)
      let target = boneNames.has(boneName) ? boneName : null;
      if (!target) {
        const short = boneName.split(/[|:]/).pop();
        for (const n of boneNames) {
          if (n === short || n.endsWith(short) || n.replace(/[^a-z0-9]/gi, '').toLowerCase() === short.replace(/[^a-z0-9]/gi, '').toLowerCase()) { target = n; break; }
        }
      }
      if (!target) continue;
      const c = t.clone();
      c.name = target + '.quaternion';
      tracks.push(c);
    }
    if (!tracks.length) return null;
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  }

  constructor({ scene, world, audio, effects, gltfs, wave = 1 }) {
    this.scene = scene;
    this.world = world;
    this.audio = audio;
    this.effects = effects;
    this.gltfs = gltfs;
    this.wave = wave;
    this.zombies = [];
    this.listenerPos = null;
    this.killCount = 0;
    this.onKill = null;
    this.onPlayerDamage = null;
    this.groanTimer = 2;
    this.activeCap = 26;
    this.shadowsEnabled = true;
  }

  setWave(w) { this.wave = w; }

  setShadows(on) {
    this.shadowsEnabled = !!on;
    if (!on) for (const z of this.zombies) for (const m of z.meshes) m.castShadow = false;
  }

  spawn(typeKey, pos) {
    const def = ZOMBIE_TYPES[typeKey];
    const gltf = this.gltfs[typeKey];
    if (!gltf) return null;
    const z = new Zombie(this, typeKey, def, gltf);
    z.spawnAt(pos);
    this.scene.add(z.group);
    this.zombies.push(z);
    return z;
  }

  separation(pos, radius) {
    const out = new THREE.Vector3();
    for (const z of this.zombies) {
      if (z.dead || z.removed) continue;
      const dx = pos.x - z.position.x, dz = pos.z - z.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.0001 && d2 < radius * radius) {
        const d = Math.sqrt(d2);
        out.x += (dx / d) * (1 - d / radius);
        out.z += (dz / d) * (1 - d / radius);
      }
    }
    return out;
  }

  // Ray-vs-head sphere test for headshots
  testHit(origin, dir, maxDist) {
    let best = null, bestT = maxDist;
    for (const z of this.zombies) {
      if (z.dead || z.removed) continue;
      // broad phase against a sphere around the body centre (not the feet!)
      const cy = z.def.height * 0.5;
      _v.set(z.position.x, cy, z.position.z).sub(origin);
      const proj = _v.dot(dir);
      if (proj < 0 || proj > maxDist) continue;
      const perp2 = _v.lengthSq() - proj * proj;
      const R = z.def.height * 0.55 + 0.3;
      if (perp2 > R * R) continue;

      // detailed: capsule body + head sphere
      const sc = z.group.scale.y || 1;
      const headPos = z.getHeadWorldPos();
      const bodyBot = 0.1, bodyTop = z.def.height * 0.82;
      const hit = this._rayCapsule(origin, dir, z.position, z.def.radius, bodyBot, bodyTop);
      const hitHead = this._raySphere(origin, dir, headPos, z.def.radius * 1.15);
      let t = Infinity, head = false;
      if (hitHead !== null) { t = hitHead; head = true; }
      if (hit !== null && hit < t) { t = hit; head = false; }
      if (t < bestT) {
        bestT = t;
        best = { zombie: z, t, head };
      }
    }
    return best;
  }

  _raySphere(o, d, c, r) {
    const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
    const b = ox * d.x + oy * d.y + oz * d.z;
    const cc = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - cc;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t >= 0 ? t : null;
  }

  _rayCapsule(o, d, base, r, y0, y1) {
    // approximate vertical capsule as 3 spheres + segment; cheap and adequate
    let best = null;
    const steps = 3;
    for (let i = 0; i <= steps; i++) {
      const y = y0 + (y1 - y0) * (i / steps);
      const c = _v2.set(base.x, y, base.z);
      const t = this._raySphere(o, d, c, r * 1.05);
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  }

  nearestTo(pos) {
    let best = null, bd = Infinity;
    for (const z of this.zombies) {
      if (z.dead || z.removed) continue;
      const d = z.position.distanceToSquared(pos);
      if (d < bd) { bd = d; best = z; }
    }
    return best;
  }

  onZombieHit(z, point, headshot) {
    this.effects.impact(point, new THREE.Vector3(0, 0.4, 0).normalize(), 'blood');
    if (headshot) this.audio.headshot(); else this.audio.fleshHit();
  }

  onZombieKilled(z, headshot) {
    this.killCount++;
    const headPos = z.getHeadWorldPos();
    this.effects.bloodPool(z.position, z.typeKey === 'brute' ? 1.7 : 1);
    for (let i = 0; i < 6; i++) {
      this.effects.impact(
        new THREE.Vector3(z.position.x + (Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 1.2, z.position.z + (Math.random() - 0.5) * 0.6),
        new THREE.Vector3(0, 1, 0), 'blood'
      );
    }
    if (this.onKill) this.onKill(z, headshot);
  }

  damagePlayer(amount, z) {
    if (this.onPlayerDamage) this.onPlayerDamage(amount, z);
  }

  update(dt, playerPos, time) {
    this.listenerPos = playerPos;
    for (const z of this.zombies) z.update(dt, playerPos, time);
    // prune removed
    this.zombies = this.zombies.filter((z) => {
      if (z.removed) { this.scene.remove(z.group); return false; }
      return true;
    });

    // ambient groans from nearest zombies
    this.groanTimer -= dt;
    if (this.groanTimer <= 0) {
      this.groanTimer = 1.4 + Math.random() * 2.6;
      const near = this.zombies.filter((z) => !z.dead && z.position.distanceTo(playerPos) < 38);
      if (near.length) {
        const z = near[(Math.random() * near.length) | 0];
        const d = z.position.distanceTo(playerPos);
        this.audio.zombieGroan(z.position.x, 1.2, z.position.z, d < 10, playerPos);
      }
    }
  }

  get aliveCount() { return this.zombies.filter((z) => !z.dead).length; }
  clear() {
    for (const z of this.zombies) this.scene.remove(z.group);
    this.zombies = [];
  }
}
