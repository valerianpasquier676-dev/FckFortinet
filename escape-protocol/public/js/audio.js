// Audio 100% procédural (Web Audio) : ambiance, pas, cœur qui bat, sons 3D des ennemis, enceinte leurre...
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.hums = new Map(); this.decoys = new Map(); this.beatT = 0; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(this.ctx.destination);
    this.comp = this.ctx.createDynamicsCompressor(); this.comp.connect(this.master);
    this.bus = this.ctx.createGain(); this.bus.connect(this.comp);
    // bruit blanc réutilisable
    const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.startAmbient();
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; }

  // --------------------------------------------------------------- briques de base
  tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, dest = null, when = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.bus); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, freq = 1200, vol = 0.2, type = 'bandpass', q = 1, dest = null, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.bus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  panner(x, y, z, ref = 3, max = 60) {
    const p = this.ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.maxDistance = max; p.rolloffFactor = 1.6;
    this._setPos(p, x, y, z); p.connect(this.bus); return p;
  }
  _setPos(p, x, y, z) { if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); }

  setListener(pos, yaw) {
    if (!this.ctx) return; const l = this.ctx.listener;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // --------------------------------------------------------------- ambiance
  startAmbient() {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = 0.07; g.connect(this.bus);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.connect(g);
    [43, 43.7, 64.5].forEach((f, i) => { const o = c.createOscillator(); o.type = i === 2 ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); });
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 90; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    // grincements lointains aléatoires
    const creak = () => {
      if (this.ctx && !this.muted) {
        const p = this.panner((Math.random() - 0.5) * 80, 2, (Math.random() - 0.5) * 80, 6, 100);
        this.noise(rnd(0.5, 1.6), rnd(300, 900), 0.12, 'bandpass', 8, p, 0, rnd(150, 500));
        if (Math.random() < 0.4) this.tone(rnd(60, 120), 1.2, 'sine', 0.08, rnd(40, 70), p);
      }
      setTimeout(creak, 7000 + Math.random() * 14000);
    };
    setTimeout(creak, 5000);
  }

  // --------------------------------------------------------------- événements joueur
  footstep(run, crouch) {
    if (crouch) { this.noise(0.05, 500, 0.03, 'lowpass', 1); return; }
    this.noise(0.09, run ? 900 : 650, run ? 0.14 : 0.08, 'lowpass', 0.8);
    this.tone(run ? 95 : 75, 0.08, 'sine', run ? 0.1 : 0.06, 45);
  }
  stepAt(x, z, run) {
    if (!this.ctx) return; const p = this.panner(x, 0.1, z, 3, 50);
    this.noise(0.09, run ? 900 : 650, run ? 0.2 : 0.12, 'lowpass', 0.8, p); this.tone(run ? 95 : 75, 0.08, 'sine', run ? 0.14 : 0.09, 45, p);
  }
  heartbeat(intensity) {
    const v = 0.1 + intensity * 0.3;
    this.tone(55, 0.14, 'sine', v, 38); this.tone(48, 0.18, 'sine', v * 0.8, 34, null, 0.16);
  }
  click(on) { this.tone(on ? 1400 : 900, 0.04, 'square', 0.05); this.noise(0.03, 3000, 0.05, 'highpass'); }
  pickup() { this.tone(660, 0.1, 'triangle', 0.14); this.tone(990, 0.14, 'triangle', 0.14, null, null, 0.08); }
  lootPick() { this.tone(300, 0.1, 'triangle', 0.14, 500); this.noise(0.12, 2200, 0.07, 'highpass'); }
  drop() { this.noise(0.14, 400, 0.18, 'lowpass'); this.tone(90, 0.15, 'sine', 0.15, 50); }
  deposit(n) { [880, 1175, 1568].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.12, null, null, i * 0.07)); this.noise(0.25, 7000, 0.06, 'highpass', 1, null, 0.12); }
  lever(x, z) { const p = x != null ? this.panner(x, 1, z, 5) : null; this.tone(110, 0.25, 'square', 0.14, 60, p); this.noise(0.2, 700, 0.18, 'bandpass', 2, p); this.tone(220, 0.6, 'sawtooth', 0.08, 180, p, 0.25); }
  alarm(x, z) { const p = this.panner(x, 2, z, 10, 120); for (let i = 0; i < 3; i++) this.tone(520, 0.28, 'sawtooth', 0.12, 760, p, i * 0.4); }
  exitOpen() { for (let i = 0; i < 5; i++) this.tone(220 * Math.pow(1.26, i), 0.5, 'sawtooth', 0.09, null, null, i * 0.09); this.noise(1.2, 300, 0.2, 'lowpass', 1, null, 0, 90); }
  hurt() { this.tone(180, 0.35, 'sawtooth', 0.28, 60); this.noise(0.35, 700, 0.3, 'lowpass'); this.tone(90, 0.5, 'sine', 0.3, 40); }
  scream() { this.tone(880, 0.7, 'sawtooth', 0.22, 1500); this.tone(920, 0.7, 'square', 0.12, 1700); this.noise(0.7, 2200, 0.3, 'bandpass', 3, null, 0, 4500); }
  death() { this.tone(200, 1.4, 'sawtooth', 0.25, 30); this.noise(1.2, 400, 0.3, 'lowpass', 1, null, 0, 80); }
  revive() { [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, null, null, i * 0.08)); }
  buy() { this.tone(520, 0.1, 'square', 0.08); this.tone(780, 0.14, 'square', 0.08, null, null, 0.08); }
  drink() { this.noise(0.5, 1400, 0.12, 'bandpass', 2, null, 0, 600); this.tone(300, 0.3, 'sine', 0.1, 600); }
  chat() { this.tone(1000, 0.06, 'sine', 0.06); }
  batteryLow() { this.tone(300, 0.12, 'square', 0.06); this.tone(300, 0.12, 'square', 0.06, null, null, 0.2); }

  shot(x, z) { const p = x != null ? this.panner(x, 1.4, z, 6, 90) : null; this.noise(0.12, 2500, 0.5, 'highpass', 1, p); this.tone(180, 0.14, 'square', 0.3, 40, p); this.noise(0.3, 600, 0.25, 'lowpass', 1, p, 0.02); }
  whoosh() { this.noise(0.25, 500, 0.12, 'bandpass', 1.5, null, 0, 2500); }
  stunSting(x, z) { const p = this.panner(x, 1.6, z, 6, 80); this.tone(900, 0.5, 'sine', 0.2, 300, p); this.tone(1350, 0.5, 'triangle', 0.1, 400, p); this.noise(0.15, 3000, 0.15, 'highpass', 1, p); }
  flashBang(x, z) { const p = this.panner(x, 1, z, 8, 90); this.noise(0.35, 4000, 0.6, 'highpass', 1, p); this.tone(2800, 1.6, 'sine', 0.12); }
  flashHit() { this.tone(3200, 2.2, 'sine', 0.1, 2800); }
  contract() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.13, null, null, i * 0.07)); }
  koSound(x, z) { const p = this.panner(x, 1.6, z, 6, 80); this.tone(400, 0.9, 'sawtooth', 0.25, 40, p); this.noise(0.6, 800, 0.3, 'lowpass', 1, p, 0, 100); }

  // --------------------------------------------------------------- sons 3D d'ennemis
  botStinger(x, z, kind) {
    if (!this.ctx) return;
    const p = this.panner(x, 1.6, z, 6, 90);
    if (kind === 'windup') { this.tone(120, 0.75, 'sawtooth', 0.35, 900, p); this.noise(0.75, 400, 0.3, 'bandpass', 3, p, 0, 3000); }
    else if (kind === 'charge') { this.noise(0.4, 1800, 0.35, 'bandpass', 2, p); this.tone(300, 0.5, 'square', 0.2, 120, p); }
    else if (kind === 'radio') { this.noise(0.15, 1800, 0.2, 'bandpass', 6, p); this.tone(1200, 0.08, 'square', 0.1, null, p, 0.05); this.tone(900, 0.1, 'square', 0.1, null, p, 0.16); }
    else { this.tone(700, 0.55, 'sawtooth', 0.28, 1400, p); this.tone(710, 0.55, 'square', 0.14, 1450, p); this.noise(0.5, 1800, 0.22, 'bandpass', 4, p, 0, 3500); }
  }
  bonk(x, z) { const p = this.panner(x, 1, z, 6, 80); this.noise(0.25, 250, 0.5, 'lowpass', 1, p); this.tone(70, 0.3, 'sine', 0.4, 30, p); }

  /** drone continu qui suit un ennemi (plus grave et plus fort en chasse). */
  hum(id, pitch) {
    if (!this.ctx || this.hums.has(id)) return this.hums.get(id);
    const c = this.ctx, p = this.panner(0, 1.6, 0, 4, 70);
    const g = c.createGain(); g.gain.value = 0; g.connect(p);
    const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter();
    o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = pitch; o2.frequency.value = pitch * 1.505;
    f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 6;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.9 + Math.random() * 0.5; lg.gain.value = 3; lfo.connect(lg); lg.connect(o1.frequency); lfo.start();
    o1.connect(f); o2.connect(f); f.connect(g); o1.start(); o2.start();
    const h = { p, g, f, o1, o2 }; this.hums.set(id, h); return h;
  }
  updateHum(id, x, z, vol, chase) {
    const h = this.hums.get(id); if (!h) return;
    this._setPos(h.p, x, 1.6, z);
    const t = this.ctx.currentTime;
    h.g.gain.setTargetAtTime(vol * (chase ? 0.2 : 0.09), t, 0.15);
    h.f.frequency.setTargetAtTime(chase ? 900 : 380, t, 0.2);
  }
  clearHums() { for (const h of this.hums.values()) { try { h.o1.stop(); h.o2.stop(); h.g.disconnect(); } catch {} } this.hums.clear(); }

  /** enceinte leurre : boucle disco 3D */
  decoy(id, x, z, dur) {
    if (!this.ctx) return;
    const p = this.panner(x, 0.5, z, 5, 70), c = this.ctx;
    const notes = [110, 110, 165, 110, 131, 110, 196, 165];
    let n = 0; const iv = setInterval(() => {
      const f = notes[n++ % notes.length];
      this.tone(f, 0.16, 'square', 0.14, f * 0.99, p); if (n % 2 === 0) this.noise(0.05, 6000, 0.12, 'highpass', 1, p); if (n % 4 === 1) this.tone(60, 0.18, 'sine', 0.3, 35, p);
    }, 260);
    setTimeout(() => clearInterval(iv), dur * 1000);
  }
}
const rnd = (a, b) => a + Math.random() * (b - a);
