// Annecy Drive - affichage tête haute : compteur (vitesse, compte-tours, rapport) et minicarte.
const TAU = Math.PI * 2, A0 = Math.PI * 0.75, SW = Math.PI * 1.5;

function dial(ctx, cx, cy, R, o) {
  const ang = v => A0 + (v - o.min) / (o.max - o.min) * SW;
  // fond
  let g = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
  g.addColorStop(0, '#1b2438'); g.addColorStop(1, '#070a12');
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(160,190,255,.55)'; ctx.stroke();
  // zone rouge
  if (o.red != null) { ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, ang(o.red), ang(o.max)); ctx.lineWidth = R * 0.06; ctx.strokeStyle = '#ff3b4d'; ctx.stroke(); }
  // graduations
  for (let v = o.min; v <= o.max + 1e-6; v += o.minor) {
    const major = Math.abs(v / o.major - Math.round(v / o.major)) < 1e-6, a = ang(v), c = Math.cos(a), s = Math.sin(a);
    const r1 = R * (major ? 0.74 : 0.8), r2 = R * 0.9;
    ctx.beginPath(); ctx.moveTo(cx + c * r1, cy + s * r1); ctx.lineTo(cx + c * r2, cy + s * r2);
    ctx.lineWidth = major ? 3.5 : 1.6; ctx.strokeStyle = (o.red != null && v >= o.red) ? '#ff6b78' : (major ? '#fff' : 'rgba(255,255,255,.55)'); ctx.stroke();
    if (major) { ctx.font = `600 ${Math.round(R * 0.15)}px "Segoe UI", sans-serif`; ctx.fillStyle = (o.red != null && v >= o.red) ? '#ff8b95' : '#e8eefc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.label(v), cx + c * R * 0.6, cy + s * R * 0.6); }
  }
  ctx.font = `600 ${Math.round(R * 0.11)}px "Segoe UI", sans-serif`; ctx.fillStyle = '#8aa0cc'; ctx.textAlign = 'center'; ctx.fillText(o.unit, cx, cy - R * 0.3);
}
function needle(ctx, cx, cy, R, a, color) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
  ctx.shadowColor = color; ctx.shadowBlur = 12;
  ctx.beginPath(); ctx.moveTo(-R * 0.14, -3.5); ctx.lineTo(R * 0.84, -1.2); ctx.lineTo(R * 0.84, 1.2); ctx.lineTo(-R * 0.14, 3.5); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.075, 0, TAU); ctx.fillStyle = '#d6deef'; ctx.fill();
}

// st : { kmh, rpm, gear, auto, spec, tc, abs, lights, hb, limiter, shiftT }
const disp = { rpm: 0, kmh: 0 };
export function drawSpeedo(cv, st, dt) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height; ctx.clearRect(0, 0, W, H);
  const sp = st.spec, R = H * 0.42, cy = H * 0.5 + 6;
  const rpmMax = Math.ceil((sp.limiter + 200) / 1000) * 1000, kmhMax = Math.ceil((sp.claim.vmax + 25) / 20) * 20;
  const k = 1 - Math.exp(-dt * 18);
  disp.rpm += (st.rpm - disp.rpm) * k; disp.kmh += (st.kmh - disp.kmh) * k;
  const cxL = W * 0.27, cxR = W * 0.73;
  // compte-tours
  dial(ctx, cxL, cy, R, { min: 0, max: rpmMax, major: 1000, minor: 500, red: sp.redline, label: v => String(v / 1000), unit: '× 1000 tr/min' });
  needle(ctx, cxL, cy, R, A0 + Math.min(1.04, disp.rpm / rpmMax) * SW, st.limiter ? '#ffd24a' : '#ff5a3c');
  // rapport engagé (au centre du compte-tours)
  const g = st.gear === -1 ? 'R' : st.gear === 0 ? 'N' : String(st.gear);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(R * 0.62)}px "Segoe UI", sans-serif`; ctx.fillStyle = st.shiftT > 0 ? '#ffb454' : st.gear === -1 ? '#ff6b78' : '#fff'; ctx.fillText(g, cxL, cy + R * 0.32);
  ctx.font = `700 ${Math.round(R * 0.13)}px "Segoe UI", sans-serif`; ctx.fillStyle = st.auto ? '#52e08a' : '#ffb454'; ctx.fillText(st.auto ? 'AUTO' : 'MANUEL', cxL, cy + R * 0.7);
  // compteur de vitesse
  dial(ctx, cxR, cy, R, { min: 0, max: kmhMax, major: 20, minor: 10, red: null, label: v => (v % 40 === 0 || kmhMax <= 200 ? String(v) : ''), unit: 'km/h' });
  needle(ctx, cxR, cy, R, A0 + Math.min(1.04, disp.kmh / kmhMax) * SW, '#3ec1ff');
  ctx.font = `800 ${Math.round(R * 0.5)}px "Segoe UI", sans-serif`; ctx.fillStyle = '#fff'; ctx.fillText(String(Math.round(Math.abs(st.kmh))), cxR, cy + R * 0.42);
  ctx.font = `600 ${Math.round(R * 0.13)}px "Segoe UI", sans-serif`; ctx.fillStyle = '#8aa0cc'; ctx.fillText('km/h', cxR, cy + R * 0.74);
  // voyants
  const ind = [['TC', st.tc, '#52e08a'], ['ABS', st.abs, '#52e08a'], ['PHARES', st.lights, '#4aa8ff'], ['FREIN À MAIN', st.hb, '#ff4d5e'], ['LIMITEUR', st.limiter && (Math.floor(performance.now() / 150) % 2), '#ffd24a']];
  ctx.font = '700 12px "Segoe UI", sans-serif'; let x = W * 0.5, items = ind.length, widths = ind.map(i => ctx.measureText(i[0]).width + 14), tot = widths.reduce((a, b) => a + b, 0) + 6 * (items - 1);
  x = W / 2 - tot / 2; const y = H - 14;
  ind.forEach((it, i) => { ctx.fillStyle = it[1] ? it[2] : 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.roundRect(x, y - 11, widths[i], 22, 8); ctx.fill(); ctx.fillStyle = it[1] ? '#06101c' : 'rgba(255,255,255,.35)'; ctx.textAlign = 'center'; ctx.fillText(it[0], x + widths[i] / 2, y); x += widths[i] + 6; });
}

// ------------------------------------------------------------------ minicarte
export class MiniMap {
  constructor(data) { this.d = data; this.zoom = 0.62; this.bigCanvas = null; this._prep(); }
  _prep() {
    const d = this.d;
    const bb = a => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); z0 = Math.min(z0, a[i + 1]); z1 = Math.max(z1, a[i + 1]); } return [x0, z0, x1, z1]; };
    d.land.forEach(l => { l.bb = bb(l.outer); }); d.waterPolys.forEach(w => { w.bb = bb(w.outer); });
    d.roads.forEach(r => { r.bb = bb(r.p); });
  }
  _path(ctx, a) { for (let i = 0; i < a.length; i += 2) i ? ctx.lineTo(a[i], a[i + 1]) : ctx.moveTo(a[i], a[i + 1]); ctx.closePath(); }
  // dessine la carte vectorielle dans le repère courant du contexte ; view = [x0,z0,x1,z1] en mètres
  _world(ctx, view, detail) {
    const d = this.d, vis = b => !(b[2] < view[0] || b[0] > view[2] || b[3] < view[1] || b[1] > view[3]);
    ctx.fillStyle = '#d9dfcb'; ctx.fillRect(view[0], view[1], view[2] - view[0], view[3] - view[1]);
    const LC = ['#a8c490', '#c5d9a8', '#d3e0b4', '#e2dcb0', '#ece0bd', '#bfe0a8'];
    for (const l of d.land) { if (!vis(l.bb)) continue; ctx.beginPath(); this._path(ctx, l.outer); for (const h of l.holes) this._path(ctx, h); ctx.fillStyle = LC[l.type] || LC[2]; ctx.fill('evenodd'); }
    ctx.fillStyle = '#8fc3e6';
    for (const w of d.waterPolys) { if (!vis(w.bb)) continue; ctx.beginPath(); this._path(ctx, w.outer); for (const h of w.holes) this._path(ctx, h); ctx.fill('evenodd'); }
    if (detail) {
      ctx.fillStyle = '#b4b2ab';
      const C = d.BC, i0 = Math.floor(view[0] / C), i1 = Math.floor(view[2] / C), j0 = Math.floor(view[1] / C), j1 = Math.floor(view[3] / C), seen = new Set();
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = d.bGrid.get(i * 4096 + j); if (!l) continue; for (const b of l) { if (seen.has(b)) continue; seen.add(b); const p = b.p; for (let k = 0; k < p.length; k += 2) k ? ctx.lineTo(p[k], p[k + 1]) : ctx.moveTo(p[k], p[k + 1]); ctx.closePath(); } }
      ctx.fill();
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const W = [5.5, 4.8, 4.2, 3.6, 3, 2.4, 1.6], WC = [8, 7, 6.2, 5.4, 4.6, 3.4, 2.4];
    const sc = detail ? 1 : 2.2 * (this.big ? 1 : 1);
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass === 0 ? '#9a9a95' : '#ffffff';
      for (const cls of [6, 5, 4, 3, 2, 1, 0]) {
        if (!detail && cls >= 5) continue;
        ctx.lineWidth = (pass === 0 ? WC[cls] : W[cls]) * sc; ctx.beginPath();
        for (const r of d.roads) { if (r.cls !== cls || !vis(r.bb) || (r.flags & 2)) continue; const p = r.p; for (let k = 0; k < p.length; k += 2) k ? ctx.lineTo(p[k], p[k + 1]) : ctx.moveTo(p[k], p[k + 1]); }
        ctx.stroke();
      }
    }
  }
  // état : { x, z, psi }, others : [{x,z,name,car}], race : { path (Float32Array), cps, next, color }
  draw(cv, me, others, race, pois) {
    const d = this.d, ctx = cv.getContext('2d'), w = cv.width, h = cv.height, s = this.zoom * (w / 440);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
    const c = Math.cos(me.psi), sn = Math.sin(me.psi), a = -c * s, cc = sn * s, b = -sn * s, dd = -c * s;
    const e = w / 2 - (a * me.x + cc * me.z), f = h / 2 - (b * me.x + dd * me.z);
    ctx.save(); ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2, 0, TAU); ctx.clip();
    ctx.setTransform(a, b, cc, dd, e, f);
    const rad = (w / 2) / s * 1.05;
    this._world(ctx, [me.x - rad, me.z - rad, me.x + rad, me.z + rad], rad < 520);
    // itinéraire de course
    if (race && race.path) {
      ctx.beginPath(); const P = race.path; for (let i = 0; i < P.length; i += 2) i ? ctx.lineTo(P[i], P[i + 1]) : ctx.moveTo(P[i], P[i + 1]);
      ctx.lineWidth = 7 / s * 0.6; ctx.strokeStyle = 'rgba(255,170,40,.9)'; ctx.stroke();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const toS = (x, z) => [a * x + cc * z + e, b * x + dd * z + f];
    const inside = (px, py) => Math.hypot(px - w / 2, py - h / 2) < w / 2 - 6;
    // points d'intérêt
    ctx.font = `600 ${Math.round(w * 0.04)}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    for (const p of pois) { const [px, py] = toS(p.x, p.z); if (!inside(px, py)) continue; ctx.beginPath(); ctx.arc(px, py, w * 0.012, 0, TAU); ctx.fillStyle = '#1c4fb3'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.fillStyle = '#0b2a66'; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 4; ctx.strokeText(p.short || p.name, px, py - w * 0.03); ctx.fillText(p.short || p.name, px, py - w * 0.03); }
    // checkpoints
    if (race && race.cps) race.cps.forEach((cp, i) => {
      if (i < race.next) return; const [px, py] = toS(cp[0], cp[1]); const cur = i === race.next;
      if (inside(px, py)) { ctx.beginPath(); ctx.arc(px, py, w * (cur ? 0.03 : 0.018), 0, TAU); ctx.fillStyle = cur ? '#ffd24a' : 'rgba(255,255,255,.8)'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#7a4b00'; ctx.stroke(); }
      else if (cur) { const ang = Math.atan2(py - h / 2, px - w / 2), rr = w / 2 - 14; ctx.save(); ctx.translate(w / 2 + Math.cos(ang) * rr, h / 2 + Math.sin(ang) * rr); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fillStyle = '#ffd24a'; ctx.fill(); ctx.restore(); }
    });
    // autres joueurs
    for (const o of others) { const [px, py] = toS(o.x, o.z); if (!inside(px, py)) { continue; } ctx.beginPath(); ctx.arc(px, py, w * 0.022, 0, TAU); ctx.fillStyle = o.color || '#ff9f1c'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    ctx.restore();
    // moi
    ctx.save(); ctx.translate(w / 2, h / 2); ctx.beginPath(); ctx.moveTo(0, -w * 0.045); ctx.lineTo(w * 0.032, w * 0.04); ctx.lineTo(0, w * 0.022); ctx.lineTo(-w * 0.032, w * 0.04); ctx.closePath();
    ctx.fillStyle = '#ff3b4d'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.restore();
    ctx.font = `700 ${Math.round(w * 0.05)}px "Segoe UI", sans-serif`; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.textAlign = 'center';
    const nx = w / 2 + Math.sin(me.psi - Math.PI) * 0 + Math.sin(-me.psi + Math.PI) * (w / 2 - 16) * -1 * -1, ny = h / 2 - Math.cos(me.psi - Math.PI) * (w / 2 - 16) * -1;
    // direction du nord à l'écran : vecteur monde (0,-1) -> écran
    const nv = [a * 0 + cc * -1, b * 0 + dd * -1], nl = Math.hypot(nv[0], nv[1]) || 1;
    const npx = w / 2 + nv[0] / nl * (w / 2 - 15), npy = h / 2 + nv[1] / nl * (w / 2 - 15); ctx.strokeText('N', npx, npy + 5); ctx.fillText('N', npx, npy + 5);
  }
  // grande carte : toute la zone, rendue une fois
  bigMap(cv) {
    const d = this.d, S = 1500, sc = S / Math.max(d.W, d.H);
    cv.width = Math.round(d.W * sc); cv.height = Math.round(d.H * sc);
    const ctx = cv.getContext('2d'); this.big = true;
    ctx.setTransform(sc, 0, 0, sc, -d.x0 * sc, -d.z0 * sc);
    this._world(ctx, [d.x0, d.z0, d.x1, d.z1], false);
    ctx.setTransform(1, 0, 0, 1, 0, 0); this.big = false; this.bigScale = sc;
  }
  drawBigOverlay(cv, base, me, others, pois, race) {
    const d = this.d, ctx = cv.getContext('2d'), sc = this.bigScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(base, 0, 0);
    const X = x => (x - d.x0) * sc, Z = z => (z - d.z0) * sc;
    if (race && race.path) { ctx.beginPath(); const P = race.path; for (let i = 0; i < P.length; i += 2) i ? ctx.lineTo(X(P[i]), Z(P[i + 1])) : ctx.moveTo(X(P[i]), Z(P[i + 1])); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,150,0,.95)'; ctx.stroke(); }
    ctx.font = '600 15px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    for (const p of pois) { ctx.beginPath(); ctx.arc(X(p.x), Z(p.z), 6, 0, TAU); ctx.fillStyle = '#1c4fb3'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(p.name, X(p.x), Z(p.z) - 11); ctx.fillStyle = '#0b2a66'; ctx.fillText(p.name, X(p.x), Z(p.z) - 11); }
    for (const o of others) { ctx.beginPath(); ctx.arc(X(o.x), Z(o.z), 7, 0, TAU); ctx.fillStyle = o.color || '#ff9f1c'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#000'; ctx.fillText(o.name, X(o.x), Z(o.z) - 11); }
    ctx.save(); ctx.translate(X(me.x), Z(me.z)); ctx.rotate(Math.PI - me.psi); ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fillStyle = '#ff3b4d'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
  }
  bigToWorld(cv, ev) { const r = cv.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * cv.width, y = (ev.clientY - r.top) / r.height * cv.height; return [x / this.bigScale + this.d.x0, y / this.bigScale + this.d.z0]; }
}
