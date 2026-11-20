// Sons synthétisés (WebAudio) : aucun fichier audio externe
export class Sound {
  constructor() { this.ctx = null; this.vol = 0.7; this.lx = 0; this.lz = 0; this.lyaw = 0; this.noiseBuf = null; this.bombT = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext; this.ctx = new C();
      this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
      const n = this.ctx.sampleRate; this.noiseBuf = this.ctx.createBuffer(1, n, n); const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  listener(x, z, yaw) { this.lx = x; this.lz = z; this.lyaw = yaw; }
  // gain et panoramique selon la position de la source
  spat(x, z) {
    if (x === undefined) return { g: 1, p: 0 };
    const dx = x - this.lx, dz = z - this.lz, d = Math.hypot(dx, dz);
    const ang = Math.atan2(dx, -dz) + this.lyaw; // droite positive
    const rel = Math.atan2(Math.sin(ang), Math.cos(ang));
    return { g: Math.max(0, 1 / (1 + d * d * 0.012)) * (d > 90 ? 0 : 1), p: Math.max(-1, Math.min(1, Math.sin(rel))) };
  }
  out(sp) {
    const g = this.ctx.createGain(); g.gain.value = sp.g;
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = sp.p; g.connect(p); p.connect(this.master); } else g.connect(this.master);
    return g;
  }
  noise(dur, f0, f1, vol, type = 'bandpass', q = 1, at = 0, sp) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at; sp = sp || { g: 1, p: 0 };
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out(sp)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(freq, dur, vol, type = 'sine', at = 0, f1, sp) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at; sp = sp || { g: 1, p: 0 };
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(this.out(sp)); o.start(t); o.stop(t + dur + 0.05);
  }
  shot(w, x, z, own) {
    if (!this.ctx) return; const sp = own ? { g: 1, p: 0 } : this.spat(x, z); if (sp.g < 0.01) return; const v = 0.5 * sp.g;
    const k = { px9: [0.16, 1800, 0.7], ar4: [0.2, 1500, 0.9], sm9: [0.13, 2200, 0.7], pm12: [0.38, 800, 1.1], lx7: [0.45, 1000, 1.2] }[w] || [0.15, 1500, 0.8];
    this.noise(k[0], k[1] * 2.2, k[1] * 0.25, v * k[2], 'bandpass', 0.8, 0, sp);
    this.noise(k[0] * 1.6, 300, 60, v * k[2] * 0.9, 'lowpass', 1, 0, sp);
    this.tone(120, 0.12, v * 0.5, 'sine', 0, 40, sp);
    if (w === 'lx7' || w === 'pm12') this.noise(0.5, 600, 80, v * 0.3, 'lowpass', 1, 0.05, sp); // réverbération
  }
  hit(head) { this.tone(head ? 1900 : 1100, 0.06, 0.25, 'square'); if (head) this.tone(2600, 0.09, 0.2, 'square', 0.05); }
  hurt() { this.noise(0.18, 400, 100, 0.5, 'lowpass'); this.tone(90, 0.2, 0.3, 'sawtooth', 0, 50); }
  step(x, z, vol = 1) { const sp = this.spat(x, z); if (sp.g < 0.02) return; this.noise(0.07, 300, 120, 0.18 * vol * sp.g, 'lowpass', 1, 0, sp); }
  reload(x, z) { const sp = this.spat(x, z); this.tone(900, 0.04, 0.12 * sp.g, 'square', 0, 500, sp); this.tone(600, 0.05, 0.12 * sp.g, 'square', 0.5, 800, sp); this.noise(0.05, 2500, 1500, 0.1 * sp.g, 'bandpass', 2, 0.9, sp); }
  explosion(x, z, big) { const sp = x === undefined ? { g: 1, p: 0 } : this.spat(x, z); const g = Math.min(1, sp.g * 2.5); this.noise(big ? 1.6 : 1.0, 900, 40, 1.2 * g, 'lowpass', 1, 0, sp); this.tone(60, 0.8, 0.9 * g, 'sine', 0, 25, sp); this.noise(0.5, 3000, 200, 0.5 * g, 'bandpass', 0.7, 0, sp); }
  breach() { this.noise(0.12, 3000, 800, 0.4, 'bandpass', 3); }
  crash(x, z) { const sp = this.spat(x, z); this.noise(0.5, 700, 100, 0.8 * sp.g, 'lowpass', 1, 0, sp); this.noise(0.25, 2400, 500, 0.4 * sp.g, 'bandpass', 1, 0, sp); }
  door(x, z) { const sp = this.spat(x, z); this.noise(0.12, 400, 200, 0.3 * sp.g, 'lowpass', 1, 0, sp); this.tone(140, 0.1, 0.2 * sp.g, 'sine', 0, 80, sp); }
  beep(f = 1000, d = 0.08, v = 0.18) { this.tone(f, d, v, 'square'); }
  bomb(rate) { this.tone(1500, 0.07, 0.2, 'square'); }
  flashBang() { this.tone(3200, 1.6, 0.35, 'sine', 0, 2800); this.noise(0.3, 6000, 1000, 0.8, 'highpass'); }
  smokePop(x, z) { const sp = this.spat(x, z); this.noise(0.5, 800, 300, 0.4 * sp.g, 'lowpass', 1, 0, sp); }
  ui() { this.tone(660, 0.06, 0.15, 'triangle'); this.tone(990, 0.08, 0.15, 'triangle', 0.06); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 0.2, 'triangle', i * 0.12)); }
  lose() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.35, 0.2, 'sawtooth', i * 0.18)); }
  go() { this.tone(880, 0.12, 0.25, 'square'); this.tone(1320, 0.2, 0.25, 'square', 0.12); }
  heal() { this.tone(500, 0.2, 0.2, 'sine', 0, 900); }
  melee() { this.noise(0.12, 800, 300, 0.3, 'bandpass'); }
  sonar() { this.tone(300, 0.6, 0.25, 'sine', 0, 1200); }
}
