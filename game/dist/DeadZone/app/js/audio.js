// Procedural audio engine (WebAudio). No external sound files needed.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.volume = 0.8;
    this._noise = null;
    this._musicTimer = 0;
    this._step = 0;
  }

  init() {
    if (this.ctx || this._failed) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      // No WebAudio at all (old runtime, blocked by policy, no audio device):
      // the game must keep working silently instead of failing to start.
      this._failed = true;
      console.warn('[audio] WebAudio is unavailable — running without sound');
      return;
    }
    try {
      this.ctx = new AC();
    } catch (e) {
      this._failed = true;
      this.ctx = null;
      console.warn('[audio] AudioContext failed to start — running without sound', e);
      return;
    }
    try {
      this._buildGraph();
    } catch (e) {
      console.warn('[audio] audio graph failed — running without sound', e);
      this.ctx = null;
      this._failed = true;
    }
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 20; comp.ratio.value = 6;
    comp.attack.value = 0.002; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.28;
    this.musicGain.connect(this.master);
    // pre-render noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = buf;
    this._startAmbience();
  }

  resume() {
    try { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { /* ignore */ }
  }

  get ready() { return !!this.ctx; }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  // Every public sound call is guarded: a dead audio device must not break gameplay.
  safe(fn) {
    if (!this.ctx) return;
    try { fn(); } catch (e) { /* sound is optional */ }
  }

  _noiseSrc() {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    s.loop = true;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    return s;
  }

  _env(node, t0, a, d, peak = 1) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    node.connect(g);
    return g;
  }

  _place(node, x, y, z, cam) {
    if (!cam) { node.connect(this.master); return; }
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 8; p.maxDistance = 90; p.rolloffFactor = 1.1;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    node.connect(p).connect(this.master);
  }

  // positional helpers -------------------------------------------------
  _spatial(gainNode, x, y, z, cam) {
    if (!cam) { gainNode.connect(this.master); return; }
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 6; p.maxDistance = 120; p.rolloffFactor = 1.15;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    gainNode.connect(p).connect(this.master);
  }

  gunshot(type = 'ar', cam = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const cfg = {
      ar:      { f: 150, dur: 0.22, lp: 5200, vol: 0.9, tone: 140 },
      lmg:     { f: 110, dur: 0.3,  lp: 4200, vol: 1.0, tone: 100 },
      marksman:{ f: 70,  dur: 0.5,  lp: 3400, vol: 1.05, tone: 62 },
    }[type] || { f: 150, dur: 0.22, lp: 5000, vol: 0.9, tone: 140 };

    // body: filtered noise burst
    const n = this._noiseSrc();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(cfg.lp, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + cfg.dur);
    bp.Q.value = 0.8;
    const ng = this.ctx.createGain();
    n.connect(bp).connect(ng);
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(cfg.vol, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + cfg.dur);
    this._spatial(ng, 0, 0, 0, null);
    n.start(t); n.stop(t + cfg.dur + 0.05);

    // crack
    const c = this._noiseSrc();
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 3200;
    const cg = this.ctx.createGain();
    c.connect(hp).connect(cg);
    cg.gain.setValueAtTime(0.5, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    cg.connect(this.master);
    c.start(t); c.stop(t + 0.08);

    // low thump
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(cfg.tone, t);
    o.frequency.exponentialRampToValueAtTime(cfg.tone * 0.4, t + 0.16);
    const og = this.ctx.createGain();
    o.connect(og);
    og.gain.setValueAtTime(0.55, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    og.connect(this.master);
    o.start(t); o.stop(t + 0.22);

    // tail reverb-ish
    const r = this._noiseSrc();
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400;
    const rg = this.ctx.createGain();
    r.connect(lp).connect(rg);
    rg.gain.setValueAtTime(0.0001, t + 0.02);
    rg.gain.linearRampToValueAtTime(0.18, t + 0.05);
    rg.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    rg.connect(this.master);
    r.start(t); r.stop(t + 0.8);
  }

  reload() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.28 + Math.random() * 0.05;
      const n = this._noiseSrc();
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1400; f.Q.value = 3;
      const g = this.ctx.createGain();
      n.connect(f).connect(g);
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.28, tt + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.09);
      g.connect(this.master);
      n.start(tt); n.stop(tt + 0.12);
    }
  }

  emptyClick() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 6;
    const g = this.ctx.createGain();
    n.connect(f).connect(g);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    g.connect(this.master);
    n.start(t); n.stop(t + 0.06);
  }

  _voice(wave, freq, t, dur, vol, type = 'lowpass', cut = 1800) {
    const o = this.ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq * (0.9 + Math.random() * 0.2), t);
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = cut; f.Q.value = 2;
    const g = this.ctx.createGain();
    o.connect(f).connect(g);
    return { o, g, f };
  }

  zombieGroan(x, y, z, aggressive = false, cam = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = (aggressive ? 95 : 70) + Math.random() * 40;
    const dur = 0.8 + Math.random() * 0.9;
    const out = this.ctx.createGain();
    out.gain.value = 0.85;
    const mix = this.ctx.createGain();

    const v1 = this._voice('sawtooth', base, t, dur, 1, 'bandpass', 380 + Math.random() * 300);
    const v2 = this._voice('square', base * 1.5, t, dur, 0.3, 'lowpass', 900);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5 + Math.random() * 5;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = base * 0.09;
    lfo.connect(lfoG); lfoG.connect(v1.o.frequency);

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'peaking'; formant.frequency.value = 700; formant.gain.value = 8; formant.Q.value = 3;

    for (const v of [v1, v2]) {
      v.g.gain.setValueAtTime(0.0001, t);
      v.g.gain.linearRampToValueAtTime(0.22, t + 0.12);
      v.g.gain.setValueAtTime(0.22, t + dur * 0.6);
      v.g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      v.o.connect(formant); v.o.start(t); v.o.stop(t + dur + 0.05);
      lfo.connect(v.o.frequency === v1.o.frequency ? lfoG : this.ctx.createGain());
    }
    // breath noise
    const breath = this._noiseSrc();
    const bf = this.ctx.createBiquadFilter();
    bf.type = 'bandpass'; bf.frequency.value = 520 + Math.random() * 400; bf.Q.value = 1.6;
    const bg = this.ctx.createGain();
    breath.connect(bf).connect(bg);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(0.14, t + 0.2);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    breath.start(t); breath.stop(t + dur + 0.05);

    formant.connect(mix); bg.connect(mix); mix.connect(out);
    out.gain.value = aggressive ? 1.1 : 0.65;
    this._spatial(out, x, y, z, cam);
    lfo.start(t); lfo.stop(t + dur);
  }

  zombieAttack(x, y, z, cam = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1600, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.35);
    f.Q.value = 2.5;
    const g = this.ctx.createGain();
    n.connect(f).connect(g);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    this._spatial(g, x, y, z, cam);
    n.start(t); n.stop(t + 0.45);
  }

  fleshHit() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 700;
    const g = this.ctx.createGain();
    n.connect(f).connect(g);
    g.gain.setValueAtTime(0.45, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    g.connect(this.master);
    n.start(t); n.stop(t + 0.15);
    const o = this.ctx.createOscillator();
    o.type = 'sine'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.1);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0.4, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.13);
  }

  headshot() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(400, t + 0.12);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.15);
  }

  playerHurt() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.36);
    const n = this._noiseSrc();
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 300; f.Q.value = 1;
    const ng = this.ctx.createGain(); ng.gain.setValueAtTime(0.3, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    n.connect(f).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.3);
  }

  footstep(wood = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = wood ? 420 : 260;
    const g = this.ctx.createGain();
    n.connect(f).connect(g);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    g.connect(this.master);
    n.start(t); n.stop(t + 0.13);
  }

  pickup() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [660, 990].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'square'; o.frequency.value = f;
      const g = this.ctx.createGain();
      o.connect(g).connect(this.master);
      const tt = t + i * 0.08;
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.14, tt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.16);
      o.start(tt); o.stop(tt + 0.18);
    });
  }

  waveStart() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(55, t);
    o.frequency.linearRampToValueAtTime(110, t + 0.6);
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 1.7);
    const o2 = this.ctx.createOscillator();
    o2.type = 'sine'; o2.frequency.value = 880;
    const g2 = this.ctx.createGain(); g2.gain.setValueAtTime(0.0001, t + 0.1); g2.gain.linearRampToValueAtTime(0.1, t + 0.15); g2.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o2.connect(g2).connect(this.master); o2.start(t); o2.stop(t + 1.2);
  }

  gameOver() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [220, 165, 110, 82].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f;
      const g = this.ctx.createGain();
      o.connect(g).connect(this.master);
      const tt = t + i * 0.32;
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.22, tt + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.6);
      o.start(tt); o.stop(tt + 0.62);
    });
  }

  // Ambient wind + distant drone
  _startAmbience() {
    const ctx = this.ctx;
    const n = this._noiseSrc();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 380;
    const g = ctx.createGain(); g.gain.value = 0.06;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 0.035;
    lfo.connect(lg).connect(g.gain);
    n.connect(f).connect(g).connect(this.master);
    n.start(); lfo.start();

    const drone = ctx.createOscillator();
    drone.type = 'sine'; drone.frequency.value = 42;
    const dg = ctx.createGain(); dg.gain.value = 0.03;
    drone.connect(dg).connect(this.master); drone.start();
    const drone2 = ctx.createOscillator();
    drone2.type = 'sine'; drone2.frequency.value = 63.2;
    const dg2 = ctx.createGain(); dg2.gain.value = 0.014;
    drone2.connect(dg2).connect(this.master); drone2.start();
  }

  // tension percussion pulse for combat, rate scales with wave
  heartbeat(intensity = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const off of [0, 0.18]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(58, t + off);
      o.frequency.exponentialRampToValueAtTime(30, t + off + 0.18);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + off);
      g.gain.linearRampToValueAtTime(0.35 * intensity, t + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.22);
      o.connect(g).connect(this.master);
      o.start(t + off); o.stop(t + off + 0.24);
    }
  }
}
