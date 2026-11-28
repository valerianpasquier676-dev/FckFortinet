/* Décor 2D du studio de danse : mur LED animé, rampes de projecteurs, sol néon en perspective, étincelles.
   Garde l'API de l'ancienne scène (LL.Scene) pour rester compatible : setState / addFireflies / boostAurora / lightning / ripple. */
(function () {
  const LL = window.LL;
  const { W, H, clamp, lerp, rnd, rgb } = LL;
  let ctx, cv, t = 0, flash = 0, boost = 0, spotX = 0.5, spotTarget = 0.5, spotCol = [255, 120, 220];
  const THEMES = {
    default: { a: [255, 90, 200], b: [90, 170, 255], bg0: [22, 8, 56], bg1: [48, 14, 98] },
    rain: { a: [70, 140, 255], b: [120, 230, 255], bg0: [8, 14, 52], bg1: [14, 40, 96] },
    snow: { a: [190, 230, 255], b: [255, 255, 255], bg0: [18, 30, 70], bg1: [44, 76, 130] },
    storm: { a: [170, 110, 255], b: [255, 255, 255], bg0: [14, 6, 44], bg1: [40, 18, 96] },
    fire: { a: [255, 120, 40], b: [255, 200, 70], bg0: [40, 8, 18], bg1: [96, 22, 30] },
    aurora: { a: [60, 255, 180], b: [90, 160, 255], bg0: [6, 20, 40], bg1: [10, 60, 80] },
    night: { a: [140, 90, 255], b: [255, 120, 220], bg0: [10, 4, 36], bg1: [28, 10, 72] },
  };
  let theme = THEMES.default, cur = { a: [255, 90, 200], b: [90, 170, 255], bg0: [22, 8, 56], bg1: [48, 14, 98] };
  let sparks = Array.from({ length: 60 }, () => newSpark());
  function newSpark(x) { return { x: x === undefined ? rnd(0, W) : x, y: rnd(500, H), v: rnd(10, 40), r: rnd(2, 6), ph: rnd(0, 6.28), life: -1, hue: Math.random() }; }
  function init(canvas, q) { cv = canvas; cv.width = Math.round(W * q); cv.height = Math.round(H * q); ctx = cv.getContext('2d'); ctx.scale(q, q); }
  function setState(s) {
    let k = 'default';
    if (s.fire) k = 'fire'; else if (s.aurora) k = 'aurora'; else if (s.weather === 'rain') k = 'rain'; else if (s.weather === 'snow') k = 'snow'; else if (s.weather === 'storm') k = 'storm'; else if (s.forceNight) k = 'night';
    theme = THEMES[k];
  }
  function setSpot(x01, color) { spotTarget = clamp(x01, 0, 1); if (color) { const c = parseInt(color.replace('#', ''), 16); spotCol = [(c >> 16) & 255, (c >> 8) & 255, c & 255]; } }
  function addFireflies(n) { for (let i = 0; i < n && sparks.length < 220; i++) { const s = newSpark(rnd(40, W - 40)); s.y = rnd(1100, 1800); s.life = rnd(6, 14); sparks.push(s); } }
  function boostAurora(sec) { boost = Math.max(boost, sec); }
  function lightning() { flash = 1; }
  function ripple() {}
  const beatMs = 60000 / 118;
  const qc = (c) => 'rgba(' + c.map((v) => Math.min(255, Math.round(v / 64) * 64)).join(',') + ',A)';   // couleurs quantifiées : le cache de halos reste borné
  const mixC = (c, to, k) => { for (let i = 0; i < 3; i++) c[i] = lerp(c[i], to[i], k); };

  function frame(dt) {
    t += dt; boost = Math.max(0, boost - dt); const k = Math.min(1, dt * 1.5);
    for (const key of ['a', 'b', 'bg0', 'bg1']) mixC(cur[key], theme[key], k);
    spotX = lerp(spotX, spotTarget, Math.min(1, dt * 3));
    const beat = LL.beat ? LL.beat() : (performance.now() / beatMs), bp = Math.pow(1 - (beat % 1), 3), bar = (beat % 4) / 4;
    const pulse = 0.55 + 0.45 * bp + boost * 0.05;
    // fond
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, rgb(cur.bg0)); g.addColorStop(0.5, rgb(cur.bg1)); g.addColorStop(1, rgb([cur.bg0[0] * 0.6, cur.bg0[1] * 0.6, cur.bg0[2] * 0.8]));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // mur LED
    const wx = 70, wy = 500, ww = 940, wh = 660;
    ctx.save(); ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 28); ctx.clip();
    const lg = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh); lg.addColorStop(0, rgb(cur.a, 0.9)); lg.addColorStop(0.5, rgb([cur.a[0] * 0.35, cur.a[1] * 0.2, cur.a[2] * 0.6])); lg.addColorStop(1, rgb(cur.b, 0.9));
    ctx.fillStyle = lg; ctx.fillRect(wx, wy, ww, wh);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) { const bx = wx + ww * (0.5 + 0.42 * Math.sin(t * 0.35 + i * 1.7)), by = wy + wh * (0.45 + 0.35 * Math.cos(t * 0.28 + i * 2.3)); ctx.globalAlpha = 0.28; ctx.drawImage(LL.glow(i % 2 ? qc(cur.b) : 'rgba(255,255,255,A)', 128), bx - 220, by - 220, 440, 440); }
    ctx.globalAlpha = 1;
    // grille de pixels LED
    ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let x = wx; x < wx + ww; x += 12) ctx.fillRect(x, wy, 2, wh); for (let y = wy; y < wy + wh; y += 12) ctx.fillRect(wx, y, ww, 2);
    // égaliseur synchronisé sur le tempo
    for (let i = 0; i < 30; i++) { const h = (0.2 + 0.8 * Math.abs(Math.sin(t * 2.2 + i * 0.7) * Math.cos(t * 1.3 + i * 0.31))) * (90 + 140 * bp) * pulse; ctx.fillStyle = 'rgba(255,255,255,' + (0.18 + 0.22 * bp).toFixed(2) + ')'; ctx.fillRect(wx + 20 + i * 30, wy + wh - h - 14, 20, h); }
    // étoiles / notes qui défilent
    for (let i = 0; i < 18; i++) { const x = wx + ((i * 197 + t * (20 + (i % 5) * 9)) % ww), y = wy + 40 + ((i * 83) % (wh - 220)); ctx.fillStyle = 'rgba(255,255,255,' + (0.35 + 0.35 * Math.sin(t * 3 + i)).toFixed(2) + ')'; ctx.fillRect(x, y, 5, 5); ctx.fillRect(x - 5, y + 2, 15, 1.5); ctx.fillRect(x + 2, y - 5, 1.5, 15); }
    ctx.restore();
    // contour néon du mur
    ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 8; ctx.strokeStyle = rgb(cur.b, 0.9 * pulse + 0.1); ctx.shadowColor = rgb(cur.b); ctx.shadowBlur = 40; ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 28); ctx.stroke(); ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over';
    // rampes de projecteurs + faisceaux
    ctx.fillStyle = '#120a2c'; ctx.fillRect(0, 430, W, 26);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const lx = 90 + i * 180, ang = Math.sin(t * 0.8 + i * 1.3) * 0.28 + (spotX - 0.5) * 0.4, len = 1250, col = i % 2 ? cur.a : cur.b;
      const ex = lx + Math.sin(ang) * len, ey = 456 + Math.cos(ang) * len;
      const bg = ctx.createLinearGradient(lx, 456, ex, ey); bg.addColorStop(0, rgb(col, 0.5 * pulse)); bg.addColorStop(1, rgb(col, 0));
      ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(lx - 9, 456); ctx.lineTo(lx + 9, 456); ctx.lineTo(ex + 90, ey); ctx.lineTo(ex - 90, ey); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.9; ctx.drawImage(LL.glow(qc(col), 64), lx - 26, 430, 52, 52); ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
    // sol de scène
    const fy = 1150, fg = ctx.createLinearGradient(0, fy, 0, H); fg.addColorStop(0, rgb([cur.bg1[0] * 0.8, cur.bg1[1] * 0.6, cur.bg1[2] * 1.1])); fg.addColorStop(1, rgb([cur.bg0[0] * 0.5, cur.bg0[1] * 0.4, cur.bg0[2] * 0.9]));
    ctx.fillStyle = fg; ctx.fillRect(0, fy, W, H - fy);
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgb(cur.a, 0.35 + 0.25 * bp); ctx.lineWidth = 2;
    for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 38, fy); ctx.lineTo(W / 2 + i * 230, H); ctx.stroke(); }
    for (let i = 0; i < 14; i++) { const p = ((i + (t * 0.4 % 1)) / 14), y = fy + (H - fy) * p * p; ctx.globalAlpha = 0.25 + 0.5 * p; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    // projecteur suiveur sur la danseuse en tête
    const sx = W / 2 + (spotX - 0.5) * 900; ctx.globalAlpha = 0.55 * pulse; ctx.drawImage(LL.glow(qc(spotCol), 256), sx - 330, fy + 150, 660, 420); ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // étincelles / pétales
    ctx.globalCompositeOperation = 'lighter';
    sparks = sparks.filter((s) => {
      if (s.life >= 0) { s.life -= dt; if (s.life < 0) return false; }
      s.y -= s.v * dt; s.x += Math.sin(t * 0.9 + s.ph) * 14 * dt; if (s.y < 480) { s.y = H + 20; s.x = rnd(0, W); }
      const a = (0.35 + 0.65 * Math.max(0, Math.sin(t * 2 + s.ph))) * (s.life >= 0 ? Math.min(1, s.life / 2) : 1);
      ctx.globalAlpha = a; ctx.drawImage(LL.glow(s.hue > 0.5 ? 'rgba(255,170,230,A)' : 'rgba(150,210,255,A)', 32), s.x - s.r * 3, s.y - s.r * 3, s.r * 6, s.r * 6); return true;
    });
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (flash > 0.01) { ctx.fillStyle = 'rgba(230,220,255,' + (flash * 0.35).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); flash *= Math.pow(0.02, dt); }
  }
  window.LL.Scene = { init, frame, setState, addFireflies, boostAurora, lightning, ripple, setSpot };
})();
