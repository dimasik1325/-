import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Procedural texture helpers (no external image files needed)
// ---------------------------------------------------------------------------
function makeCanvas(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function noiseFill(ctx, size, base, spread, alpha = 1) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() * 2 - 1) * spread;
    d[i] = Math.max(0, Math.min(255, base[0] + n));
    d[i + 1] = Math.max(0, Math.min(255, base[1] + n));
    d[i + 2] = Math.max(0, Math.min(255, base[2] + n));
    d[i + 3] = 255 * alpha;
  }
  ctx.putImageData(img, 0, 0);
}

function stain(ctx, size, count, color, rMin, rMax, alpha) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = rMin + Math.random() * (rMax - rMin);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace('ALPHA', alpha));
    g.addColorStop(1, color.replace('ALPHA', '0'));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}

export function concreteTexture(size = 512, tone = [116, 114, 108]) {
  const [c, ctx] = makeCanvas(size);
  noiseFill(ctx, size, tone, 16);
  // aggregate speckles
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = `rgba(${20 + Math.random() * 140},${20 + Math.random() * 140},${20 + Math.random() * 130},${Math.random() * 0.35})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  stain(ctx, size, 14, 'rgba(40,38,32,ALPHA)', 20, 120, 0.28);
  // cracks
  ctx.strokeStyle = 'rgba(30,28,25,0.5)';
  for (let i = 0; i < 7; i++) {
    ctx.lineWidth = 0.6 + Math.random() * 1.4;
    ctx.beginPath();
    let x = Math.random() * size, y = Math.random() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 24; s++) {
      x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return c;
}

export function brickTexture(size = 512) {
  const [c, ctx] = makeCanvas(size);
  noiseFill(ctx, size, [58, 48, 44], 12);
  const bh = size / 16, bw = size / 8;
  for (let row = 0; row < 16; row++) {
    for (let col = -1; col < 9; col++) {
      const off = (row % 2) * bw / 2;
      const x = col * bw + off, y = row * bh;
      const shade = 0.75 + Math.random() * 0.5;
      ctx.fillStyle = `rgb(${Math.floor(96 * shade)},${Math.floor(58 * shade)},${Math.floor(48 * shade)})`;
      ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // brick speckle
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(${Math.random() > 0.5 ? 20 : 180},${Math.random() * 60},${Math.random() * 40},${Math.random() * 0.18})`;
        ctx.fillRect(x + 2 + Math.random() * (bw - 4), y + 2 + Math.random() * (bh - 4), 2, 2);
      }
    }
  }
  stain(ctx, size, 18, 'rgba(18,16,14,ALPHA)', 20, 130, 0.4);
  return c;
}

export function asphaltTexture(size = 512) {
  const [c, ctx] = makeCanvas(size);
  noiseFill(ctx, size, [48, 48, 50], 13);
  for (let i = 0; i < 5000; i++) {
    const v = 30 + Math.random() * 90;
    ctx.fillStyle = `rgba(${v},${v},${v + 4},${Math.random() * 0.5})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  stain(ctx, size, 12, 'rgba(12,12,14,ALPHA)', 30, 160, 0.3);
  // painted line
  ctx.fillStyle = 'rgba(190,180,120,0.16)';
  ctx.fillRect(size * 0.46, 0, size * 0.08, size);
  return c;
}

export function woodTexture(size = 512) {
  const [c, ctx] = makeCanvas(size);
  noiseFill(ctx, size, [92, 68, 44], 14);
  const planks = 6;
  for (let p = 0; p < planks; p++) {
    const y = p * size / planks;
    const h = size / planks;
    const shade = 0.78 + Math.random() * 0.4;
    ctx.fillStyle = `rgba(${100 * shade},${72 * shade},${44 * shade},1)`;
    ctx.fillRect(0, y + 2, size, h - 4);
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(${40 + Math.random() * 60},${28 + Math.random() * 40},${16 + Math.random() * 30},${Math.random() * 0.35})`;
      ctx.lineWidth = 0.6 + Math.random() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, y + Math.random() * h);
      ctx.bezierCurveTo(size * 0.3, y + Math.random() * h, size * 0.6, y + Math.random() * h, size, y + Math.random() * h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,14,8,0.5)';
    ctx.fillRect(0, y, size, 2);
  }
  return c;
}

export function metalTexture(size = 256, tint = [96, 100, 104]) {
  const [c, ctx] = makeCanvas(size);
  noiseFill(ctx, size, tint, 10);
  for (let i = 0; i < 30; i++) {
    ctx.strokeStyle = `rgba(${150 + Math.random() * 60},${140 + Math.random() * 50},${130 + Math.random() * 40},0.08)`;
    ctx.beginPath(); ctx.moveTo(0, Math.random() * size); ctx.lineTo(size, Math.random() * size); ctx.stroke();
  }
  stain(ctx, size, 26, 'rgba(120,60,20,ALPHA)', 4, 30, 0.35);
  return c;
}

export function bloodTexture(size = 256) {
  const [c, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2;
  // main pool
  for (let i = 0; i < 8; i++) {
    const x = cx + (Math.random() - 0.5) * 40, y = cy + (Math.random() - 0.5) * 40;
    const r = 24 + Math.random() * 42;
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, 'rgba(96,6,6,0.95)');
    g.addColorStop(0.7, 'rgba(70,4,4,0.75)');
    g.addColorStop(1, 'rgba(50,2,2,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // droplets
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 110;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const r = 1 + Math.random() * 6;
    ctx.fillStyle = `rgba(${60 + Math.random() * 60},4,4,${0.35 + Math.random() * 0.55})`;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.6 + Math.random() * 0.8), a, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

export function splatTexture(size = 128) {
  const [c, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(6,6,6,0.95)');
  g.addColorStop(0.5, 'rgba(10,10,10,0.7)');
  g.addColorStop(1, 'rgba(10,10,10,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.fill();
  return c;
}

function tex(canvas, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.colliders = []; // {min:Vector3,max:Vector3}
    this.hitMeshes = []; // meshes used for bullet raycasts
    this.lampLights = [];
    this.spawnPoints = [];
    this.pickupAnchors = [];
    this.worldSize = 62;

    this._buildMaterials();
    this._buildSky();
    this._buildLights(renderer);
    this._buildGround();
    this._buildArena();
    this._buildBuildings();
    this._buildProps();
    this._setupSpawns();
  }

  _buildMaterials() {
    const con = tex(concreteTexture(512, [110, 108, 102]), 3);
    const brick = tex(brickTexture(512), 3);
    const asphalt = tex(asphaltTexture(512), 22);
    const wood = tex(woodTexture(512), 2);
    const metal = tex(metalTexture(256), 2);

    this.mat = {
      concrete: new THREE.MeshStandardMaterial({ map: con, roughness: 0.94, metalness: 0.04 }),
      concreteDark: new THREE.MeshStandardMaterial({ color: 0x5d5b56, map: con, roughness: 0.95 }),
      brick: new THREE.MeshStandardMaterial({ map: brick, roughness: 0.92, metalness: 0.02 }),
      brickDark: new THREE.MeshStandardMaterial({ color: 0x7a665e, map: brick, roughness: 0.95 }),
      asphalt: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.86, metalness: 0.08 }),
      wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.85 }),
      metal: new THREE.MeshStandardMaterial({ map: metal, color: 0x9aa0a6, roughness: 0.55, metalness: 0.65 }),
      metalRust: new THREE.MeshStandardMaterial({ map: metal, color: 0xb08a6e, roughness: 0.72, metalness: 0.35 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.9, metalness: 0.2 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1b2a2c, roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.55 }),
      emissive: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb95e, emissiveIntensity: 2.2 }),
      bulb: new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
    };
  }

  _buildSky() {
    // night sky gradient dome
    const [c, ctx] = makeCanvas(256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#05070d');
    g.addColorStop(0.42, '#111a26');
    g.addColorStop(0.62, '#25271f');
    g.addColorStop(0.78, '#3a3226');
    g.addColorStop(1, '#141310');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    // stars
    for (let i = 0; i < 300; i++) {
      const a = Math.random() * 0.7;
      ctx.fillStyle = `rgba(200,215,255,${a})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 120, 1, 1);
    }
    // moon glow
    const mg = ctx.createRadialGradient(190, 54, 2, 190, 54, 60);
    mg.addColorStop(0, 'rgba(220,230,255,0.85)');
    mg.addColorStop(0.15, 'rgba(210,225,255,0.35)');
    mg.addColorStop(1, 'rgba(180,200,255,0)');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(190, 54, 60, 0, Math.PI * 2); ctx.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(400, 32, 24),
      new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false })
    );
    this.scene.add(sky);
    this.scene.fog = new THREE.FogExp2(0x11151a, 0.0165);
    this.scene.background = new THREE.Color(0x080a0d);
  }

  _buildLights(renderer) {
    const hemi = new THREE.HemisphereLight(0x64789a, 0x1d1a14, 0.95);
    this.scene.add(hemi);
    this.hemi = hemi;

    const moon = new THREE.DirectionalLight(0xc2d4f0, 1.15);
    moon.position.set(-45, 60, 30);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    const d = 55;
    moon.shadow.camera.left = -d; moon.shadow.camera.right = d;
    moon.shadow.camera.top = d; moon.shadow.camera.bottom = -d;
    moon.shadow.camera.near = 1; moon.shadow.camera.far = 180;
    moon.shadow.bias = -0.0012;
    moon.shadow.normalBias = 0.03;
    this.scene.add(moon);
    this.moon = moon;

    const amb = new THREE.AmbientLight(0x3d4a63, 0.55);
    this.scene.add(amb);
    this.amb = amb;
  }

  // Applied by Game.applyQuality(): shadows, fog, light counts, textures.
  setQuality(preset) {
    const shadows = !!preset.shadows;
    if (this.moon) {
      this.moon.castShadow = shadows;
      const size = preset.shadowMapSize || 1024;
      if (this.moon.shadow.mapSize.x !== size) {
        this.moon.shadow.mapSize.set(size, size);
        if (this.moon.shadow.map) {
          this.moon.shadow.map.dispose();
          this.moon.shadow.map = null;
        }
      }
      this.moon.shadow.needsUpdate = true;
    }
    if (this.scene.fog) this.scene.fog.density = preset.fog || 0.0165;
    if (this.hemi) this.hemi.intensity = 0.95 + (preset.pointLightScale ? 0.1 : 0.6);
    if (this.amb) this.amb.intensity = 0.55 + (preset.pointLightScale ? 0 : 0.35);

    // point lights (street lamps + burning barrel) are the main fill light here
    const scale = preset.pointLightScale === undefined ? 1 : preset.pointLightScale;
    const maxLamps = preset.lamps === undefined ? this.lampLights.length : preset.lamps;
    if (this.extraLights) {
      this.extraLights.forEach((e, i) => {
        const on = maxLamps > this.lampLights.length + i && scale > 0.01;
        e.light.visible = on;
        e.light.intensity = on ? e.base * scale : 0;
      });
    }
    this.lampLights.forEach((l, i) => {
      const on = i < maxLamps && scale > 0.01;
      l.light.visible = on;
      l.bulb.visible = on;
      l.bulb.material = on ? (this.mat.emissive) : this.mat.bulb;
      l.light.intensity = on ? l.base * scale : 0;
    });
    if (this.fireLight) {
      this.fireLight.visible = scale > 0.01;
      this.fireIntensityMod = scale > 0.01 ? scale : 0;
    }
    // texture filtering quality
    const aniso = preset.anisotropy || 4;
    this.scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const maps = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of maps) {
        for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap']) {
          const t = m && m[key];
          if (t && t.anisotropy !== undefined) t.anisotropy = aniso;
        }
        m.needsUpdate = true;
      }
    });
  }

  _addBox(w, h, d, x, y, z, mat, opts = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (opts.ry) m.rotation.y = opts.ry;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = true;
    if (mat.map) {
      const mm = mat.clone();
      mm.map = mat.map.clone();
      mm.map.repeat.set(Math.max(0.5, w / 4), Math.max(0.5, h / 4));
      mm.map.needsUpdate = true;
      m.material = mm;
    }
    this.scene.add(m);
    this.hitMeshes.push(m);
    if (opts.collide !== false) this.addCollider(x, y, z, w, h, d, opts.ry || 0);
    if (opts.decor) { this.hitMeshes.pop(); }
    return m;
  }

  addCollider(x, y, z, w, h, d, ry = 0) {
    if (ry && Math.abs(Math.sin(ry)) > 0.1) {
      const hw = Math.abs(w * Math.cos(ry)) / 2 + Math.abs(d * Math.sin(ry)) / 2;
      const hd = Math.abs(w * Math.sin(ry)) / 2 + Math.abs(d * Math.cos(ry)) / 2;
      w = hw * 2; d = hd * 2;
    }
    this.colliders.push({
      min: new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
      max: new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2),
    });
  }

  _buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(300, 300, 1, 1), this.mat.asphalt);
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    this.scene.add(g);
    this.hitMeshes.push(g);
    this.ground = g;
  }

  _buildArena() {
    const S = this.worldSize;
    // perimeter fence walls (concrete)
    const t = 0.6, h = 6;
    this._addBox(S * 2, h, t, 0, h / 2, -S, this.mat.concrete);
    this._addBox(S * 2, h, t, 0, h / 2, S, this.mat.concrete);
    this._addBox(t, h, S * 2, -S, h / 2, 0, this.mat.concrete);
    this._addBox(t, h, S * 2, S, h / 2, 0, this.mat.concrete);
    // razor wire suggestion on top
    for (let i = 0; i < 4; i++) {
      const side = i;
      const mat = this.mat.metalRust;
      if (side < 2) {
        const z = side === 0 ? -S : S;
        this._addBox(S * 2, 0.12, 0.12, 0, h + 0.2, z, mat, { collide: false, cast: false });
      } else {
        const x = side === 2 ? -S : S;
        this._addBox(0.12, 0.12, S * 2, x, h + 0.2, 0, mat, { collide: false, cast: false });
      }
    }
  }

  // A building: 4 walls with a door gap, floor optional, roof slab.
  _building(cx, cz, w, d, opts = {}) {
    const h = opts.height || 4.2;
    const wallT = 0.4;
    const doorW = 2.4;
    const mat = opts.mat || this.mat.brick;
    const roofMat = opts.roofMat || this.mat.roof;

    const addWall = (x, z, ww, dd, ry = 0) => {
      const m = this._addBox(ww, h, dd, x, h / 2, z, mat, { ry });
      return m;
    };
    // front/back walls along X with a doorway in the middle of the front
    if (opts.doorSide === 'front' || opts.doorSide === undefined) {
      const side = (w - doorW) / 2;
      addWall(cx - (doorW / 2 + side / 2), cz + d / 2, side, wallT);
      addWall(cx + (doorW / 2 + side / 2), cz + d / 2, side, wallT);
      // door lintel
      this._addBox(doorW, 1.1, wallT, cx, h - 0.55, cz + d / 2, mat, { cast: true });
      this.addCollider(cx, h - 0.55 + 0.0, cz + d / 2, doorW, 1.1, wallT);
    } else {
      addWall(cx, cz + d / 2, w, wallT);
    }
    addWall(cx, cz - d / 2, w, wallT);
    addWall(cx - w / 2, cz, wallT, d);
    addWall(cx + w / 2, cz, wallT, d);

    // windows (fake, on side walls) - dark glass panels
    for (let i = 0; i < 3; i++) {
      const zz = cz - d / 2 + (d / 4) * (i + 0.5);
      this._addBox(0.12, 1.3, 1.5, cx - w / 2 + 0.1, 2.4, zz, this.mat.glass, { collide: false, cast: false });
      this._addBox(0.12, 1.3, 1.5, cx + w / 2 - 0.1, 2.4, zz, this.mat.glass, { collide: false, cast: false });
    }

    // roof
    const roof = this._addBox(w + 0.8, 0.35, d + 0.8, cx, h + 0.17, cz, roofMat, { collide: true });
    // simple roof trim
    this._addBox(w + 0.9, 0.14, 0.5, cx, h + 0.4, cz + d / 2 + 0.2, this.mat.concreteDark, { collide: false });

    // interior floor (slightly raised)
    if (opts.floor !== false) {
      this._addBox(w - 0.6, 0.12, d - 0.6, cx, 0.06, cz, opts.floorMat || this.mat.wood, { collide: false, cast: false });
    }

    this.buildings = this.buildings || [];
    this.buildings.push({ x: cx, z: cz, w, d, h });
    return { x: cx, z: cz, w, d, h };
  }

  _buildBuildings() {
    // Warehouse (large, open interior)
    this._building(-22, -18, 18, 13, { height: 6.2, mat: this.mat.concrete, doorSide: 'front', floorMat: this.mat.concreteDark });
    // interior clutter: crates, shelves
    for (let i = 0; i < 5; i++) {
      const x = -30 + Math.random() * 16, z = -24 + Math.random() * 12;
      const s = 0.9 + Math.random() * 0.6;
      this._addBox(s, s, s, x, s / 2 + 0.12, z, this.mat.wood, { ry: Math.random() });
    }
    this._addBox(6, 2.1, 1.2, -22, 1.05, -22.5, this.mat.wood);
    // warehouse internal pillars
    this._addBox(0.5, 6.2, 0.5, -26, 3.1, -18, this.mat.concrete);
    this._addBox(0.5, 6.2, 0.5, -18, 3.1, -18, this.mat.concrete);

    // Small house
    const hb = this._building(20, -12, 11, 9, { height: 3.6, mat: this.mat.brick, floorMat: this.mat.wood });
    // interior furniture
    this._addBox(2.4, 0.75, 1.1, 20, 0.5, -13.5, this.mat.wood);
    this._addBox(1.0, 0.5, 0.9, 22, 0.35, -10.5, this.mat.wood);
    this._addBox(2.0, 2.1, 0.7, 17, 1.15, -12, this.mat.wood);

    // Gas station canopy (open, pillars)
    this._addBox(12, 0.5, 8, 22, 4.6, 18, this.mat.metal, { collide: true });
    for (const [px, pz] of [[17, 15], [27, 15], [17, 21], [27, 21]]) {
      this._addBox(0.5, 4.4, 0.5, px, 2.2, pz, this.mat.metal);
    }
    // fuel pumps
    this._addBox(1.1, 1.8, 0.7, 20, 0.9, 18, this.mat.metalRust);
    this._addBox(1.1, 1.8, 0.7, 24, 0.9, 18, this.mat.metalRust);
    // shop attached
    this._building(40, 20, 12, 10, { height: 3.4, mat: this.mat.concrete, floorMat: this.mat.concreteDark });

    // Ruined two-story block in the middle-left
    this._building(-8, 22, 14, 10, { height: 7.5, mat: this.mat.brickDark, floorMat: this.mat.concreteDark });
    // balcony/stairs suggestion
    this._addBox(4, 0.3, 3, -8, 3.8, 26, this.mat.concreteDark);

    // Container stacks (right side) - use small buildings as blocks
    this._addBox(6, 2.6, 2.6, 34, 1.3, -30, new THREE.MeshStandardMaterial({ color: 0x6b3a2c, roughness: 0.85, metalness: 0.25 }));
    this._addBox(6, 2.6, 2.6, 34, 3.9, -30, new THREE.MeshStandardMaterial({ color: 0x2f4a52, roughness: 0.85, metalness: 0.25 }));
    this._addBox(6, 2.6, 2.6, 34, 1.3, -26.6, new THREE.MeshStandardMaterial({ color: 0x33463a, roughness: 0.85, metalness: 0.25 }));

    // Low walls for cover
    const coverSpots = [
      [0, 4, 6, 1.1, 0.6], [12, -2, 4, 1.0, 2.4], [-12, 6, 5, 1.2, 0.6],
      [6, 30, 7, 1.0, 1.2], [-30, 6, 4, 1.1, 3.0], [30, -8, 5, 1.2, 0.2],
      [-4, -8, 3, 1.0, 1.0], [16, 6, 3, 1.0, 0.9],
    ];
    for (const [x, z, w, h, ry] of coverSpots) {
      this._addBox(w, h, 0.5, x, h / 2, z, this.mat.concreteDark, { ry });
    }
  }

  _buildProps() {
    // street lamps
    const lampSpots = [[-6, 0], [26, 6], [-28, 14], [8, -30], [36, -4]];
    for (const [x, z] of lampSpots) {
      this._addBox(0.22, 6, 0.22, x, 3, z, this.mat.metal);
      const arm = this._addBox(1.4, 0.16, 0.16, x + 0.6, 5.9, z, this.mat.metal, { collide: false });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), this.mat.emissive);
      bulb.position.set(x + 1.2, 5.75, z);
      this.scene.add(bulb);
      const light = new THREE.PointLight(0xffc27a, 16, 22, 2);
      light.position.set(x + 1.2, 5.6, z);
      light.castShadow = false;
      this.scene.add(light);
      this.lampLights.push({ light, bulb, base: 16, flicker: Math.random() * 10, dead: Math.random() < 0.25 });

      // light pool on the ground (fake, cheap)
      const [pc, pctx] = makeCanvas(128);
      const rg = pctx.createRadialGradient(64, 64, 2, 64, 64, 64);
      rg.addColorStop(0, 'rgba(255,190,110,0.35)');
      rg.addColorStop(1, 'rgba(255,170,90,0)');
      pctx.fillStyle = rg; pctx.fillRect(0, 0, 128, 128);
      const pt = new THREE.CanvasTexture(pc);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), new THREE.MeshBasicMaterial({ map: pt, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x + 1.2, 0.03, z);
      this.scene.add(pool);
    }

    // burning barrel (warm light + glow)
    this._addBox(0.8, 1.1, 0.8, -12.5, 0.55, -6, this.mat.metalRust);
    const fireLight = new THREE.PointLight(0xff7420, 9, 9, 2);
    fireLight.position.set(-12.5, 1.6, -6);
    this.scene.add(fireLight);
    this.fireLight = fireLight;
    this.extraLights = [];
    for (const [x, z, col] of [[-24, -24, 0x88bbff], [22, -34, 0xffb070], [34, 18, 0x9fd0ff], [-36, 26, 0xffa860]]) {
      const l = new THREE.PointLight(col, 0, 16, 2);
      l.position.set(x, 3.2, z);
      l.visible = false;
      this.scene.add(l);
      this.extraLights.push({ light: l, base: 6.5 });
    }

    // scattered crates & barrels for cover
    const scatter = [
      [3, -6], [-15, -2], [10, 10], [-20, 12], [28, 2], [18, -20],
      [-34, -6], [12, 24], [-2, 32], [30, 32], [-18, 32], [40, 0],
    ];
    for (const [x, z] of scatter) {
      const s = 0.8 + Math.random() * 0.7;
      if (Math.random() < 0.55) {
        this._addBox(s, s, s, x, s / 2, z, this.mat.wood, { ry: Math.random() * 0.6 });
      } else {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 12), this.mat.metalRust);
        b.position.set(x, 0.55, z);
        b.castShadow = true; b.receiveShadow = true;
        this.scene.add(b);
        this.hitMeshes.push(b);
        this.addCollider(x, 0.55, z, 0.84, 1.1, 0.84);
      }
    }

    // dead trees
    for (const [x, z] of [[-40, 20], [44, 36], [-44, -30], [24, 44], [-10, -40]]) {
      this._deadTree(x, z);
    }

    // wire pole & hanging cables (visual)
    for (const [x, z] of [[-12, -32], [30, -38]]) {
      this._addBox(0.25, 8, 0.25, x, 4, z, this.mat.wood);
      this._addBox(2.4, 0.14, 0.14, x, 7.4, z, this.mat.wood, { collide: false });
    }

    // debris patches (flat decals)
    for (let i = 0; i < 14; i++) {
      const [dc, dctx] = makeCanvas(64);
      noiseFill(dctx, 64, [40, 38, 34], 20, 1);
      dctx.globalCompositeOperation = 'destination-in';
      const rg = dctx.createRadialGradient(32, 32, 2, 32, 32, 32);
      rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = rg; dctx.fillRect(0, 0, 64, 64);
      const dt = new THREE.CanvasTexture(dc);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2 + Math.random() * 5, 2 + Math.random() * 5),
        new THREE.MeshStandardMaterial({ map: dt, transparent: true, roughness: 1, depthWrite: false }));
      p.rotation.x = -Math.PI / 2;
      p.rotation.z = Math.random() * Math.PI * 2;
      p.position.set((Math.random() - 0.5) * 100, 0.02, (Math.random() - 0.5) * 100);
      p.receiveShadow = true;
      this.scene.add(p);
    }
  }

  _deadTree(x, z) {
    const group = new THREE.Group();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2b241c, roughness: 0.95 });
    const h = 3 + Math.random() * 2.5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.3, h, 7), trunkMat);
    trunk.position.y = h / 2;
    trunk.castShadow = true;
    group.add(trunk);
    for (let i = 0; i < 5; i++) {
      const bl = 1 + Math.random() * 1.6;
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.1, bl, 5), trunkMat);
      br.position.set(0, h * (0.55 + Math.random() * 0.4), 0);
      br.rotation.z = (Math.random() - 0.5) * 2;
      br.rotation.x = (Math.random() - 0.5) * 2;
      br.translateY(bl / 2);
      br.castShadow = true;
      group.add(br);
    }
    group.position.set(x, 0, z);
    this.scene.add(group);
    this.addCollider(x, 1.5, z, 0.7, 3, 0.7);
  }

  _setupSpawns() {
    const S = this.worldSize;
    // spawn ring just inside walls
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = S - 6 - Math.random() * 4;
      this.spawnPoints.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    // interior spawns
    this.spawnPoints.push(new THREE.Vector3(-22, 0, -18));
    this.spawnPoints.push(new THREE.Vector3(20, 0, -12));
    this.spawnPoints.push(new THREE.Vector3(22, 0, 18));
    this.spawnPoints.push(new THREE.Vector3(-8, 0, 22));
    this.spawnPoints.push(new THREE.Vector3(40, 0, 20));

    // player pickup anchors (spread around map)
    this.pickupAnchors = [
      new THREE.Vector3(0, 0, 10), new THREE.Vector3(-18, 0, -6),
      new THREE.Vector3(14, 0, 8), new THREE.Vector3(-22, 0, -18),
      new THREE.Vector3(22, 0, 18), new THREE.Vector3(-6, 0, 30),
      new THREE.Vector3(34, 0, -14), new THREE.Vector3(-34, 0, 14),
    ];
  }

  // collision helpers -------------------------------------------------------
  pointBlocked(x, z, radius = 0.4, y = 1.0) {
    for (const b of this.colliders) {
      if (y + 0.9 < b.min.y || y - 0.9 > b.max.y) continue;
      if (x + radius > b.min.x && x - radius < b.max.x && z + radius > b.min.z && z - radius < b.max.z) return true;
    }
    return false;
  }

  // circle-vs-AABB slide resolution used for player & zombies
  resolveCircle(pos, radius) {
    for (const b of this.colliders) {
      if (pos.y + 0.9 < b.min.y || pos.y - 0.5 > b.max.y) continue;
      const cx = Math.max(b.min.x, Math.min(pos.x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(pos.z, b.max.z));
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        const d = Math.sqrt(d2) || 0.0001;
        const push = radius - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      }
    }
    const lim = this.worldSize - 1.5;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));
  }

  // Vertical ray used for bullets/ground checks is handled by raycaster on hitMeshes
  raycast(raycaster) {
    return raycaster.intersectObjects(this.hitMeshes, false);
  }

  update(dt, t, firePos) {
    for (const l of this.lampLights) {
      if (l.dead) {
        const f = Math.sin(t * 21 + l.flicker) * Math.sin(t * 7.3 + l.flicker * 2);
        l.light.intensity = f > 0.55 ? l.base * (0.6 + Math.random() * 0.4) : 0;
        if (l.light.visible) l.bulb.material = l.light.intensity > 1 ? this.mat.emissive : this.mat.bulb;
      } else {
        l.light.intensity = l.base * (0.94 + Math.sin(t * 3 + l.flicker) * 0.06);
      }
    }
    if (this.fireLight && this.fireLight.visible) {
      const k = this.fireIntensityMod === undefined ? 1 : this.fireIntensityMod;
      this.fireLight.intensity = (7 + Math.sin(t * 12) * 2 + Math.random() * 2) * k;
    }
  }
}
