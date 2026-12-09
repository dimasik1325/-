import * as THREE from 'three';
import { bloodTexture, splatTexture } from './level.js';

// Pooled particle system + decals + tracers
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.decals = [];
    this.maxDecals = 120;
    this.tracers = [];
    this.particles = [];
    this.maxParticles = 500;

    // blood texture
    const bc = document.createElement('canvas');
    bc.width = bc.height = 32;
    const bx = bc.getContext('2d');
    const g = bx.createRadialGradient(16, 16, 1, 16, 16, 16);
    g.addColorStop(0, 'rgba(150,8,8,1)');
    g.addColorStop(0.6, 'rgba(110,4,4,0.8)');
    g.addColorStop(1, 'rgba(70,0,0,0)');
    bx.fillStyle = g; bx.fillRect(0, 0, 32, 32);
    this.bloodTex = new THREE.CanvasTexture(bc);

    const sc = document.createElement('canvas');
    sc.width = sc.height = 32;
    const sx = sc.getContext('2d');
    const g2 = sx.createRadialGradient(16, 16, 1, 16, 16, 16);
    g2.addColorStop(0, 'rgba(255,240,200,1)');
    g2.addColorStop(0.4, 'rgba(255,180,70,0.6)');
    g2.addColorStop(1, 'rgba(255,120,20,0)');
    sx.fillStyle = g2; sx.fillRect(0, 0, 32, 32);
    this.glowTex = new THREE.CanvasTexture(sc);

    // muzzle flash sprite
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0xffd28a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      opacity: 0,
    }));
    this.flashSprite.scale.setScalar(0.55);
    this.flashSprite.visible = false;
    scene.add(this.flashSprite);
    this.flashTime = 0;

    this.bloodDecalTex = new THREE.CanvasTexture(bloodTexture(256));
    this.bloodDecalTex.colorSpace = THREE.SRGBColorSpace;
    this.holeTex = new THREE.CanvasTexture(splatTexture(128));

    // blood overlay quads
    const mat = new THREE.MeshStandardMaterial({
      map: this.bloodDecalTex, transparent: true, roughness: 0.45, metalness: 0.0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, color: 0xbb2222,
    });
    this.bloodDecalMat = mat;

    // particle pool: use InstancedMesh-like individual sprites (small counts are fine)
    for (let i = 0; i < 160; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.bloodTex, transparent: true, depthWrite: false, opacity: 0,
      }));
      s.visible = false;
      scene.add(s);
      this.particles.push({ sprite: s, life: 0, maxLife: 1, velocity: new THREE.Vector3(), gravity: -9, size: 0.1, kind: 'blood' });
    }
    this.pIdx = 0;

    // tracers pool
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe6a8, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 12; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(geo, tracerMat.clone());
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, life: 0 });
    }
    this.tIdx = 0;
  }

  // Called by Game.applyQuality() — keeps particle/decals cost in line with the preset.
  setQuality(preset) {
    this.particleScale = preset.particles || 1;
    this.maxDecals = preset.decals || 90;
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].sprite.visible = false;
      this.particles[i].life = 0;
    }
    while (this.decals.length > this.maxDecals) {
      const old = this.decals.shift();
      this.scene.remove(old);
    }
  }

  muzzleFlash(camera, weapon) {
    const muzzle = weapon.model?.userData?.muzzle;
    const pos = new THREE.Vector3();
    if (muzzle) muzzle.getWorldPosition(pos);
    else camera.getWorldPosition(pos);
    this.flashSprite.position.copy(pos);
    this.flashSprite.visible = true;
    this.flashSprite.material.opacity = 1;
    this.flashSprite.material.rotation = Math.random() * Math.PI;
    this.flashSprite.scale.setScalar(weapon.id === 'marksman' ? 0.45 : 0.34);
    this.flashTime = 0.055;
    // light flash
    if (!this.flashLight) {
      this.flashLight = new THREE.PointLight(0xffc070, 0, 12, 2);
      this.scene.add(this.flashLight);
    }
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 9;
  }

  tracer(from, to) {
    const t = this.tracers[this.tIdx++ % this.tracers.length];
    const pts = t.line.geometry.attributes.position;
    pts.setXYZ(0, from.x, from.y, from.z);
    pts.setXYZ(1, to.x, to.y, to.z);
    pts.needsUpdate = true;
    t.line.material.opacity = 0.55;
    t.line.visible = true;
    t.life = 0.09;
  }

  impact(point, normal, kind = 'concrete') {
    // sparks/dust particles
    const n = Math.max(1, Math.round((kind === 'blood' ? 12 : 7) * (this.particleScale || 1)));
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.pIdx++ % this.particles.length];
      p.sprite.position.copy(point);
      p.sprite.material.map = kind === 'blood' ? this.bloodTex : this.glowTex;
      p.sprite.material.color.set(kind === 'blood' ? 0xaa1111 : 0xffcc88);
      p.sprite.visible = true;
      p.sprite.material.opacity = 1;
      p.size = kind === 'blood' ? 0.05 + Math.random() * 0.12 : 0.02 + Math.random() * 0.05;
      p.sprite.scale.setScalar(p.size);
      p.velocity.set(
        normal.x * 2 + (Math.random() - 0.5) * 3.5,
        normal.y * 2 + Math.random() * 3,
        normal.z * 2 + (Math.random() - 0.5) * 3.5
      );
      p.gravity = kind === 'blood' ? -12 : -6;
      p.life = kind === 'blood' ? 0.5 + Math.random() * 0.4 : 0.25 + Math.random() * 0.2;
      p.maxLife = p.life;
      p.kind = kind;
    }
    // decal
    if (kind === 'blood') {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.5 + Math.random() * 0.5, 0.5 + Math.random() * 0.5), this.bloodDecalMat);
      d.position.copy(point).addScaledVector(normal, 0.012);
      d.lookAt(point.clone().add(normal));
      d.rotation.z = Math.random() * Math.PI;
      this.scene.add(d);
      this.decals.push(d);
    } else if (kind === 'concrete' || kind === 'metal' || kind === 'wood') {
      const m = new THREE.MeshStandardMaterial({
        map: this.holeTex, transparent: true, depthWrite: false, roughness: 1,
        polygonOffset: true, polygonOffsetFactor: -4, color: 0x1a1a1a,
      });
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), m);
      d.position.copy(point).addScaledVector(normal, 0.01);
      d.lookAt(point.clone().add(normal));
      this.scene.add(d);
      this.decals.push(d);
    }
    while (this.decals.length > (this.maxDecals || 60)) {
      const old = this.decals.shift();
      this.scene.remove(old);
      old.geometry.dispose();
    }
  }

  bloodPool(pos, scale = 1) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * scale, 1.6 * scale), this.bloodDecalMat.clone());
    d.material.opacity = 0.9;
    d.position.set(pos.x, 0.015, pos.z);
    d.rotation.x = -Math.PI / 2;
    d.rotation.z = Math.random() * Math.PI;
    this.scene.add(d);
    this.decals.push(d);
    while (this.decals.length > (this.maxDecals || 60)) {
      const old = this.decals.shift();
      this.scene.remove(old);
      old.geometry.dispose();
    }
  }

  update(dt) {
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      if (this.flashTime <= 0) {
        this.flashSprite.visible = false;
        if (this.flashLight) this.flashLight.intensity = 0;
      } else {
        if (this.flashLight) this.flashLight.intensity = 9 * (this.flashTime / 0.055);
      }
    }
    for (const p of this.particles) {
      if (p.life > 0) {
        p.life -= dt;
        p.velocity.y += p.gravity * dt;
        p.sprite.position.addScaledVector(p.velocity, dt);
        if (p.sprite.position.y < 0.02 && p.kind !== 'blood') { p.life = 0; }
        const k = Math.max(0, p.life / p.maxLife);
        p.sprite.material.opacity = k;
        p.sprite.scale.setScalar(p.size * (0.6 + k * 0.8));
        if (p.life <= 0) p.sprite.visible = false;
      }
    }
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.line.material.opacity = Math.max(0, t.life / 0.09) * 0.55;
        if (t.life <= 0) t.line.visible = false;
      }
    }
  }
}
