/* Scène de fond : ciel (cycle jour/nuit réel), aurore, étoiles, lune, montagnes, lac, cabane, feu de camp,
   pluie, neige, orage, lucioles (alimentées par les likes). Tout est dessiné en canvas 2D, sans image. */
(function () {
  const LL = window.LL;
  const { W, H, HORIZON, clamp, lerp, rnd, mix, rgb } = LL;
  let ctx, cv;
  const S = { weather: 'clear', aurora: false, fire: false, forceNight: false };
  const wx = { rain: 0, snow: 0, storm: 0, aurora: 0, fire: 0, dark: 0 };
  let t = 0, auroraBoost = 0, flash = 0, boltPts = null, nextBolt = 8;

  const P = {
    night: { top: [8, 12, 38], mid: [22, 34, 88], bot: [62, 78, 146], far: [40, 54, 112], mid2: [24, 34, 78], near: [10, 14, 36], lake: [34, 52, 112], lake2: [10, 18, 52], star: 1 },
    dawn: { top: [26, 24, 60], mid: [110, 76, 140], bot: [246, 170, 120], far: [78, 58, 110], mid2: [54, 40, 84], near: [28, 22, 50], lake: [120, 90, 140], lake2: [40, 34, 80], star: 0.25 },
    day: { top: [64, 140, 210], mid: [132, 192, 235], bot: [226, 242, 250], far: [104, 142, 176], mid2: [66, 104, 130], near: [30, 62, 70], lake: [86, 150, 190], lake2: [30, 80, 120], star: 0 },
    dusk: { top: [34, 22, 70], mid: [172, 70, 110], bot: [250, 150, 100], far: [96, 52, 96], mid2: [58, 34, 70], near: [24, 16, 40], lake: [150, 80, 110], lake2: [44, 26, 70], star: 0.35 },
  };
  const KEYS = [[0, 'night'], [5, 'night'], [6.5, 'dawn'], [8.5, 'day'], [17, 'day'], [18.7, 'dusk'], [20.2, 'night'], [24, 'night']];
  function palette(h, forceNight) {
    if (forceNight) return Object.assign({}, P.night);
    for (let i = 0; i < KEYS.length - 1; i++) {
      const [h0, n0] = KEYS[i], [h1, n1] = KEYS[i + 1];
      if (h >= h0 && h <= h1) {
        const k = LL.ease((h - h0) / (h1 - h0 || 1)), a = P[n0], b = P[n1], o = {};
        for (const key of Object.keys(a)) o[key] = key === 'star' ? lerp(a[key], b[key], k) : mix(a[key], b[key], k);
        return o;
      }
    }
    return Object.assign({}, P.night);
  }

  // --- éléments procéduraux (générés une fois)
  const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  function ridge(base, amp, step, valley, seed) {
    const pts = []; let y = 0, ph = seed;
    for (let x = -60; x <= W + 60; x += step) {
      ph += (rng() - 0.5) * 1.1;
      const v = valley ? 0.35 + 0.65 * Math.abs(x - 540) / 540 : 1;
      y = Math.sin(x * 0.0035 + seed) * 0.6 + Math.sin(x * 0.011 + ph) * 0.3 + rng() * 0.25;
      pts.push([x, base - (y + 0.8) * amp * v]);
    }
    return pts;
  }
  const ridges = [ridge(HORIZON - 20, 150, 22, true, 1.3), ridge(HORIZON - 4, 110, 20, true, 4.1), ridge(HORIZON + 8, 70, 18, true, 7.7)];
  const stars = Array.from({ length: 280 }, () => ({ x: rng() * W, y: rng() * (HORIZON - 40), r: 0.5 + rng() * 1.8, p: rng() * 6.28, s: 0.6 + rng() * 2.2 }));
  const clouds = Array.from({ length: 8 }, (_, i) => ({ x: rng() * W, y: 120 + rng() * 620, s: 0.7 + rng() * 1.4, v: 6 + rng() * 14, a: 0.25 + rng() * 0.35, puffs: Array.from({ length: 6 }, () => [rng() * 260 - 130, rng() * 50 - 25, 60 + rng() * 90]) }));
  const pines = [[34, 1018, 190], [92, 1030, 250], [188, 1022, 150], [250, 1040, 200], [330, 1048, 120], [1010, 1070, 170], [950, 1085, 220], [880, 1100, 130], [58, 1062, 130]];
  let drops = Array.from({ length: 420 }, () => ({ x: rng() * W, y: rng() * H, v: 1100 + rng() * 700, l: 18 + rng() * 26 }));
  let flakes = Array.from({ length: 260 }, () => ({ x: rng() * W, y: rng() * H, v: 60 + rng() * 120, r: 1.5 + rng() * 3.5, p: rng() * 6.28 }));
  let flies = Array.from({ length: 28 }, () => newFly());
  let ripples = [], flames = [], smoke = [], sparks = [];
  const auroraSpr = ['0,255,170', '60,200,255', '170,110,255'].map((c) => {
    const k = document.createElement('canvas'); k.width = 4; k.height = 256; const x = k.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(' + c + ',0)'); g.addColorStop(0.55, 'rgba(' + c + ',0.55)'); g.addColorStop(0.85, 'rgba(' + c + ',0.25)'); g.addColorStop(1, 'rgba(' + c + ',0)');
    x.fillStyle = g; x.fillRect(0, 0, 4, 256); return k;
  });
  function newFly(x, y) { return { x: x === undefined ? rnd(0, W) : x, y: y === undefined ? rnd(HORIZON - 120, H - 250) : y, a: rnd(0, 6.28), sp: rnd(18, 46), ph: rnd(0, 6.28), life: -1, hue: LL.pick(['255,230,120', '190,255,160', '255,200,120']) }; }

  function init(canvas, q) {
    cv = canvas; cv.width = Math.round(W * q); cv.height = Math.round(H * q);
    ctx = cv.getContext('2d'); ctx.scale(q, q);
  }
  function setState(s) { Object.assign(S, s); }
  function addFireflies(n) { for (let i = 0; i < n && flies.length < 190; i++) { const f = newFly(rnd(40, W - 40), rnd(HORIZON + 40, H - 300)); f.life = rnd(25, 60); flies.push(f); } }
  function boostAurora(sec) { auroraBoost = Math.max(auroraBoost, sec); }
  function lightning() { flash = 1; const pts = [[rnd(200, 880), 0]]; for (let i = 0; i < 9; i++) { const p = pts[pts.length - 1]; pts.push([p[0] + rnd(-60, 60), p[1] + rnd(40, 120)]); } boltPts = pts; }
  function ripple(x, y, big) { ripples.push({ x, y, r: 2, max: big ? rnd(90, 160) : rnd(18, 42), a: big ? 0.6 : 0.35 }); }

  function ease(cur, target, dt, rate) { return cur + (target - cur) * Math.min(1, dt * rate); }

  function frame(dt) {
    t += dt;
    const d = new Date(), hrs = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    const pal = palette(hrs, S.forceNight);
    wx.rain = ease(wx.rain, S.weather === 'rain' ? 1 : S.weather === 'storm' ? 1.4 : 0, dt, 0.5);
    wx.snow = ease(wx.snow, S.weather === 'snow' ? 1 : 0, dt, 0.5);
    wx.storm = ease(wx.storm, S.weather === 'storm' ? 1 : 0, dt, 0.5);
    wx.fire = ease(wx.fire, S.fire ? 1 : 0, dt, 0.6);
    auroraBoost = Math.max(0, auroraBoost - dt);
    const aTarget = (S.aurora || auroraBoost > 0) ? 1 : 0;
    wx.aurora = ease(wx.aurora, aTarget, dt, 0.35);
    wx.dark = ease(wx.dark, S.weather === 'clear' ? 0 : S.weather === 'snow' ? 0.18 : 0.38, dt, 0.4);
    const grey = [70, 80, 104];
    for (const k of ['top', 'mid', 'bot', 'far', 'mid2', 'near', 'lake', 'lake2']) pal[k] = mix(pal[k], mix(grey, [pal[k][0] * 0.5, pal[k][1] * 0.5, pal[k][2] * 0.6], 0.5), wx.dark);
    const night = clamp(pal.star + (S.forceNight ? 0 : 0), 0, 1) * (1 - wx.rain * 0.6);

    // ciel
    const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
    sky.addColorStop(0, rgb(pal.top)); sky.addColorStop(0.55, rgb(pal.mid)); sky.addColorStop(1, rgb(pal.bot));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HORIZON + 2);

    // étoiles
    if (night > 0.02) for (const s of stars) { const a = night * (0.45 + 0.55 * Math.sin(t * s.s + s.p)); if (a > 0.03) { ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')'; ctx.fillRect(s.x, s.y, s.r, s.r); } }

    // lune (ou soleil de jour)
    const moonA = clamp(0.25 + night, 0, 1) * (1 - wx.rain * 0.55);
    const mx = 800, my = 800;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = moonA * 0.8; ctx.drawImage(LL.glow('rgba(190,210,255,A)', 512), mx - 380, my - 380, 760, 760);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = moonA;
    const mg = ctx.createRadialGradient(mx - 14, my - 14, 4, mx, my, 62);
    const day = hrs > 7 && hrs < 18.5 && !S.forceNight;
    mg.addColorStop(0, day ? '#fffbe6' : '#fffef2'); mg.addColorStop(1, day ? '#ffe8a0' : '#cfd8f0');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 56, 0, 6.283); ctx.fill();
    if (!day) { ctx.fillStyle = 'rgba(150,165,205,0.25)'; [[-16, -8, 12], [14, 12, 9], [-4, 20, 6], [20, -16, 7]].forEach((c) => { ctx.beginPath(); ctx.arc(mx + c[0], my + c[1], c[2], 0, 6.283); ctx.fill(); }); }
    ctx.globalAlpha = 1;

    // aurore
    if (wx.aurora > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      for (let c = 0; c < 5; c++) {
        const spr = auroraSpr[c % 3], ph = c * 1.7, base = 230 + c * 62;
        for (let x = -20; x < W + 20; x += 14) {
          const h = 220 + 150 * Math.sin(x * 0.0065 + t * 0.35 + ph) + 70 * Math.sin(x * 0.019 - t * 0.6 + ph * 2);
          const y0 = base + 90 * Math.sin(x * 0.0045 + t * 0.22 + ph);
          ctx.globalAlpha = wx.aurora * (0.16 + 0.1 * Math.sin(x * 0.01 + t + ph)) * (1 - wx.rain * 0.7);
          ctx.drawImage(spr, x, y0, 15, Math.max(10, h));
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    // nuages
    const cloudA = 0.12 + wx.dark * 1.1;
    const dk = clamp(wx.dark * 1.6, 0, 1);
    for (const c of clouds) {
      c.x += c.v * dt; if (c.x > W + 300) c.x = -300;
      const a0 = clamp(c.a * cloudA * (night > 0.5 ? 0.7 : 1.2), 0, 0.85);
      for (let layer = 0; layer < 2; layer++) {
        ctx.globalAlpha = a0 * (layer ? dk : 1 - dk * 0.6);
        if (ctx.globalAlpha < 0.01) continue;
        const spr = LL.glow(layer ? 'rgba(70,76,96,A)' : 'rgba(230,236,255,A)', 128);
        for (const p of c.puffs) ctx.drawImage(spr, c.x + p[0] * c.s - p[2], c.y + p[1] * c.s - p[2] * 0.7, p[2] * 2 * c.s, p[2] * 1.4 * c.s);
      }
    }
    ctx.globalAlpha = 1;

    // montagnes (3 plans) + brume
    const cols = [pal.far, pal.mid2, pal.near];
    ridges.forEach((r, i) => {
      ctx.fillStyle = rgb(cols[i]); ctx.beginPath(); ctx.moveTo(r[0][0], HORIZON + 6);
      r.forEach((p) => ctx.lineTo(p[0], p[1] + Math.sin(t * 0.15 + p[0] * 0.01) * 0.6)); ctx.lineTo(r[r.length - 1][0], HORIZON + 6); ctx.closePath(); ctx.fill();
      const fog = ctx.createLinearGradient(0, HORIZON - 160 + i * 20, 0, HORIZON + 6);
      fog.addColorStop(0, rgb(pal.bot, 0)); fog.addColorStop(1, rgb(pal.bot, 0.2 + i * 0.05));
      ctx.fillStyle = fog; ctx.fillRect(0, HORIZON - 160 + i * 20, W, 166 - i * 20);
    });

    // lac + reflets
    const lake = ctx.createLinearGradient(0, HORIZON, 0, H);
    lake.addColorStop(0, rgb(mix(pal.lake, pal.bot, 0.35))); lake.addColorStop(0.35, rgb(pal.lake)); lake.addColorStop(1, rgb(pal.lake2));
    ctx.fillStyle = lake; ctx.fillRect(0, HORIZON, W, H - HORIZON);
    ctx.globalCompositeOperation = 'lighter';
    // reflet de la lune
    for (let i = 0; i < 34; i++) {
      const y = HORIZON + 14 + i * 24 + Math.sin(t * 0.8 + i) * 3, w = 26 + i * 3.4 + Math.sin(t * 1.3 + i * 2) * 14;
      const dx = Math.sin(t * 0.6 + i * 1.9) * (10 + i * 0.9);
      ctx.fillStyle = 'rgba(200,220,255,' + (moonA * 0.16 * (1 - i / 38)).toFixed(3) + ')'; ctx.fillRect(mx + dx - w / 2, y, w, 3 + i * 0.07);
    }
    // reflet du feu
    if (wx.fire > 0.02) { ctx.globalAlpha = wx.fire * (0.7 + 0.3 * Math.sin(t * 9)); ctx.drawImage(LL.glow('rgba(255,150,60,A)', 256), 640, HORIZON + 140, 520, 420); ctx.globalAlpha = 1; }
    // scintillements
    for (let i = 0; i < 40; i++) { const x = (i * 97.3 + t * (8 + (i % 5) * 4)) % W, y = HORIZON + 30 + ((i * 53.7) % (H - HORIZON - 40)); ctx.fillStyle = 'rgba(210,230,255,' + (0.05 + 0.05 * Math.sin(t * 2 + i)).toFixed(3) + ')'; ctx.fillRect(x, y, 30 + (i % 4) * 18, 2); }
    ctx.globalCompositeOperation = 'source-over';
    // ondulations
    ripples = ripples.filter((r) => { r.r += dt * (r.max > 60 ? 90 : 38); r.a -= dt * (r.max > 60 ? 0.22 : 0.5); if (r.a <= 0 || r.r > r.max) return false; ctx.strokeStyle = 'rgba(200,225,255,' + r.a.toFixed(3) + ')'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.32, 0, 0, 6.283); ctx.stroke(); return true; });

    // rive + pins + cabane
    ctx.fillStyle = rgb(pal.near, 1);
    ctx.beginPath(); ctx.moveTo(-10, HORIZON - 10); ctx.bezierCurveTo(160, HORIZON + 10, 330, HORIZON + 40, 470, HORIZON + 120); ctx.bezierCurveTo(300, HORIZON + 170, 120, HORIZON + 190, -10, HORIZON + 260); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W + 10, HORIZON + 20); ctx.bezierCurveTo(940, HORIZON + 50, 800, HORIZON + 120, 690, HORIZON + 210); ctx.bezierCurveTo(840, HORIZON + 250, 980, HORIZON + 270, W + 10, HORIZON + 310); ctx.closePath(); ctx.fill();
    pines.forEach((p) => { const sw = Math.sin(t * 0.8 + p[0]) * 1.5; ctx.fillStyle = rgb(mix(pal.near, [0, 0, 0], 0.25)); for (let k = 0; k < 4; k++) { const w = p[2] * (0.28 - k * 0.04), y = p[1] - p[2] * (0.3 + k * 0.22); ctx.beginPath(); ctx.moveTo(p[0] + sw * k * 0.4, y - p[2] * 0.3); ctx.lineTo(p[0] - w, y + 10); ctx.lineTo(p[0] + w, y + 10); ctx.closePath(); ctx.fill(); } ctx.fillRect(p[0] - 4, p[1] - 14, 8, 22); });
    // cabane
    const cx = 150, cy = HORIZON + 44;
    ctx.fillStyle = rgb(mix(pal.near, [0, 0, 0], 0.2)); ctx.fillRect(cx - 54, cy - 62, 108, 64);
    ctx.beginPath(); ctx.moveTo(cx - 70, cy - 60); ctx.lineTo(cx, cy - 118); ctx.lineTo(cx + 70, cy - 60); ctx.closePath(); ctx.fill();
    ctx.fillRect(cx + 28, cy - 118, 14, 40);
    const flick = 0.85 + 0.15 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = flick * (0.5 + night * 0.5);
    ctx.drawImage(LL.glow('rgba(255,190,90,A)', 256), cx - 120, cy - 150, 240, 200); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(255,200,110,' + (0.7 + 0.3 * flick).toFixed(2) + ')'; ctx.fillRect(cx - 34, cy - 44, 26, 24);
    ctx.fillStyle = 'rgba(40,24,10,0.9)'; ctx.fillRect(cx - 22, cy - 44, 2, 24); ctx.fillRect(cx - 34, cy - 33, 26, 2);
    // fumée de la cheminée
    if (Math.random() < dt * 3) smoke.push({ x: cx + 35, y: cy - 118, vx: rnd(4, 14), vy: -rnd(18, 34), r: rnd(6, 10), a: 0.3 });
    smoke = smoke.filter((s) => { s.x += s.vx * dt; s.y += s.vy * dt; s.r += dt * 9; s.a -= dt * 0.1; if (s.a <= 0) return false; ctx.globalAlpha = s.a * (0.4 + night * 0.4); ctx.drawImage(LL.glow('rgba(190,200,220,A)', 64), s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); ctx.globalAlpha = 1; return true; });

    // feu de camp
    if (wx.fire > 0.02) {
      const fx = 860, fy = HORIZON + 205;
      ctx.fillStyle = 'rgba(40,24,12,' + wx.fire.toFixed(2) + ')'; ctx.save(); ctx.translate(fx, fy); ctx.rotate(0.35); ctx.fillRect(-46, -6, 92, 12); ctx.rotate(-0.7); ctx.fillRect(-46, -6, 92, 12); ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = wx.fire * (0.75 + 0.25 * Math.sin(t * 10)); ctx.drawImage(LL.glow('rgba(255,140,50,A)', 256), fx - 230, fy - 260, 460, 400); ctx.globalAlpha = 1;
      if (Math.random() < dt * 90 * wx.fire) flames.push({ x: fx + rnd(-22, 22), y: fy - 4, vx: rnd(-8, 8), vy: -rnd(70, 150), life: 0, max: rnd(0.5, 1.0), r: rnd(16, 28) });
      if (Math.random() < dt * 10 * wx.fire) sparks.push({ x: fx + rnd(-16, 16), y: fy - 20, vx: rnd(-30, 30), vy: -rnd(80, 190), life: 0, max: rnd(0.8, 1.8) });
      flames = flames.filter((f) => { f.life += dt; if (f.life > f.max) return false; const k = f.life / f.max; f.x += f.vx * dt + Math.sin(t * 12 + f.y) * 0.4; f.y += f.vy * dt; ctx.globalAlpha = wx.fire * (1 - k) * 0.8; ctx.drawImage(LL.glow(k < 0.4 ? 'rgba(255,220,120,A)' : 'rgba(255,110,30,A)', 64), f.x - f.r * (1 - k * 0.6), f.y - f.r * (1 - k * 0.6), f.r * 2 * (1 - k * 0.6), f.r * 2 * (1 - k * 0.6)); return true; });
      sparks = sparks.filter((s) => { s.life += dt; if (s.life > s.max) return false; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 20 * dt; ctx.globalAlpha = wx.fire * (1 - s.life / s.max); ctx.fillStyle = '#ffd27a'; ctx.fillRect(s.x, s.y, 2.4, 2.4); return true; });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    // lucioles
    ctx.globalCompositeOperation = 'lighter';
    flies = flies.filter((f) => {
      if (f.life >= 0) { f.life -= dt; if (f.life < 0) return false; }
      f.a += (Math.sin(t * 0.7 + f.ph) * 1.2) * dt; f.x += Math.cos(f.a) * f.sp * dt; f.y += Math.sin(f.a) * f.sp * dt * 0.7;
      if (f.x < -20) f.x = W + 20; if (f.x > W + 20) f.x = -20; f.y = clamp(f.y, HORIZON - 200, H - 120);
      const fade = f.life >= 0 ? Math.min(1, f.life / 3) : 1;
      const a = (0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + f.ph))) * Math.max(0.3, night) * fade;
      ctx.globalAlpha = a; ctx.drawImage(LL.glow('rgba(' + f.hue + ',A)', 64), f.x - 16, f.y - 16, 32, 32);
      return true;
    });
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    // pluie
    if (wx.rain > 0.02) {
      ctx.strokeStyle = 'rgba(190,210,255,' + (0.25 * Math.min(1, wx.rain)).toFixed(3) + ')'; ctx.lineWidth = 1.4; ctx.beginPath();
      const n = Math.round(drops.length * Math.min(1, wx.rain));
      for (let i = 0; i < n; i++) { const d = drops[i]; d.y += d.v * dt; d.x -= d.v * dt * 0.12; if (d.y > H) { d.y = -30; d.x = rnd(0, W + 200); if (Math.random() < 0.1) ripple(rnd(0, W), rnd(HORIZON + 20, H - 40)); } ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.12, d.y - d.l); }
      ctx.stroke();
      if (Math.random() < dt * 40 * wx.rain) ripple(rnd(0, W), rnd(HORIZON + 20, H - 40));
    }
    // neige
    if (wx.snow > 0.02) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.8 * Math.min(1, wx.snow)).toFixed(2) + ')';
      const n = Math.round(flakes.length * Math.min(1, wx.snow));
      for (let i = 0; i < n; i++) { const f = flakes[i]; f.y += f.v * dt; f.x += Math.sin(t * 0.8 + f.p) * 24 * dt; if (f.y > H) { f.y = -10; f.x = rnd(0, W); } ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
    }
    // orage
    if (wx.storm > 0.3) { nextBolt -= dt; if (nextBolt <= 0) { nextBolt = rnd(6, 15); lightning(); } }
    if (flash > 0.01) {
      ctx.fillStyle = 'rgba(220,230,255,' + (flash * 0.35).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H);
      if (boltPts && flash > 0.4) { ctx.strokeStyle = 'rgba(255,255,255,' + flash.toFixed(2) + ')'; ctx.lineWidth = 4; ctx.shadowColor = '#9bb7ff'; ctx.shadowBlur = 24; ctx.beginPath(); boltPts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); ctx.shadowBlur = 0; }
      flash *= Math.pow(0.02, dt);
    }
  }
  window.LL.Scene = { init, frame, setState, addFireflies, boostAurora, lightning, ripple };
})();
