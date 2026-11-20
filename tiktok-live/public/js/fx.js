/* Animations déclenchées par les cadeaux / commandes / événements.
   Effets : hearts petals fireworks lanterns stars aurora fireflies gold cosmos whale rainbow confetti */
(function () {
  const LL = window.LL;
  const { W, H, HORIZON, rnd, pick, clamp, lerp } = LL;
  let ctx, cv, stageEl, ents = [], timers = [], q = 1, budget = 1;
  const MAX_ENTS = 1400;

  function init(canvas, quality, stage) {
    cv = canvas; q = quality; stageEl = stage; cv.width = Math.round(W * q); cv.height = Math.round(H * q);
    ctx = cv.getContext('2d'); ctx.scale(q, q);
  }
  const add = (e) => { if (ents.length < MAX_ENTS * budget) ents.push(e); };
  const later = (ms, fn) => timers.push({ t: ms / 1000, fn });
  const shake = (amp, dur) => { if (!stageEl) return; stageEl.style.setProperty('--shake', amp + 'px'); stageEl.classList.remove('shake'); void stageEl.offsetWidth; stageEl.style.setProperty('--shakeDur', dur + 's'); stageEl.classList.add('shake'); setTimeout(() => stageEl.classList.remove('shake'), dur * 1000); };
  const flash = (color, ms) => { const f = document.getElementById('flash'); if (!f) return; f.style.background = color; f.style.transition = 'none'; f.style.opacity = 0.9; requestAnimationFrame(() => { f.style.transition = 'opacity ' + ms + 'ms ease-out'; f.style.opacity = 0; }); };

  function heartPath(c, s) { c.beginPath(); c.moveTo(0, s * 0.35); c.bezierCurveTo(-s, -s * 0.2, -s * 0.5, -s * 0.95, 0, -s * 0.42); c.bezierCurveTo(s * 0.5, -s * 0.95, s, -s * 0.2, 0, s * 0.35); c.closePath(); }
  const GLOW = (c) => LL.glow(c, 64);

  const FXS = {
    hearts(p) {
      const n = Math.round((p.small ? 5 : 14 + p.tier * 5) * (p.mult || 1));
      for (let i = 0; i < n; i++) later(i * (p.small ? 90 : 120), () => {
        const o = { x: p.small ? rnd(160, 920) : rnd(80, 1000), y: H - rnd(250, 420), s: rnd(p.small ? 14 : 18, p.small ? 28 : 44), vy: -rnd(90, 190), ph: rnd(0, 6.28), a: 1, hue: pick([340, 350, 330, 320, 355]) };
        add({ update(dt) { o.y += o.vy * dt; o.x += Math.sin(o.ph += dt * 3) * 40 * dt; o.a -= dt * 0.22; return o.a > 0 && o.y > -60; },
          draw(c) { c.save(); c.translate(o.x, o.y); c.globalCompositeOperation = 'lighter'; c.globalAlpha = o.a * 0.7; c.drawImage(GLOW('rgba(255,90,140,A)'), -o.s * 2, -o.s * 2, o.s * 4, o.s * 4); c.globalCompositeOperation = 'source-over'; c.globalAlpha = o.a; c.fillStyle = 'hsl(' + o.hue + ',90%,66%)'; heartPath(c, o.s); c.fill(); c.restore(); } });
      });
    },
    petals(p) {
      const n = Math.round((34 + p.tier * 10) * (p.mult || 1));
      for (let i = 0; i < n; i++) later(i * 70, () => {
        const o = { x: rnd(0, W), y: -30, vy: rnd(90, 190), vx: rnd(-30, 30), r: rnd(0, 6.28), vr: rnd(-3, 3), s: rnd(12, 24), ph: rnd(0, 6.28), hue: pick([345, 350, 335, 355, 10]) };
        add({ update(dt) { o.y += o.vy * dt; o.x += o.vx * dt + Math.sin(o.ph += dt * 2.4) * 50 * dt; o.r += o.vr * dt; return o.y < H + 40; },
          draw(c) { c.save(); c.translate(o.x, o.y); c.rotate(o.r); c.scale(1, 0.55 + 0.45 * Math.sin(o.r * 2)); c.fillStyle = 'hsla(' + o.hue + ',85%,72%,0.95)'; c.beginPath(); c.ellipse(0, 0, o.s, o.s * 0.62, 0, 0, 6.283); c.fill(); c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(-o.s * 0.2, -o.s * 0.15, o.s * 0.5, o.s * 0.25, 0, 0, 6.283); c.fill(); c.restore(); } });
      });
    },
    confetti(p) {
      const n = Math.round(110 * (p.mult || 1));
      for (let i = 0; i < n; i++) later(i * 18, () => {
        const o = { x: rnd(0, W), y: -20, vy: rnd(200, 420), vx: rnd(-80, 80), r: rnd(0, 6.28), vr: rnd(-8, 8), w: rnd(8, 16), h: rnd(14, 24), hue: rnd(0, 360) };
        add({ update(dt) { o.y += o.vy * dt; o.x += o.vx * dt; o.r += o.vr * dt; return o.y < H + 40; }, draw(c) { c.save(); c.translate(o.x, o.y); c.rotate(o.r); c.scale(Math.abs(Math.cos(o.r * 1.3)) + 0.2, 1); c.fillStyle = 'hsl(' + o.hue + ',90%,62%)'; c.fillRect(-o.w / 2, -o.h / 2, o.w, o.h); c.restore(); } });
      });
    },
    fireworks(p) {
      const shells = Math.round((4 + p.tier * 1.6) * (p.mult || 1));
      for (let i = 0; i < shells; i++) later(i * 420 + rnd(0, 200), () => shell(rnd(180, 900), rnd(300, 760)));
    },
    lanterns(p) {
      const n = p.text ? 1 : Math.round((5 + p.tier * 2) * (p.mult || 1));
      for (let i = 0; i < n; i++) later(i * 260, () => lantern(p.text ? (p.x || rnd(250, 830)) : rnd(80, 1000), p.text, p.user));
    },
    stars(p) {
      const n = p.text ? 1 : 3 + Math.round(p.tier * 1.5);
      for (let i = 0; i < n; i++) later(i * 450, () => {
        const sx = rnd(80, 760), sy = rnd(120, 520), ang = rnd(0.35, 0.6), sp = rnd(900, 1300);
        const o = { x: sx, y: sy, t: 0, trail: [] };
        add({ update(dt) { o.t += dt; o.x += Math.cos(ang) * sp * dt; o.y += Math.sin(ang) * sp * dt; o.trail.push([o.x, o.y]); if (o.trail.length > 26) o.trail.shift(); return o.t < 1.3 && o.y < HORIZON; },
          draw(c) { c.save(); c.globalCompositeOperation = 'lighter'; for (let k = 0; k < o.trail.length; k++) { const a = k / o.trail.length; c.globalAlpha = a * 0.8; c.fillStyle = '#cfe6ff'; c.beginPath(); c.arc(o.trail[k][0], o.trail[k][1], 1 + a * 5, 0, 6.283); c.fill(); } c.globalAlpha = 1; c.drawImage(GLOW('rgba(200,225,255,A)'), o.x - 36, o.y - 36, 72, 72); c.restore(); } });
        if (p.text && i === 0) label(p.text, sx, sy - 30, '✨ ');
      });
    },
    aurora(p) { LL.Scene.boostAurora(18 + p.tier * 4); },
    fireflies(p) { LL.Scene.addFireflies(Math.round((14 + p.tier * 8) * (p.mult || 1))); },
    gold(p) {
      const n = Math.round(90 * (p.mult || 1));
      for (let i = 0; i < n; i++) later(i * 40, () => {
        const o = { x: rnd(0, W), y: -20, vy: rnd(260, 520), vx: rnd(-40, 40), r: rnd(0, 6.28), vr: rnd(4, 10), s: rnd(8, 16) };
        add({ update(dt) { o.y += o.vy * dt; o.x += o.vx * dt; o.r += o.vr * dt; return o.y < H + 30; },
          draw(c) { c.save(); c.translate(o.x, o.y); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5; c.drawImage(GLOW('rgba(255,210,90,A)'), -o.s * 2, -o.s * 2, o.s * 4, o.s * 4); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.scale(Math.abs(Math.cos(o.r)) * 0.9 + 0.1, 1); c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(0, 0, o.s, 0, 6.283); c.fill(); c.strokeStyle = '#b8801a'; c.lineWidth = 2; c.stroke(); c.restore(); } });
      });
    },
    cosmos(p) {
      flash('radial-gradient(circle at 50% 45%, #fff, #b9a0ff 40%, transparent 75%)', 1400); shake(8, 0.9);
      LL.Scene.boostAurora(25);
      const o = { t: 0, rot: 0, stars: Array.from({ length: 220 }, () => ({ a: rnd(0, 6.283), d: rnd(20, 500), v: rnd(0.4, 1.6), hue: rnd(190, 300) })) };
      add({ update(dt) { o.t += dt; o.rot += dt * 0.15; return o.t < 6.2; },
        draw(c) {
          const k = o.t < 1 ? o.t : o.t > 5 ? Math.max(0, (6.2 - o.t) / 1.2) : 1;
          c.save(); c.translate(W / 2, 880); c.globalAlpha = k * 0.9; c.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 4; i++) { c.save(); c.rotate(o.rot * (i % 2 ? -1 : 1) + i * 1.6); c.drawImage(GLOW(['rgba(140,90,255,A)', 'rgba(60,170,255,A)', 'rgba(255,90,200,A)', 'rgba(120,255,220,A)'][i]), -520, -300, 1040, 600); c.restore(); }
          for (const s of o.stars) { s.d += s.v * o.t * 7 + 4; if (s.d > 1200) s.d = rnd(20, 100); const x = Math.cos(s.a) * s.d, y = Math.sin(s.a) * s.d, l = Math.min(60, s.d * 0.08 * s.v); c.strokeStyle = 'hsla(' + s.hue + ',90%,80%,' + Math.min(1, s.d / 300) + ')'; c.lineWidth = 1 + s.d / 500; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(s.a) * l, y - Math.sin(s.a) * l); c.stroke(); }
          const r = o.t * 500; c.strokeStyle = 'rgba(255,255,255,' + clamp(1 - o.t / 1.8, 0, 1) + ')'; c.lineWidth = 8; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke();
          c.restore(); } });
    },
    whale(p) {
      const dur = 7.5, o = { t: 0, splashed: 0 }, y0 = HORIZON + 330, apex = HORIZON + 40;
      add({ update(dt) { o.t += dt; const u = o.t / dur; if (u > 0.2 && o.splashed < 1) { o.splashed = 1; splash(lerp(-120, W + 120, 0.2) , y0, 26); LL.Scene.ripple(lerp(-120, W + 120, 0.2), y0 + 4, true); } if (u > 0.8 && o.splashed < 2) { o.splashed = 2; splash(lerp(-120, W + 120, 0.8), y0, 30); LL.Scene.ripple(lerp(-120, W + 120, 0.8), y0 + 4, true); } return o.t < dur; },
        draw(c) {
          const u = o.t / dur, x = lerp(-120, W + 120, u), s = 4 * (u - 0.2) / 0.6 * (1 - (u - 0.2) / 0.6) ; // parabole 0.2 -> 0.8
          const inAir = u > 0.2 && u < 0.8, h = inAir ? Math.sin(((u - 0.2) / 0.6) * Math.PI) : 0, y = y0 - h * (y0 - apex) * 1.3;
          if (!inAir) return;
          const slope = Math.cos(((u - 0.2) / 0.6) * Math.PI) * -1;
          c.save(); c.translate(x, y); c.rotate(-Math.atan(slope * 1.1) * 0.9); c.scale(1.7, 1.7);
          c.fillStyle = '#10243e'; c.beginPath(); c.moveTo(-120, 0); c.bezierCurveTo(-100, -42, 50, -52, 112, -8); c.bezierCurveTo(124, 8, 92, 36, 40, 36); c.bezierCurveTo(-22, 40, -84, 22, -120, 0); c.fill();
          c.beginPath(); c.moveTo(-118, 0); c.bezierCurveTo(-150, -10, -168, -32, -176, -52); c.bezierCurveTo(-150, -44, -140, -30, -130, -22); c.bezierCurveTo(-134, -6, -142, 8, -170, 24); c.bezierCurveTo(-150, 18, -134, 12, -118, 6); c.fill();
          c.fillStyle = '#7ea6d6'; c.beginPath(); c.moveTo(-70, 20); c.bezierCurveTo(-10, 38, 70, 36, 100, 8); c.bezierCurveTo(70, 26, -10, 28, -70, 20); c.fill();
          c.fillStyle = '#fff'; c.beginPath(); c.arc(78, 4, 3.4, 0, 6.283); c.fill();
          c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(160,210,255,0.5)'; c.lineWidth = 3; c.beginPath(); c.moveTo(-100, -14); c.bezierCurveTo(-30, -44, 40, -46, 100, -12); c.stroke();
          c.restore(); } });
    },
    rainbow() {
      const o = { t: 0 };
      add({ update(dt) { o.t += dt; return o.t < 9; },
        draw(c) { const k = o.t < 1.5 ? o.t / 1.5 : o.t > 7 ? (9 - o.t) / 2 : 1; c.save(); c.globalCompositeOperation = 'lighter'; ['#ff4d4d', '#ff9a3d', '#ffe14d', '#5ee06a', '#4db8ff', '#6a6dff', '#b25cff'].forEach((col, i) => { c.globalAlpha = k * (0.42 + 0.1 * Math.sin(o.t * 2 + i)); c.strokeStyle = col; c.lineWidth = 26; c.beginPath(); c.arc(W / 2, HORIZON + 60, 560 - i * 24, Math.PI, 0); c.stroke(); }); c.restore(); } });
    },
  };

  function shell(x, ty) {
    const hue = rnd(0, 360), o = { x, y: HORIZON - 10, vy: -rnd(700, 900), trail: [] };
    add({ update(dt) { o.y += o.vy * dt; o.vy *= 0.985; o.trail.push([o.x, o.y]); if (o.trail.length > 14) o.trail.shift(); if (o.y <= ty || o.vy > -140) { burst(o.x, o.y, hue); return false; } return true; },
      draw(c) { c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffd9a0'; for (let i = 0; i < o.trail.length; i++) { c.globalAlpha = i / o.trail.length * 0.8; c.fillRect(o.trail[i][0] - 1.5, o.trail[i][1], 3, 3); } c.restore(); } });
    window.LL.onFirework && window.LL.onFirework();
  }
  function burst(x, y, hue) {
    const n = 70 + Math.round(rnd(0, 50)), ring = Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(-0.05, 0.05), sp = ring ? 330 : rnd(120, 420), o = { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rnd(1.1, 2), h: hue + rnd(-25, 25) };
      add({ update(dt) { o.life += dt; o.vx *= 0.985; o.vy = o.vy * 0.985 + 160 * dt; o.x += o.vx * dt; o.y += o.vy * dt; return o.life < o.max; },
        draw(c) { const k = 1 - o.life / o.max; c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = k; c.drawImage(GLOW('hsla(' + (o.h | 0) + ',100%,65%,A)'), o.x - 14, o.y - 14, 28, 28); c.restore(); } });
    }
    add({ life: 0, update(dt) { this.life += dt; return this.life < 0.5; }, draw(c) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = (0.5 - this.life) * 1.2; c.drawImage(GLOW('hsla(' + (hue | 0) + ',100%,70%,A)'), x - 160, y - 160, 320, 320); c.restore(); } });
  }
  function lantern(x, text, user) {
    const o = { x, y: HORIZON + rnd(180, 420), vy: -rnd(34, 58), ph: rnd(0, 6.28), a: 0, hue: rnd(18, 48), s: text ? 1.25 : rnd(0.75, 1.05), age: 0 };
    LL.Scene.ripple(o.x, o.y + 10, false);
    add({ update(dt) { o.age += dt; o.y += o.vy * dt; o.x += Math.sin(o.ph += dt * 0.9) * 14 * dt; o.a = Math.min(1, o.age / 1.2) * (o.y < 240 ? Math.max(0, (o.y - 60) / 180) : 1); return o.y > 60; },
      draw(c) {
        const w = 46 * o.s, h = 62 * o.s;
        c.save(); c.translate(o.x, o.y); c.globalAlpha = o.a;
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = o.a * 0.45; c.drawImage(GLOW('rgba(255,170,70,A)'), -w * 1.7, -h * 1.5, w * 3.4, h * 3);
        c.globalAlpha = o.a;
        c.globalCompositeOperation = 'source-over';
        const g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, 'hsl(' + o.hue + ',100%,70%)'); g.addColorStop(1, 'hsl(' + (o.hue - 10) + ',95%,52%)');
        c.fillStyle = g; c.beginPath(); c.moveTo(-w * 0.42, -h / 2); c.lineTo(w * 0.42, -h / 2); c.quadraticCurveTo(w * 0.62, 0, w * 0.46, h / 2); c.lineTo(-w * 0.46, h / 2); c.quadraticCurveTo(-w * 0.62, 0, -w * 0.42, -h / 2); c.fill();
        c.fillStyle = 'rgba(90,40,10,0.85)'; c.fillRect(-w * 0.46, -h / 2 - 3, w * 0.92, 5); c.fillRect(-w * 0.46, h / 2 - 2, w * 0.92, 5);
        c.restore();
        if (text) { c.save(); c.globalAlpha = o.a; c.font = '700 ' + (26) + 'px "Segoe UI",system-ui,sans-serif'; c.textAlign = 'center'; c.fillStyle = '#fff3d6'; c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 8; const t = text.length > 30 ? text.slice(0, 29) + '…' : text; c.fillText(t, o.x, o.y + h * 0.9 + 14); c.restore(); }
      } });
  }
  function label(text, x, y, prefix) {
    const o = { t: 0 };
    add({ update(dt) { o.t += dt; return o.t < 2.4; }, draw(c) { c.save(); c.globalAlpha = Math.min(1, o.t * 3) * Math.max(0, 1 - (o.t - 1.6) / 0.8); c.font = '800 34px "Segoe UI",system-ui,sans-serif'; c.textAlign = 'center'; c.fillStyle = '#fff'; c.shadowColor = '#7fb3ff'; c.shadowBlur = 16; c.fillText((prefix || '') + text, x, y - o.t * 14); c.restore(); } });
  }
  function splash(x, y, n) {
    for (let i = 0; i < n; i++) { const o = { x: x + rnd(-30, 30), y, vx: rnd(-160, 160), vy: -rnd(260, 620), life: 0 }; add({ update(dt) { o.life += dt; o.vy += 900 * dt; o.x += o.vx * dt; o.y += o.vy * dt; return o.life < 1.4 && o.y < y + 20; }, draw(c) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.8 * (1 - o.life / 1.4); c.drawImage(GLOW('rgba(190,225,255,A)'), o.x - 9, o.y - 9, 18, 18); c.restore(); } }); }
  }

  function run(name, params) {
    const f = FXS[name]; if (!f) return;
    params = Object.assign({ tier: 2, mult: 1 }, params || {});
    f(params);
  }
  function frame(dt) {
    ctx.clearRect(0, 0, W, H);
    for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const fn = timers[i].fn; timers.splice(i, 1); try { fn(); } catch (e) { /* ignore */ } } }
    ents = ents.filter((e) => { let alive = false; try { alive = e.update(dt); if (alive) e.draw(ctx); } catch (er) { alive = false; } return alive; });
  }
  function setBudget(b) { budget = b; }
  LL.FX = { init, run, frame, setBudget, burst: (x, y, h) => burst(x, y, h), flash, shake, names: Object.keys(FXS), count: () => ents.length };
})();
