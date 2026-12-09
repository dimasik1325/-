// Graphics quality presets for DEAD ZONE.
// Every preset is a plain object; Game.applyQuality() pushes it into the
// renderer, the world lights/shadows, the effects pools and the monsters.
export const QUALITY_PRESETS = {
  potato: {
    key: 'potato', label: 'КАРТОШКА', short: 'КАРТОШКА',
    hint: 'максимальный FPS, минимум света',
    pixelRatio: 0.5, antialias: false, shadows: false, shadowMapSize: 512,
    shadowType: 'basic', anisotropy: 1, fog: 0.02, exposure: 1.75, resolutionScale: 0.7,
    pointLightScale: 0, lamps: 0, particles: 0.25, decals: 30, maxDecals: 24,
    bloom: false, textureRes: 256, motionBlur: false, adsZoom: true,
  },
  low: {
    key: 'low', label: 'НИЗКО', short: 'НИЗКО',
    hint: 'для слабых видеокарт и ноутбуков',
    pixelRatio: 0.7, antialias: false, shadows: false, shadowMapSize: 512,
    shadowType: 'basic', anisotropy: 2, fog: 0.018, exposure: 1.66, resolutionScale: 0.85,
    pointLightScale: 0.5, lamps: 3, particles: 0.45, decals: 40, maxDecals: 30,
    bloom: false, textureRes: 256, motionBlur: false, adsZoom: true,
  },
  medium: {
    key: 'medium', label: 'СРЕДНЕ', short: 'СРЕДНЕ',
    hint: 'сбалансированный вариант',
    pixelRatio: 0.9, antialias: true, shadows: true, shadowMapSize: 1024,
    shadowType: 'pcf', anisotropy: 4, fog: 0.017, exposure: 1.58, resolutionScale: 1.0,
    pointLightScale: 1, lamps: 5, particles: 0.7, decals: 60, maxDecals: 50,
    bloom: false, textureRes: 512, motionBlur: false, adsZoom: true,
  },
  high: {
    key: 'high', label: 'ВЫСОКО', short: 'ВЫСОКО',
    hint: 'рекомендуется',
    pixelRatio: 1.35, antialias: true, shadows: true, shadowMapSize: 2048,
    shadowType: 'pcfsoft', anisotropy: 8, fog: 0.0165, exposure: 1.52, resolutionScale: 1.0,
    pointLightScale: 1.15, lamps: 5, particles: 1, decals: 100, maxDecals: 90,
    bloom: false, textureRes: 512, motionBlur: false, adsZoom: true,
  },
  ultra: {
    key: 'ultra', label: 'УЛЬТРА', short: 'УЛЬТРА',
    hint: 'тени 4K, больше света и эффектов',
    pixelRatio: 1.75, antialias: true, shadows: true, shadowMapSize: 4096,
    shadowType: 'pcfsoft', anisotropy: 16, fog: 0.0155, exposure: 1.48, resolutionScale: 1.0,
    pointLightScale: 1.3, lamps: 7, particles: 1.35, decals: 160, maxDecals: 150,
    bloom: true, bloomStrength: 0.28, textureRes: 1024, motionBlur: false, adsZoom: true,
  },
  mega: {
    key: 'mega', label: 'МЕГА УЛЬТРА', short: 'МЕГА',
    hint: 'всё на максимум, +4 источника света',
    pixelRatio: 2.25, antialias: true, shadows: true, shadowMapSize: 4096,
    shadowType: 'pcfsoft', anisotropy: 16, fog: 0.0145, exposure: 1.44, resolutionScale: 1.0,
    pointLightScale: 1.5, lamps: 9, particles: 1.8, decals: 220, maxDecals: 200,
    bloom: true, bloomStrength: 0.42, textureRes: 1024, motionBlur: true, adsZoom: true,
  },
};

export const QUALITY_ORDER = ['potato', 'low', 'medium', 'high', 'ultra', 'mega'];

// Heuristic default for a first run: keep it playable even in a VM.
export function pickDefaultQuality() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
      || document.createElement('canvas').getContext('webgl');
    if (!gl) return 'potato';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const software = /swiftshader|basic render|llvmpipe|software|microsoft basic/i.test(name);
    if (software) return 'low';
    const memory = navigator.deviceMemory || 8;
    const cores = navigator.hardwareConcurrency || 8;
    if (cores <= 4 || memory <= 4) return 'medium';
    return 'high';
  } catch (e) {
    return 'medium';
  }
}

export function loadQualityKey() {
  try {
    const saved = localStorage.getItem('dz.quality');
    if (saved && QUALITY_PRESETS[saved]) return saved;
  } catch (e) { /* private mode */ }
  return pickDefaultQuality();
}

export function saveQualityKey(key) {
  try { localStorage.setItem('dz.quality', key); } catch (e) { /* ignore */ }
}
