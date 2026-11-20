// Sons synthétisés (WebAudio) : aucun fichier audio, tout est généré. Ambiance de vent/pluie + nappe musicale.
let ac = null, master = null, noiseBuf = null, muted = false, wind = null, rainG = null, padG = null;
const last = {};
let listener = { x: 0, z: 0 };

export function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain(); master.gain.value = muted ? 0 : 0.55; master.connect(ac.destination);
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; master.disconnect(); master.connect(comp); comp.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // vent
  const ws = ac.createBufferSource(); ws.buffer = noiseBuf; ws.loop = true;
  const wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 380; wf.Q.value = 0.7;
  wind = ac.createGain(); wind.gain.value = 0.05;
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.11; const lg = ac.createGain(); lg.gain.value = 0.035; lfo.connect(lg); lg.connect(wind.gain); lfo.start();
  ws.connect(wf); wf.connect(wind); wind.connect(master); ws.start();
  // pluie
  const rs = ac.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true;
  const rf = ac.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 2400;
  rainG = ac.createGain(); rainG.gain.value = 0; rs.connect(rf); rf.connect(rainG); rainG.connect(master); rs.start();
  // nappe musicale
  padG = ac.createGain(); padG.gain.value = 0.045; const pf = ac.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 700; padG.connect(pf); pf.connect(master);
  const chords = [[110, 164.8, 220, 261.6], [87.3, 130.8, 174.6, 220], [98, 146.8, 196, 246.9], [82.4, 123.5, 164.8, 207.7]];
  const oscs = [0, 1, 2, 3].map(() => { const o = ac.createOscillator(); o.type = 'sawtooth'; const g = ac.createGain(); g.gain.value = 0.25; o.connect(g); g.connect(padG); o.start(); return o; });
  let ci = 0;
  const next = () => { const c = chords[ci++ % chords.length]; oscs.forEach((o, i) => o.frequency.setTargetAtTime(c[i], ac.currentTime, 1.5)); };
  next(); setInterval(next, 9000);
}
export function setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.55, ac.currentTime, 0.05); }
export function isMuted() { return muted; }
export function setListener(x, z) { listener.x = x; listener.z = z; }
export function setWeather(w, night) {
  if (!ac) return;
  rainG.gain.setTargetAtTime(w === 1 ? 0.07 : 0, ac.currentTime, 1);
  wind.gain.setTargetAtTime(0.05 + (w ? 0.04 : 0) + night * 0.01, ac.currentTime, 1);
}
export function setTension(k) { if (padG && ac) padG.gain.setTargetAtTime(0.035 + 0.05 * k, ac.currentTime, 1.2); }

const vol = (x, z) => { if (x === undefined) return 1; const d = Math.hypot(x - listener.x, z - listener.z); return 1 / (1 + d / 22); };
function ok(name, gap) { const n = performance.now(); if (last[name] && n - last[name] < gap) return false; last[name] = n; return true; }
function noise(dur, type, f0, f1, g, q = 1, delay = 0) {
  const t = ac.currentTime + delay;
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const e = ac.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + Math.min(0.02, dur / 4)); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(e); e.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(type, f0, f1, dur, g, delay = 0) {
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const e = ac.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(e); e.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

const S = {
  bow(v) { tone('triangle', 520, 170, 0.16, 0.25 * v); noise(0.12, 'highpass', 3000, 1500, 0.12 * v); },
  volley(v) { for (let i = 0; i < 4; i++) { tone('triangle', 520 - i * 20, 170, 0.14, 0.14 * v, i * 0.025); noise(0.1, 'highpass', 3000, 1500, 0.07 * v, 1, i * 0.025); } },
  sword(v) { noise(0.2, 'bandpass', 700, 2600, 0.4 * v, 1.2); },
  whirl(v) { noise(0.5, 'bandpass', 500, 2000, 0.45 * v, 1.5); tone('sawtooth', 200, 400, 0.4, 0.06 * v); },
  hit(v) { noise(0.09, 'lowpass', 1500, 300, 0.4 * v); tone('sine', 160, 60, 0.1, 0.3 * v); },
  clang(v) { tone('square', 1700, 900, 0.14, 0.07 * v); noise(0.1, 'highpass', 4000, 3000, 0.12 * v); },
  hurt(v) { tone('sawtooth', 260, 90, 0.2, 0.18 * v); },
  boom(v, big) { noise(big ? 1.6 : 1.0, 'lowpass', 1100, 60, 0.9 * v); tone('sine', 85, 28, big ? 1.2 : 0.8, 0.8 * v); },
  catapult(v) { noise(0.5, 'bandpass', 200, 700, 0.5 * v, 3); tone('triangle', 90, 40, 0.35, 0.5 * v, 0.05); noise(0.2, 'highpass', 1200, 600, 0.2 * v, 1, 0.08); },
  bolt(v) { tone('sawtooth', 300, 90, 0.18, 0.2 * v); noise(0.2, 'bandpass', 1500, 500, 0.3 * v); },
  horn(v) { tone('sawtooth', 146.8, 146.8, 1.8, 0.14); tone('sawtooth', 220, 220, 1.8, 0.1); tone('sawtooth', 293.7, 293.7, 1.8, 0.08); noise(0.2, 'lowpass', 500, 300, 0.05); },
  bossHorn(v) { tone('sawtooth', 73.4, 61, 2.6, 0.25); tone('sawtooth', 110, 92, 2.6, 0.18); tone('square', 55, 50, 2.6, 0.1); },
  summon(v) { [392, 523, 659, 784].forEach((f, i) => tone('triangle', f, f, 0.3, 0.12, i * 0.07)); },
  coin(v) { tone('square', 1200, 1200, 0.07, 0.05); tone('square', 1800, 1800, 0.18, 0.05, 0.07); },
  click(v) { tone('square', 900, 700, 0.05, 0.05); },
  deny(v) { tone('square', 180, 120, 0.15, 0.08); },
  wall(v) { noise(1.3, 'lowpass', 600, 50, 0.9 * v); tone('sine', 55, 25, 1.0, 0.7 * v); noise(0.6, 'bandpass', 300, 100, 0.5 * v, 1, 0.1); },
  ram(v) { tone('sine', 70, 28, 0.5, 0.7 * v); noise(0.4, 'lowpass', 500, 80, 0.6 * v); },
  gallop(v) { tone('sine', 110, 60, 0.07, 0.12 * v); tone('sine', 100, 55, 0.07, 0.1 * v, 0.1); },
  heal(v) { [523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.5, 0.1, i * 0.09)); },
  ult(v) { noise(1.6, 'lowpass', 300, 1800, 0.5); tone('sawtooth', 70, 220, 1.6, 0.25); },
  die(v) { tone('sawtooth', 200, 50, 0.4, 0.12 * v); },
  defeat() { tone('sawtooth', 220, 40, 3, 0.3); tone('square', 110, 30, 3, 0.15); noise(2.5, 'lowpass', 800, 40, 0.5); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.4, 0.15, i * 0.12)); },
  repair(v) { noise(0.06, 'highpass', 2000, 1500, 0.2 * v); tone('square', 600, 400, 0.04, 0.05 * v); },
  kamecharge() { tone('sine', 120, 900, 0.9, 0.22); tone('sawtooth', 80, 400, 0.9, 0.08); noise(0.9, 'bandpass', 300, 3000, 0.25, 2); },
  kamebeam() { noise(2.2, 'bandpass', 500, 160, 0.7, 1.2); tone('sawtooth', 70, 60, 2.2, 0.3); tone('square', 140, 120, 2.2, 0.12); tone('sine', 45, 38, 2.2, 0.6); },
  ssj() { noise(1.2, 'lowpass', 200, 4000, 0.5); [220, 330, 440, 660].forEach((f, i) => tone('sawtooth', f, f * 1.5, 1.1, 0.12, i * 0.05)); tone('sine', 60, 30, 1.2, 0.7); },
  laser(v) { tone('sawtooth', 1800, 900, 0.22, 0.09 * v); noise(0.2, 'bandpass', 2500, 1200, 0.1 * v, 3); },
  step(v) { noise(0.05, 'lowpass', 400, 200, 0.05 * v); },
};

export function play(name, x, z, a) {
  if (!ac || muted || !S[name]) return;
  const gaps = { laser: 220, bow: 50, sword: 70, hit: 40, clang: 80, boom: 60, hurt: 100, step: 200, gallop: 120, die: 60, volley: 100, repair: 160 };
  if (!ok(name, gaps[name] || 20)) return;
  S[name](vol(x, z), a);
}
