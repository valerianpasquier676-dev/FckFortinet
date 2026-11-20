// Annecy Drive - sons synthétisés (WebAudio) : moteur, vent, pneus, klaxon, chocs. Aucun fichier audio.
const CYL = { polo: 4, z370: 6, mini: 3, megane: 4, rs7: 8 };
const TIMBRE = { polo: 0.55, z370: 0.9, mini: 0.5, megane: 0.45, rs7: 1.0 };   // agressivité

class Engine {
  constructor(ctx, out, carId) {
    this.ctx = ctx; this.cyl = CYL[carId] || 4; this.tim = TIMBRE[carId] || 0.6;
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.o3 = ctx.createOscillator(); this.o3.type = 'triangle';
    this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass'; this.f.Q.value = 1.2;
    this.shaper = ctx.createWaveShaper(); const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * (1.5 + this.tim * 2.2)); } this.shaper.curve = c;
    this.g1 = ctx.createGain(); this.g2 = ctx.createGain(); this.g3 = ctx.createGain(); this.master = ctx.createGain(); this.master.gain.value = 0;
    this.g1.gain.value = 0.5; this.g2.gain.value = 0.18; this.g3.gain.value = 0.5;
    this.o1.connect(this.g1); this.o2.connect(this.g2); this.o3.connect(this.g3);
    this.g1.connect(this.shaper); this.g2.connect(this.shaper); this.g3.connect(this.shaper);
    this.shaper.connect(this.f); this.f.connect(this.master); this.master.connect(out);
    this.o1.start(); this.o2.start(); this.o3.start();
  }
  update(rpm, throttle, vol) {
    const f0 = rpm / 60 * this.cyl / 2;            // fréquence d'allumage (4 temps)
    const t = this.ctx.currentTime;
    this.o1.frequency.setTargetAtTime(f0, t, 0.03); this.o2.frequency.setTargetAtTime(f0 * 0.5, t, 0.03); this.o3.frequency.setTargetAtTime(f0 * 2, t, 0.03);
    this.f.frequency.setTargetAtTime(350 + rpm * 0.45 + throttle * 1400 * (0.5 + this.tim), t, 0.05);
    this.master.gain.setTargetAtTime(vol * (0.10 + throttle * 0.16) * (0.6 + this.tim * 0.5), t, 0.05);
  }
  stop() { try { this.o1.stop(); this.o2.stop(); this.o3.stop(); } catch {} this.master.disconnect(); }
}

export class GameAudio {
  constructor() { this.ctx = null; this.volume = 0.7; this.remote = new Map(); this.carId = 'polo'; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC(); const ctx = this.ctx;
    this.out = ctx.createGain(); this.out.gain.value = this.volume; this.out.connect(ctx.destination);
    // bruit blanc (vent, pneus, chocs)
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const mkNoise = (type, freq, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.out); s.start(); return { s, f, g }; };
    this.wind = mkNoise('lowpass', 500, 0.5); this.tire = mkNoise('bandpass', 1600, 3.5); this.road = mkNoise('lowpass', 180, 0.7);
    this.setCar(this.carId);
  }
  setCar(id) { this.carId = id; if (!this.ctx) return; if (this.engine) this.engine.stop(); this.engine = new Engine(this.ctx, this.out, id); }
  setVolume(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  // état du joueur : rpm, throttle (0..1), vitesse (m/s), glissement (0..1), hors route (bool)
  update(rpm, throttle, speed, slip, offroad, paused) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (this.engine) this.engine.update(rpm, throttle, paused ? 0 : 1);
    this.wind.g.gain.setTargetAtTime(paused ? 0 : Math.min(0.5, (speed / 70) ** 2 * 0.5), t, 0.1); this.wind.f.frequency.setTargetAtTime(300 + speed * 18, t, 0.1);
    this.tire.g.gain.setTargetAtTime(paused ? 0 : slip * 0.22, t, 0.04); this.tire.f.frequency.setTargetAtTime(1100 + speed * 14, t, 0.1);
    this.road.g.gain.setTargetAtTime(paused ? 0 : Math.min(0.3, speed / 40 * (offroad ? 0.35 : 0.12)), t, 0.1);
  }
  horn(on) {
    if (!this.ctx) return;
    if (on && !this._horn) {
      const ctx = this.ctx, g = ctx.createGain(); g.gain.value = 0; g.connect(this.out);
      const o = [420, 520].map(f => { const x = ctx.createOscillator(); x.type = 'square'; x.frequency.value = f; const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 2200; x.connect(fl); fl.connect(g); x.start(); return x; });
      g.gain.setTargetAtTime(0.18, ctx.currentTime, 0.01); this._horn = { g, o };
    } else if (!on && this._horn) { const { g, o } = this._horn; g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03); setTimeout(() => { o.forEach(x => { try { x.stop(); } catch {} }); g.disconnect(); }, 200); this._horn = null; }
  }
  bump(strength) {
    if (!this.ctx) return; const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400 + strength * 800; const g = ctx.createGain(); g.gain.value = Math.min(0.9, strength * 0.9);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(0, Math.random()); g.gain.setTargetAtTime(0, ctx.currentTime + 0.02, 0.07); s.stop(ctx.currentTime + 0.4);
  }
  beep(freq = 880, dur = 0.12, vol = 0.15) {
    if (!this.ctx) return; const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = freq; g.gain.value = vol; o.connect(g); g.connect(this.out); o.start(); g.gain.setTargetAtTime(0, ctx.currentTime + dur * 0.6, dur * 0.2); o.stop(ctx.currentTime + dur + 0.1);
  }
  // voitures des autres joueurs proches : moteur simplifié (max 3)
  updateRemote(list) {
    if (!this.ctx) return; const keep = new Set();
    list.slice(0, 3).forEach(r => {
      keep.add(r.id); let e = this.remote.get(r.id);
      if (!e || e.carId !== r.car) { if (e) e.eng.stop(); e = { eng: new Engine(this.ctx, this.out, r.car), carId: r.car }; this.remote.set(r.id, e); }
      e.eng.update(r.rpm, 0.5, Math.max(0, 1 - r.dist / 120) * 0.8);
    });
    for (const [id, e] of this.remote) if (!keep.has(id)) { e.eng.stop(); this.remote.delete(id); }
  }
}
