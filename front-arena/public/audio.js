'use strict';
// Sons WebAudio synthétisés (aucun fichier)
const SND = (() => {
  let ctx = null, master = null, muted = false, noiseBuf = null;
  try { muted = localStorage.getItem('fa-mute') === '1'; } catch (e) { /* rien */ }
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function tone(type, f0, f1, dur, vol, delay) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol, f0, f1, delay, type) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = type || 'lowpass';
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const last = {};
  function limit(k, ms) { const n = performance.now(); if (last[k] && n - last[k] < ms) return false; last[k] = n; return true; }
  return {
    init, get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('fa-mute', muted ? '1' : '0'); } catch (e) { /* rien */ } if (master) master.gain.value = muted ? 0 : 0.5; return muted; },
    click() { if (limit('click', 40)) tone('triangle', 600, 900, 0.07, 0.15); },
    err() { if (limit('err', 200)) tone('square', 200, 120, 0.15, 0.12); },
    build() { if (limit('build', 80)) { tone('triangle', 330, 330, 0.09, 0.2); tone('triangle', 495, 495, 0.12, 0.2, 0.08); } },
    done() { if (limit('done', 100)) { tone('sine', 660, 660, 0.1, 0.12); tone('sine', 990, 990, 0.15, 0.12, 0.09); } },
    attack() { if (limit('attack', 120)) { noise(0.18, 0.18, 1800, 400, 0, 'bandpass'); tone('sawtooth', 140, 90, 0.2, 0.08); } },
    launch(vol) { if (limit('launch', 100)) { noise(1.2, 0.25 * (vol == null ? 1 : vol), 3000, 200, 0, 'bandpass'); tone('sawtooth', 90, 300, 0.9, 0.08 * (vol == null ? 1 : vol)); } },
    boom(size, vol) {
      if (!limit('boom', 40)) return;
      const v = (vol == null ? 1 : vol) * 0.5;
      noise(0.8 + size * 0.05, v, 900 + size * 40, 60, 0, 'lowpass');
      tone('sine', 90 + size, 24, 0.9 + size * 0.05, v * 1.1);
      if (size > 8) noise(2.2, v * 0.8, 400, 40, 0.15, 'lowpass');
    },
    small(vol) { if (limit('small', 50)) { noise(0.25, 0.22 * (vol == null ? 1 : vol), 1500, 200); } },
    sam(vol) { if (limit('sam', 60)) { noise(0.5, 0.15 * (vol == null ? 1 : vol), 4000, 800, 0, 'bandpass'); tone('sawtooth', 500, 1400, 0.4, 0.05); } },
    siren() { if (limit('siren', 2500)) { for (let i = 0; i < 4; i++) { tone('sawtooth', 520, 520, 0.22, 0.1, i * 0.5); tone('sawtooth', 780, 780, 0.22, 0.1, i * 0.5 + 0.25); } } },
    alert() { if (limit('alert', 800)) { tone('square', 440, 440, 0.12, 0.1); tone('square', 330, 330, 0.18, 0.1, 0.13); } },
    horn() { if (limit('horn', 300)) tone('sawtooth', 110, 105, 0.5, 0.12); },
    coin() { if (limit('coin', 300)) { tone('square', 988, 988, 0.06, 0.07); tone('square', 1319, 1319, 0.12, 0.07, 0.06); } },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.35, 0.2, i * 0.15)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.98, 0.4, 0.2, i * 0.2)); },
    start() { [392, 523, 659].forEach((f, i) => tone('triangle', f, f, 0.25, 0.18, i * 0.1)); },
  };
})();
