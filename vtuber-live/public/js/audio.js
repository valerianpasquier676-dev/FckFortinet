/* Audio 100% généré en direct (WebAudio) : nappes + cloches pentatoniques + beat doux + pluie/vent/feu,
   et effets sonores des cadeaux. AUCUN fichier audio => aucun problème de droits musicaux sur TikTok. */
(function () {
  const LL = window.LL;
  let ctx = null, master, musicBus, sfxBus, rev, started = false, vol = parseFloat(LL.q('vol', '0.8'));
  let nextChord = 0, chordIdx = 0, nextBell = 0, nextBeat = 0, beatN = 0, state = { weather: 'clear', fire: false, aurora: false }, noise = {}, muted = LL.q('audio', '1') === '0';
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const PROG = {
    night: { chords: [[45, 57, 60, 64, 67], [41, 57, 60, 64, 65], [48, 60, 64, 67, 71], [43, 59, 62, 66, 69]], scale: [57, 60, 62, 64, 67, 69, 72, 74, 76, 79] },
    rain: { chords: [[38, 57, 60, 64, 65], [34, 58, 62, 65, 69], [41, 57, 60, 64, 67], [36, 55, 60, 64, 67]], scale: [57, 60, 62, 65, 67, 69, 72, 74, 77, 79] },
    snow: { chords: [[48, 60, 64, 67, 71], [45, 57, 60, 64, 67], [41, 60, 64, 67, 69], [43, 59, 62, 65, 69]], scale: [60, 62, 64, 67, 69, 72, 74, 76, 79, 81] },
  };
  const key = () => (state.weather === 'rain' || state.weather === 'storm' ? 'rain' : state.weather === 'snow' ? 'snow' : 'night');

  function mkNoise(type) {
    const len = 2 * ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s;
  }
  function start() {
    if (started || muted) return; started = true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.5;
    master.connect(comp); comp.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    // réverbération (réponse impulsionnelle générée)
    rev = ctx.createConvolver(); const n = Math.floor(ctx.sampleRate * 3.2), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
    rev.buffer = ir; const revG = ctx.createGain(); revG.gain.value = 0.7; rev.connect(revG); revG.connect(master);
    // couches de bruit : pluie, vent, craquement du feu
    noise.rain = mkNoise('white'); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4200; bp.Q.value = 0.6; noise.rainG = ctx.createGain(); noise.rainG.gain.value = 0; noise.rain.connect(bp); bp.connect(noise.rainG); noise.rainG.connect(master); noise.rain.start();
    noise.wind = mkNoise('brown'); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; noise.windG = ctx.createGain(); noise.windG.gain.value = 0.05; noise.wind.connect(lp); lp.connect(noise.windG); noise.windG.connect(master); noise.wind.start();
    noise.fireG = ctx.createGain(); noise.fireG.gain.value = 0; noise.fireG.connect(master);
    apply(); setInterval(scheduler, 100);
  }
  function resume() { if (!started) start(); if (ctx && ctx.state === 'suspended') ctx.resume(); }
  function running() { return !!ctx && ctx.state === 'running'; }

  function apply() {
    if (!ctx) return; const t = ctx.currentTime;
    noise.rainG.gain.setTargetAtTime(state.weather === 'rain' ? 0.11 : state.weather === 'storm' ? 0.2 : 0, t, 1.5);
    noise.windG.gain.setTargetAtTime(state.weather === 'storm' ? 0.18 : state.weather === 'snow' ? 0.09 : 0.04, t, 1.5);
    noise.fireG.gain.setTargetAtTime(state.fire ? 1 : 0, t, 1);
  }
  function setState(s) { Object.assign(state, s); apply(); }

  function env(g, t, a, d, peak, sustain) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setTargetAtTime(sustain || 0.0001, t + a, d); }
  function pad(m, t, dur, peak) {
    for (const type of ['sine', 'triangle']) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = type; o.frequency.value = mtof(m); o.detune.value = rnd(-7, 7); f.type = 'lowpass'; f.frequency.value = type === 'sine' ? 1800 : 700;
      env(g, t, 2.6, 2.2, peak * (type === 'sine' ? 1 : 0.5), 0.0001); g.gain.setTargetAtTime(0.0001, t + dur, 1.8);
      o.connect(f); f.connect(g); g.connect(musicBus); g.connect(rev); o.start(t); o.stop(t + dur + 9);
    }
  }
  function bell(m, t, peak, long) {
    const f = mtof(m), c = ctx.createOscillator(), mo = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    c.type = 'sine'; c.frequency.value = f; mo.type = 'sine'; mo.frequency.value = f * 3.5; mg.gain.setValueAtTime(f * 1.6, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + (long ? 2.4 : 1.2));
    mo.connect(mg); mg.connect(c.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (long ? 4.2 : 2.6));
    c.connect(g); g.connect(musicBus); g.connect(rev); c.start(t); mo.start(t); c.stop(t + 4.6); mo.stop(t + 4.6);
  }
  function kick(t) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.3); }
  function hat(t, v) { const n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); n.connect(f); f.connect(g); g.connect(musicBus); n.start(t); n.stop(t + 0.07); }
  function crackle(t) { const n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500 + Math.random() * 3000; g.gain.setValueAtTime(0.06 + Math.random() * 0.1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03); n.connect(f); f.connect(g); g.connect(noise.fireG); n.start(t); n.stop(t + 0.04); }
  const rnd = LL.rnd;

  // ---- musique de danse générée en direct (118 BPM, 4/4) : kick, clap, hats, basse, accords, arpège. Aucun fichier audio => aucun droit à gérer.
  let bpm = 118, beatT0 = 0, nextStep = 0, stepIdx = 0, intensity = 1;
  const ROOTS = [33, 29, 36, 31], CHORDS = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
  function setIntensity(v) { intensity = v; }
  function setBpm(v) { bpm = v || 118; }
  function riser() { if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime, n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(7000, t + 1.6); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 1.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8); n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 1.9); }
  function snare(t, v) { const n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.9; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); n.connect(f); f.connect(g); g.connect(musicBus); g.connect(rev); n.start(t); n.stop(t + 0.2); }
  function bassNote(m, t, len, v) { const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = mtof(m); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + len); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(f); f.connect(g); g.connect(musicBus); o.start(t); o.stop(t + len + 0.05); }
  function stab(notes, t, v) { notes.forEach((m) => { const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'square'; o.frequency.value = mtof(m); o.detune.value = rnd(-6, 6); f.type = 'lowpass'; f.frequency.value = 1500; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.connect(f); f.connect(g); g.connect(musicBus); g.connect(rev); o.start(t); o.stop(t + 0.3); }); }
  function pluck(m, t, v) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = mtof(m); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g); g.connect(musicBus); g.connect(rev); o.start(t); o.stop(t + 0.32); }
  function playStep(i, t) {
    const bar = Math.floor(i / 16), s = i % 16, ch = Math.floor(bar / 2) % 4, root = ROOTS[ch], chord = CHORDS[ch], breakdown = bar % 8 === 7;
    if (s % 4 === 0 && !breakdown && intensity >= 1) kick(t);
    if ((s === 4 || s === 12) && intensity >= 1 && !breakdown) snare(t, 0.1);
    if (s % 2 === 1) hat(t, intensity >= 1 ? 0.028 : 0.015);
    if ((s === 6 || s === 14) && intensity >= 1) hat(t, 0.05);
    if (s % 2 === 0 && !(breakdown && s > 0)) bassNote(s === 6 || s === 14 ? root + 12 : root, t, 0.2, 0.2);
    if ((s === 2 || s === 6 || s === 10) && intensity >= 1) stab(chord, t, 0.032);
    if (intensity >= 2) { const arp = [chord[0] + 24, chord[1] + 24, chord[2] + 24, chord[1] + 36]; pluck(arp[s % 4], t, 0.055); }
    if (s === 0 && bar % 8 === 0 && intensity >= 1) bell(chord[2] + 24, t, 0.07, true);
  }
  function scheduler() {
    if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime;
    if (!beatT0) { beatT0 = t + 0.1; nextStep = beatT0; }
    while (nextStep < t + 0.3) { try { playStep(stepIdx, nextStep); } catch (e) { /* ignore */ } nextStep += 60 / bpm / 4; stepIdx++; }
  }
  // horloge musicale partagée avec les danseuses (en temps = noires)
  LL.beat = () => (ctx && ctx.state === 'running' && beatT0 ? (ctx.currentTime - beatT0) * bpm / 60 : performance.now() / (60000 / bpm));

  // ---- effets sonores
  function tone(f, t, dur, type, peak, bus) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type || 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(bus || sfxBus); g.connect(rev); o.start(t); o.stop(t + dur + 0.1); }
  const SFX = {
    pop() { const t = ctx.currentTime; tone(880, t, 0.18, 'sine', 0.16); tone(1318, t + 0.05, 0.2, 'sine', 0.08); },
    tick() { tone(1800, ctx.currentTime, 0.05, 'sine', 0.03); },
    chat() { tone(660, ctx.currentTime, 0.08, 'sine', 0.025); },
    ping() { const t = ctx.currentTime; tone(1047, t, 0.3, 'sine', 0.1); tone(1568, t + 0.09, 0.4, 'sine', 0.08); },
    chime() { const t = ctx.currentTime; [72, 76, 79, 84].forEach((m, i) => bell(m, t + i * 0.09, 0.12, false)); },
    bell() { const t = ctx.currentTime; [60, 67, 72, 76, 79, 84].forEach((m, i) => bell(m, t + i * 0.11, 0.14, true)); },
    epic() { const t = ctx.currentTime; [48, 55, 60, 64, 67, 72].forEach((m, i) => { pad(m, t + i * 0.08, 5, 0.12); bell(m + 12, t + 0.5 + i * 0.12, 0.13, true); }); tone(mtof(36), t, 2.5, 'sine', 0.35); },
    cosmic() { const t = ctx.currentTime; const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(900, t + 1.3); f.type = 'lowpass'; f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(5000, t + 1.3); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2); o.connect(f); f.connect(g); g.connect(sfxBus); g.connect(rev); o.start(t); o.stop(t + 2.4); tone(mtof(31), t + 1.25, 3.5, 'sine', 0.5); [60, 64, 67, 71, 74, 79, 83, 86].forEach((m, i) => bell(m, t + 1.3 + i * 0.1, 0.15, true)); },
    firework() { const t = ctx.currentTime, n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); n.connect(f); f.connect(g); g.connect(sfxBus); g.connect(rev); n.start(t); n.stop(t + 0.6); tone(mtof(34), t, 0.4, 'sine', 0.3); },
    cheer() { const t = ctx.currentTime; [72, 76, 79, 84, 88].forEach((m, i) => bell(m, t + i * 0.07, 0.11, false)); const n = mkNoise('white'), g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.9); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1); n.connect(f); f.connect(g); g.connect(sfxBus); g.connect(rev); n.start(t); n.stop(t + 1.2); },
    levelup() { const t = ctx.currentTime; [67, 72, 76].forEach((m, i) => bell(m, t + i * 0.12, 0.13, false)); },
    crown() { const t = ctx.currentTime; [55, 59, 62, 67].forEach((m) => { const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = mtof(m); f.type = 'lowpass'; f.frequency.value = 900; env(g, t, 0.25, 0.9, 0.06, 0.0001); o.connect(f); f.connect(g); g.connect(sfxBus); g.connect(rev); o.start(t); o.stop(t + 4); }); [79, 83, 86, 91].forEach((m, i) => bell(m, t + 0.4 + i * 0.15, 0.15, true)); },
    festival() { const t = ctx.currentTime; for (let i = 0; i < 14; i++) bell(LL.pick(PROG.night.scale) + 12, t + i * 0.18, 0.1, true); },
    whale() { const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(220, t + 1.2); o.frequency.exponentialRampToValueAtTime(110, t + 3); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.18, t + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2); o.connect(g); g.connect(sfxBus); g.connect(rev); o.start(t); o.stop(t + 3.3); },
  };
  function sfx(name) { if (!ctx || ctx.state !== 'running' || muted) return; try { (SFX[name] || SFX.pop)(); } catch (e) { /* ignore */ } }
  LL.Audio = { start, resume, running, setState, setIntensity, setBpm, riser, sfx, isMuted: () => muted, toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : vol; if (!muted && !started) start(); return muted; } };
  LL.onFirework = () => sfx('firework');
})();
