/* Scène 3D : 5 danseuses VTubeuses originales (modèles construits en code, aucun fichier externe, aucun droit à gérer),
   bibliothèque de mouvements, expressions du visage, cheveux "ressort", danses pilotées par le serveur (événements "stage"). */
import * as THREE from '../vendor/three/three.module.min.js';

const LL = window.LL;
const W = 1080, H = 1250;                      // taille du canvas 3D (posé en bas de la scène 1080x1920)
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ matériaux toon + contour
const grad = new THREE.DataTexture(new Uint8Array([105, 175, 255]), 3, 1, THREE.RedFormat);
grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: grad });
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x2a1832, side: THREE.BackSide });
outlineMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.02;'); };

function part(geo, mat, parent, o) {
  o = o || {};
  const m = new THREE.Mesh(geo, mat);
  if (o.p) m.position.set(o.p[0], o.p[1], o.p[2]);
  if (o.r) m.rotation.set(o.r[0], o.r[1], o.r[2]);
  if (o.s) m.scale.set(o.s[0], o.s[1], o.s[2]);
  if (o.outline !== false) m.add(new THREE.Mesh(geo, outlineMat));
  parent.add(m); return m;
}
const sphere = (r, s) => new THREE.SphereGeometry(r, s || 24, s ? Math.round(s * 0.7) : 16);
const capsule = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 14);
function pivot(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x || 0, y || 0, z || 0); parent.add(g); return g; }

// ------------------------------------------------------------------ visages anime (canvas -> texture), mis en cache
const faceCache = {};
function faceTex(look, expr, open, blink) {
  const key = look.eyes + look.hairDark + look.accessory + '|' + expr + '|' + (open ? 1 : 0) + '|' + (blink ? 1 : 0);
  if (faceCache[key]) return faceCache[key];
  const c = document.createElement('canvas'); c.width = 512; c.height = 400; const x = c.getContext('2d');
  const skin = look.skin, ink = '#2a1832', ex = [146, 366], ey = 234;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const shy = expr === 'shy', angry = expr === 'angry', smug = expr === 'smug', surp = expr === 'surprised', star = expr === 'star', wink = expr === 'wink';
  // joues : dégradé doux
  [[100, 300], [412, 300]].forEach((p) => { const g = x.createRadialGradient(p[0], p[1], 2, p[0], p[1], 52); g.addColorStop(0, shy ? 'rgba(255,80,120,.75)' : 'rgba(255,110,140,.42)'); g.addColorStop(1, 'rgba(255,110,140,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(p[0], p[1], 52, 32, 0, 0, TAU); x.fill(); });
  if (shy) { x.strokeStyle = 'rgba(255,70,110,.55)'; x.lineWidth = 4; [[84, 296], [100, 296], [116, 296], [396, 296], [412, 296], [428, 296]].forEach((p) => { x.beginPath(); x.moveTo(p[0], p[1] - 9); x.lineTo(p[0] - 7, p[1] + 9); x.stroke(); }); }
  // sourcils fins
  x.strokeStyle = look.hairDark; x.lineWidth = 6;
  if (angry) { x.beginPath(); x.moveTo(ex[0] - 54, ey - 108); x.lineTo(ex[0] + 44, ey - 82); x.stroke(); x.beginPath(); x.moveTo(ex[1] + 54, ey - 108); x.lineTo(ex[1] - 44, ey - 82); x.stroke(); }
  else [[ex[0], -1], [ex[1], 1]].forEach(([cx, side]) => { x.beginPath(); const lift = surp ? 16 : shy ? -6 : 0, sk = smug && side > 0 ? -12 : 0; x.moveTo(cx - 56, ey - 104 + 8 + sk); x.quadraticCurveTo(cx, ey - 128 - lift + sk, cx + 58, ey - 106 + sk * 0.5 + (shy ? 4 : 0)); x.stroke(); });
  // yeux anime
  const eye = (cx, closed, side) => {
    x.save(); x.translate(cx, ey); x.scale(1, 1);
    if (closed) { x.strokeStyle = ink; x.lineWidth = 9; x.beginPath(); x.arc(0, 6, 58, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); x.restore(); return; }
    const rx = surp ? 64 : 72, ry = surp ? 92 : angry ? 66 : smug ? 68 : 86, dy = shy ? 14 : 0;
    // blanc de l'œil (amande)
    x.fillStyle = '#fff'; x.beginPath(); x.ellipse(0, 0, rx + 3, ry, 0, 0, TAU); x.fill();
    if (star) {
      x.fillStyle = look.eyes; x.beginPath(); x.ellipse(0, 4, rx - 8, ry - 8, 0, 0, TAU); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, r = i % 2 ? 11 : 34; x.lineTo(Math.cos(a) * r, 4 + Math.sin(a) * r); } x.closePath(); x.fill();
    } else {
      // iris : grand, dégradé sombre en haut -> clair en bas, anneau extérieur
      const ir = surp ? 42 : 58, iry = surp ? 50 : ry - 6, g = x.createLinearGradient(0, dy - iry, 0, dy + iry); g.addColorStop(0, look.hairDark); g.addColorStop(0.38, look.eyes); g.addColorStop(1, '#ffffff');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, dy, ir, iry, 0, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(30,10,50,.55)'; x.lineWidth = 5; x.beginPath(); x.ellipse(0, dy, ir, iry, 0, 0, TAU); x.stroke();
      x.fillStyle = ink; x.beginPath(); x.ellipse(0, dy + 2, surp ? 14 : 21, surp ? 27 : 38, 0, 0, TAU); x.fill();
      // reflets (le détail qui fait "anime")
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(-21, dy - 30, 17, 21, -0.3, 0, TAU); x.fill(); x.beginPath(); x.arc(19, dy + 28, 9, 0, TAU); x.fill();
      x.globalAlpha = 0.55; x.beginPath(); x.ellipse(0, dy + iry - 14, ir - 12, 10, 0, 0, Math.PI); x.fill(); x.globalAlpha = 1;
    }
    // paupière supérieure (expression)
    if (shy || smug || angry) { x.fillStyle = skin; x.beginPath(); const cut = shy ? 0.3 : smug ? 0.42 : 0.26; x.moveTo(-rx - 10, -ry - 12); x.lineTo(rx + 10, -ry - 12); x.lineTo(rx + 10, -ry + ry * 2 * cut + (angry ? (side < 0 ? -10 : 20) : 0)); x.lineTo(-rx - 10, -ry + ry * 2 * cut + (angry ? (side < 0 ? 20 : -10) : 0)); x.closePath(); x.fill(); }
    // trait de cils épais + queue vers l'extérieur + pli de paupière
    x.strokeStyle = ink; x.lineWidth = 13; x.beginPath(); x.ellipse(0, 0, rx + 3, ry, 0, Math.PI * 1.02, Math.PI * 1.98); x.stroke();
    x.lineWidth = 9; x.beginPath(); x.moveTo(side * (rx - 4), -ry * 0.5); x.lineTo(side * (rx + 22), -ry * 0.78); x.stroke();
    x.lineWidth = 3.5; x.beginPath(); for (let i = 0; i < 3; i++) { const a = Math.PI * (1.2 + i * 0.22); x.moveTo(Math.cos(a) * (rx + 3), Math.sin(a) * ry); x.lineTo(Math.cos(a) * (rx + 17), Math.sin(a) * (ry + 14)); } x.stroke();
    x.strokeStyle = 'rgba(40,20,60,.35)'; x.lineWidth = 3; x.beginPath(); x.ellipse(0, -6, rx + 8, ry + 10, 0, Math.PI * 1.15, Math.PI * 1.85); x.stroke();
    x.lineWidth = 3; x.strokeStyle = 'rgba(60,30,60,.5)'; x.beginPath(); x.ellipse(0, 0, rx, ry - 2, 0, Math.PI * 0.12, Math.PI * 0.88); x.stroke();
    x.restore();
  };
  eye(ex[0], blink || wink, -1); eye(ex[1], blink, 1);
  // lunettes (Sora)
  if (look.accessory === 'glasses') { x.strokeStyle = '#25345c'; x.lineWidth = 8; [ex[0], ex[1]].forEach((cx) => { x.beginPath(); x.roundRect(cx - 78, ey - 88, 156, 160, 46); x.stroke(); x.fillStyle = 'rgba(190,225,255,.16)'; x.fill(); x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 4; x.beginPath(); x.arc(cx - 36, ey - 40, 26, Math.PI * 1.1, Math.PI * 1.5); x.stroke(); x.strokeStyle = '#25345c'; x.lineWidth = 8; }); x.beginPath(); x.moveTo(ex[0] + 78, ey - 14); x.lineTo(ex[1] - 78, ey - 14); x.stroke(); }
  // pansement (Rin)
  if (look.accessory === 'headband') { x.fillStyle = '#fff6e8'; x.strokeStyle = '#d9b99a'; x.lineWidth = 3; x.save(); x.translate(392, 332); x.rotate(-0.5); x.fillRect(-24, -8, 48, 16); x.strokeRect(-24, -8, 48, 16); x.restore(); }
  // nez + bouche (petits)
  x.fillStyle = 'rgba(170,90,80,.5)'; x.beginPath(); x.ellipse(256, 308, 5, 3.5, 0, 0, TAU); x.fill();
  x.strokeStyle = ink; x.fillStyle = '#d9486a'; x.lineWidth = 6; const my = 346, mx = 256;
  if (star || (expr === 'happy' && open) || surp || (angry && open)) {
    x.beginPath(); if (surp) x.ellipse(mx, my + 4, 15, 19, 0, 0, TAU); else { x.moveTo(mx - 32, my - 8); x.quadraticCurveTo(mx, my + 46, mx + 32, my - 8); x.closePath(); } x.fill(); x.stroke();
    if (!surp) { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(mx - 26, my - 6); x.quadraticCurveTo(mx, my + 2, mx + 26, my - 6); x.lineTo(mx + 24, my + 2); x.quadraticCurveTo(mx, my + 8, mx - 24, my + 2); x.closePath(); x.fill(); x.fillStyle = '#ff9fb4'; x.beginPath(); x.ellipse(mx, my + 17, 14, 7, 0, 0, TAU); x.fill(); }
  } else if (shy) { x.beginPath(); x.moveTo(mx - 20, my); for (let i = 0; i <= 4; i++) x.lineTo(mx - 20 + i * 10, my + (i % 2 ? 6 : -2)); x.stroke(); if (open) { x.fillStyle = '#d9486a'; x.beginPath(); x.ellipse(mx, my + 7, 10, 9, 0, 0, TAU); x.fill(); x.stroke(); } }
  else if (angry) { x.beginPath(); x.moveTo(mx - 26, my + 3); x.lineTo(mx + 26, my - 2); x.stroke(); }
  else if (smug) { x.beginPath(); x.moveTo(mx - 26, my + 2); x.quadraticCurveTo(mx + 8, my + 20, mx + 32, my - 10); x.stroke(); }
  else if (open) { x.beginPath(); x.ellipse(mx, my + 5, 13, 15, 0, 0, TAU); x.fill(); x.stroke(); }
  else { x.beginPath(); x.moveTo(mx - 22, my - 2); x.quadraticCurveTo(mx, my + 20, mx + 22, my - 2); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (faceCache[key] = t);
}

// ------------------------------------------------------------------ cheveux : texture dégradée avec reflet ("anneau d'ange") + mèches effilées
const hairTexCache = {};
function hairTex(L, kind) {
  const key = L.hair + L.hairDark + kind; if (hairTexCache[key]) return hairTexCache[key];
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
  const hi = new THREE.Color(L.hair).lerp(new THREE.Color(0xffffff), 0.55).getStyle(), mid = L.hair, dk = L.hairDark;
  if (kind === 'cap') { g.addColorStop(0, dk); g.addColorStop(0.18, mid); g.addColorStop(0.36, hi); g.addColorStop(0.44, mid); g.addColorStop(0.8, mid); g.addColorStop(1, dk); }
  else { g.addColorStop(0, dk); g.addColorStop(0.1, mid); g.addColorStop(0.28, hi); g.addColorStop(0.4, mid); g.addColorStop(0.85, mid); g.addColorStop(1, hi); }   // mèche : racine en haut de la texture, pointe plus claire
  x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (hairTexCache[key] = t);
}
const thinOutline = new THREE.MeshBasicMaterial({ color: 0x2a1832, side: THREE.BackSide });
thinOutline.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.009;'); };
function lockGeo(len, w) { const pts = []; for (let i = 10; i >= 0; i--) { const t = i / 10; pts.push(new THREE.Vector2(Math.max(0.004, w * (Math.sin(Math.PI * Math.pow(t, 0.55)) * 0.92 + 0.12 * (1 - t))), -t * len)); } return new THREE.LatheGeometry(pts, 10); }   // de la pointe (bas) vers la racine (haut)
// tête anime : sphère dont le bas est resserré en menton
function deformHead(g, R) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const t = y < 0 ? clamp(-y / R, 0, 1) : 0; if (t > 0) { const k = 1 - 0.27 * Math.pow(t, 1.5); x *= k; z *= k * 0.97; y *= 1 + 0.1 * t; } p.setXYZ(i, x, y, z); } g.computeVertexNormals(); return g; }

// ------------------------------------------------------------------ construction d'un personnage (silhouette anime élancée, tenue de scène)
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR'];
const HIP_Y = 1.44;
function buildGirl(cfg) {
  const L = cfg.look, root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const skin = toon(L.skin), top = toon(L.outfit), top2 = toon(L.outfit2), shoes = toon(L.shoes), white = toon(0xffffff), sock = toon(L.outfitStyle === 'jacket_scarf' ? 0x2a2a34 : 0xffffff);
  const style = L.outfitStyle || 'idol_bow', b = {};
  const dbl = (m) => { const c = m.clone(); c.side = THREE.DoubleSide; return c; };
  b.hips = pivot(body, 0, HIP_Y, 0);
  part(sphere(0.17), top2, b.hips, { p: [0, 0.01, 0], s: [1.15, 0.78, 0.9] });
  // jupe évasée + volant
  const long = style === 'sundress', hem = long ? -0.62 : -0.42, hr = long ? 0.5 : 0.44;
  const skirtPts = [[0.17, 0.06], [0.24, -0.04], [0.34, hem * 0.55], [hr, hem]].map((v) => new THREE.Vector2(v[0], v[1]));
  part(new THREE.LatheGeometry(skirtPts, 30), dbl(top2), b.hips, {});
  part(new THREE.TorusGeometry(hr - 0.01, 0.022, 8, 36), toon(L.outfit), b.hips, { p: [0, hem, 0], r: [Math.PI / 2, 0, 0] });
  if (style === 'star_idol' || style === 'idol_bow') part(new THREE.TorusGeometry(hr - 0.1, 0.018, 8, 36), toon(L.outfit), b.hips, { p: [0, hem * 0.55, 0], r: [Math.PI / 2, 0, 0] });
  // jambes longues, chaussettes, bottines
  [['L', 1], ['R', -1]].forEach(([n, s]) => {
    b['leg' + n] = pivot(b.hips, 0.085 * s, -0.03, 0);
    part(capsule(0.074, 0.48), skin, b['leg' + n], { p: [0, -0.31, 0] });
    b['shin' + n] = pivot(b['leg' + n], 0, -0.64, 0);
    part(capsule(0.058, 0.46), skin, b['shin' + n], { p: [0, -0.27, 0] });
    part(capsule(0.066, 0.38), sock, b['shin' + n], { p: [0, -0.3, 0] });
    part(sphere(0.085), shoes, b['shin' + n], { p: [0, -0.62, 0.05], s: [1, 0.72, 1.85] });
    part(capsule(0.07, 0.1), shoes, b['shin' + n], { p: [0, -0.56, -0.005] });
  });
  // buste : taille fine, épaules étroites
  b.spine = pivot(b.hips, 0, 0.06, 0); part(capsule(0.115, 0.14), top, b.spine, { p: [0, 0.12, 0], s: [1, 1, 0.82] });
  b.chest = pivot(b.spine, 0, 0.26, 0); part(capsule(0.138, 0.16), top, b.chest, { p: [0, 0.13, 0], s: [1.04, 1, 0.78] });
  part(new THREE.TorusGeometry(0.115, 0.022, 8, 24), top2, b.spine, { p: [0, 0.04, 0], r: [Math.PI / 2, 0, 0], s: [1, 0.8, 1] });                 // ceinture
  // bras fins, mitaines pour Rin
  const glove = style === 'jacket_scarf';
  [['L', 1], ['R', -1]].forEach(([n, s]) => {
    b['arm' + n] = pivot(b.chest, 0.19 * s, 0.3, 0);
    part(sphere(0.062), top, b['arm' + n], {});
    part(capsule(0.05, 0.27), top, b['arm' + n], { p: [0, -0.2, 0] });
    b['fore' + n] = pivot(b['arm' + n], 0, -0.4, 0);
    part(capsule(0.04, 0.3), skin, b['fore' + n], { p: [0, -0.2, 0] });
    part(capsule(0.046, 0.14), glove ? top2 : skin, b['fore' + n], { p: [0, -0.34, 0], outline: !glove });
    part(sphere(0.052), glove ? top2 : skin, b['fore' + n], { p: [0, -0.44, 0] });
    if (style === 'idol_bow' || style === 'star_idol') part(sphere(0.082), top, b['arm' + n], { p: [0.01 * s, -0.03, 0], s: [1.1, 1.0, 1.1] });   // manche bouffante
  });
  // cou + tête
  b.neck = pivot(b.chest, 0, 0.4, 0); part(capsule(0.042, 0.08), skin, b.neck, { p: [0, 0.03, 0], outline: false });
  b.head = pivot(b.neck, 0, 0.1, 0);
  const R = 0.285, HC = 0.25, hs = [1.0, 1.0, 0.96];
  const headMesh = part(deformHead(new THREE.SphereGeometry(R, 48, 36), R), skin, b.head, { p: [0, HC, 0], s: hs });
  part(sphere(0.022), skin, b.head, { p: [0, HC - 0.03, R * 0.97], outline: false });
  [1, -1].forEach((s) => part(sphere(0.045), skin, b.head, { p: [0.28 * s, HC - 0.02, -0.01], s: [0.55, 1, 0.8] }));                       // oreilles
  const face = new THREE.Mesh(deformHead(new THREE.SphereGeometry(R * 1.012, 48, 32, Math.PI / 2 - 0.95, 1.9, Math.PI / 2 - 0.62, 1.34), R), new THREE.MeshBasicMaterial({ map: faceTex(L, 'happy', false, false), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  face.position.set(0, HC, 0); face.scale.set(hs[0], hs[1], hs[2]); b.head.add(face);
  // ---- cheveux
  const hair = pivot(b.head, 0, HC, 0), capMat = new THREE.MeshToonMaterial({ map: hairTex(L, 'cap'), gradientMap: grad }), lockMat = new THREE.MeshToonMaterial({ map: hairTex(L, 'lock'), gradientMap: grad });
  const tails = [];
  const cap = part(new THREE.SphereGeometry(R * 1.09, 44, 30, 0, TAU, 0, Math.PI * 0.55), capMat, hair, { r: [-0.34, 0, 0], p: [0, 0.015, -0.015], s: [1.02, 1, 1.03] });
  part(sphere(R * 1.02, 24), capMat, hair, { p: [0, -0.05, -0.1], s: [1.1, 1.05, 0.92] });
  // mèche pivotante (racine en haut) : physique "ressort"
  const lock = (x, y, z, len, w, rz, rx, ry, outlined) => { const g = pivot(hair, x, y, z); g.rotation.set(rx || 0, ry || 0, rz || 0); const m = new THREE.Mesh(lockGeo(len, w), lockMat); m.scale.set(1, 1, 0.38); g.add(m); if (outlined !== false) { const o = new THREE.Mesh(lockGeo(len, w), thinOutline); o.scale.set(1, 1, 0.38); g.add(o); } tails.push(g); return g; };
  // frange : mèches pointues posées sur le front
  for (let i = 0; i < 9; i++) { const k = (i - 4), phi = k * 0.22, th = 0.3 * Math.PI, rr = R * 1.1; const g = lock(Math.sin(phi) * rr * Math.sin(th) + 0.015 * k, Math.cos(th) * rr + 0.01, Math.cos(phi) * rr * Math.sin(th), 0.2 + (Math.abs(k) % 2) * 0.05 - Math.abs(k) * 0.008, 0.07, -k * 0.05 + 0.05, -0.55, k * 0.15 * 0, i % 2 === 0); tails.splice(tails.indexOf(g), 1); g.rotation.y = phi * 0.9; }
  // mèches latérales longues qui encadrent le visage
  const ST = L.style;
  if (ST !== 'bob') { lock(0.26, 0.0, 0.1, ST === 'twintails' ? 0.8 : 0.95, 0.1, -0.06, 0.05); lock(-0.26, 0.0, 0.1, ST === 'twintails' ? 0.8 : 0.95, 0.1, 0.06, 0.05); }
  if (ST === 'long' || ST === 'twintails') { for (let i = 0; i < 6; i++) { const a = (i - 2.5) * 0.36; lock(Math.sin(a) * 0.22, -0.02, -0.18 - Math.cos(a) * 0.08, 1.35 - Math.abs(i - 2.5) * 0.12, 0.13, Math.sin(a) * 0.1, 0.06, 0); } }
  if (ST === 'twintails') { lock(0.36, 0.12, -0.12, 1.0, 0.12, -0.18, 0); lock(-0.36, 0.12, -0.12, 1.0, 0.12, 0.18, 0); }
  if (ST === 'ponytail') { for (let i = 0; i < 4; i++) lock((i - 1.5) * 0.06, 0.22, -0.34, 1.35 - i * 0.04, 0.1, (i - 1.5) * 0.08, 0.45); part(sphere(0.055), top2, hair, { p: [0, 0.2, -0.32] }); lock(0.27, -0.02, 0.0, 0.5, 0.09, -0.08, 0); lock(-0.27, -0.02, 0.0, 0.5, 0.09, 0.08, 0); }
  if (ST === 'bob') { lock(0.27, -0.02, 0.08, 0.5, 0.12, -0.07, 0); lock(-0.27, -0.02, 0.08, 0.5, 0.12, 0.07, 0); lock(0.2, -0.04, -0.2, 0.55, 0.14, -0.03, 0.05); lock(-0.2, -0.04, -0.2, 0.55, 0.14, 0.03, 0.05); lock(0, -0.04, -0.24, 0.55, 0.16, 0, 0.05); }
  if (ST === 'buns') { [0.17, -0.17].forEach((x) => part(sphere(0.11), capMat, hair, { p: [x, 0.31, -0.1] })); for (let i = 0; i < 4; i++) lock((i - 1.5) * 0.12, -0.02, -0.2, 0.75, 0.1, 0, 0.08); }
  // accessoires
  const acc = L.accessory;
  if (acc === 'ribbon') { [1, -1].forEach((s) => part(sphere(0.07), toon(0x9fd8ff), hair, { p: [0.2 + 0.09 * s, 0.26, 0.05], s: [1.3, 0.9, 0.5], r: [0, 0, s * 0.5] })); part(sphere(0.035), toon(0x6fb8ff), hair, { p: [0.2, 0.26, 0.07] }); }
  if (acc === 'headband') { part(new THREE.TorusGeometry(R * 1.04, 0.026, 8, 40, Math.PI * 0.8), toon(0xd93a32), hair, { p: [0, 0.01, 0], r: [-0.5, 0, Math.PI * 0.1] }); part(new THREE.BoxGeometry(0.13, 0.06, 0.02), toon(0xcfd3da), hair, { p: [0, 0.16, R * 1.0], r: [-0.35, 0, 0] }); }
  if (acc === 'flower') { for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; part(sphere(0.05), toon(0xffffff), hair, { p: [-0.25 + Math.cos(a) * 0.07, 0.2 + Math.sin(a) * 0.07, 0.2], s: [1, 1, 0.5] }); } part(sphere(0.04), toon(0xffd24a), hair, { p: [-0.25, 0.2, 0.22] }); }
  if (acc === 'star') { const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 0.035 : 0.085; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } sh.closePath(); const sg = new THREE.ExtrudeGeometry(sh, { depth: 0.025, bevelEnabled: false }); [[-0.18, 0.27, 0.15], [0.18, 0.27, 0.15]].forEach((p) => part(sg, toon(0xffffff), hair, { p, r: [0, 0, 0.3] })); const st = part(sg, toon(0xffd24a), b.chest, { p: [0, 0.2, 0.14], s: [1.1, 1.1, 1.1] }); }
  // tenue : détails par style
  if (style === 'idol_bow') { part(new THREE.TorusGeometry(0.125, 0.034, 8, 24), toon(0xffffff), b.chest, { p: [0, 0.31, 0.0], r: [Math.PI / 2, 0, 0], s: [1.1, 1, 1] }); [1, -1].forEach((s) => part(sphere(0.085), toon(0xff7fb0), b.chest, { p: [0.09 * s, 0.22, 0.14], s: [1.4, 0.8, 0.6], r: [0, 0, s * 0.45] })); part(sphere(0.045), toon(0xff4f90), b.chest, { p: [0, 0.22, 0.15] }); }
  if (style === 'jacket_scarf') { part(new THREE.TorusGeometry(0.13, 0.05, 10, 24), toon(0xc2334a), b.chest, { p: [0, 0.36, 0], r: [Math.PI / 2, 0, 0], s: [1.15, 1, 1] }); const tail = pivot(b.chest, 0.07, 0.34, 0.1); tail.rotation.set(0.1, 0, 0.12); part(capsule(0.05, 0.3), toon(0xc2334a), tail, { p: [0, -0.18, 0], s: [1, 1, 0.4] }); tails.push(tail); part(capsule(0.15, 0.16), toon(0x25252e), b.chest, { p: [0, 0.14, 0], s: [1.14, 1, 0.9] }); }
  if (style === 'sundress') { part(new THREE.TorusGeometry(0.12, 0.03, 8, 24), toon(0xffffff), b.chest, { p: [0, 0.29, 0], r: [Math.PI / 2, 0, 0], s: [1.2, 1, 1] }); part(sphere(0.04), toon(0xffe27a), b.chest, { p: [0, 0.2, 0.13] }); }
  if (style === 'tech_coat') { [0.1, -0.1].forEach((x) => { const g = pivot(b.spine, x, 0.04, -0.06); part(capsule(0.065, 0.36), toon(0xffffff), g, { p: [0, -0.2, 0], s: [1, 1, 0.4] }); }); part(new THREE.TorusGeometry(0.12, 0.028, 8, 24), toon(L.outfit2), b.chest, { p: [0, 0.3, 0], r: [Math.PI / 2, 0, 0], s: [1.15, 1, 1] }); part(new THREE.BoxGeometry(0.07, 0.07, 0.02), toon(0x6ab7ff), b.chest, { p: [0.08, 0.2, 0.14] }); }
  return { root, body, b, face, hair, tails, cfg, look: L, hipY: HIP_Y };
}

// ------------------------------------------------------------------ bibliothèque de mouvements
// Chaque mouvement remplit la pose cible P (angles en radians) ; c.gb = temps musical continu (temps), c.u = progression 0..1 du mouvement, c.A = amplitude.
// Repère : personnage face à +Z ; armL / legL côté +X ; bras vers le bas = repos ; rot.z>0 écarte le côté gauche ; rot.x<0 lève vers l'avant.
const S = (c, f, ph) => Math.sin((c.gb * f + (ph || 0)) * TAU);
const C = (c, f, ph) => Math.cos((c.gb * f + (ph || 0)) * TAU);
const ease = (t) => t * t * (3 - 2 * t);
const MOVES = {
  idle(c, P) { const s = S(c, 0.5), bo = Math.abs(S(c, 0.5)); P.y = bo * 0.04 * c.A; P.hips[2] = s * 0.06 * c.A; P.chest[2] = -s * 0.04 * c.A; P.head[2] = s * 0.07 * c.A; P.armL = [-0.05, 0, 0.18 + s * 0.1 * c.A]; P.armR = [-0.05, 0, -0.18 + s * 0.1 * c.A]; P.foreL[0] = P.foreR[0] = -0.25; },
  sway(c, P) { const s = S(c, 0.5), k = c.A; P.x = s * 0.1 * k; P.y = Math.abs(C(c, 0.5)) * 0.03 * k; P.hips[2] = s * 0.1 * k; P.hips[1] = s * 0.1 * k; P.chest[2] = -s * 0.08 * k; P.head[2] = s * 0.12 * k; P.head[1] = -s * 0.1 * k; P.armL = [-0.15, 0, 0.35 + s * 0.4 * k]; P.armR = [-0.15, 0, -0.35 + s * 0.4 * k]; P.foreL[0] = P.foreR[0] = -0.35; P.legL[2] = Math.max(0, s) * 0.12 * k; P.legR[2] = -Math.max(0, -s) * 0.12 * k; },
  bounce(c, P) { const d = 0.5 + 0.5 * C(c, 1), k = c.A; P.y = -d * 0.1 * k; P.legL[0] = P.legR[0] = -0.2 * d * k; P.shinL[0] = P.shinR[0] = 0.4 * d * k; P.spine[0] = 0.08 * d; P.head[0] = -0.1 * d; const a = S(c, 0.5); P.armL = [-1.2 + a * 0.3, 0, 0.3]; P.armR = [-1.2 - a * 0.3, 0, -0.3]; P.foreL[0] = P.foreR[0] = -1.5; P.chest[1] = a * 0.15; },
  wave(c, P) { const w = S(c, 2); P.armR = [-0.1, 0, -2.05 + w * 0.1]; P.foreR = [0, 0, -0.45 + w * 0.7]; P.armL = [-0.1, 0, 0.25]; P.head[2] = 0.18 * c.A; P.head[1] = 0.1; P.hips[2] = S(c, 0.5) * 0.05; P.y = Math.abs(S(c, 0.5)) * 0.03; },
  heart(c, P) { const p = ease(clamp(c.u * 4, 0, 1)), s = S(c, 0.5); P.armL = [-0.2 - 0.75 * p, 0, 0.25 + 0.55 * p]; P.armR = [-0.2 - 0.75 * p, 0, -(0.25 + 0.55 * p)]; P.foreL = [-0.7 * p, 0, -1.05 * p]; P.foreR = [-0.7 * p, 0, 1.05 * p]; P.head[2] = s * 0.14; P.head[0] = 0.08 * p; P.hips[2] = s * 0.07; P.y = Math.abs(C(c, 0.5)) * 0.04; P.legL[0] = P.legR[0] = -0.05; },
  spin(c, P) { const p = ease(clamp(c.u * 1.15, 0, 1)); P.yaw = p * TAU; P.y = Math.sin(p * Math.PI) * 0.18; P.armL = [0, 0, 1.15]; P.armR = [0, 0, -1.15]; P.foreL[0] = P.foreR[0] = -0.2; P.legL[0] = -0.2 * Math.sin(p * Math.PI); P.shinL[0] = 0.5 * Math.sin(p * Math.PI); },
  clap(c, P) { const k = 0.5 + 0.5 * Math.sin(c.gb * TAU * 2); P.armL = [-1.25, 0, 0.15 + 0.35 * k]; P.armR = [-1.25, 0, -0.15 - 0.35 * k]; P.foreL = [-1.2, 0.0, 0.0]; P.foreR = [-1.2, 0.0, 0.0]; P.y = Math.abs(S(c, 1)) * 0.05; P.head[2] = S(c, 0.5) * 0.1; P.legL[2] = 0.08; P.legR[2] = -0.08; },
  point(c, P) { const side = Math.floor(c.gb * 2) % 2 ? 1 : -1, s = S(c, 1); const up = side > 0 ? 'armL' : 'armR'; P[up] = [-0.3, 0, side * 2.15]; P[side > 0 ? 'armR' : 'armL'] = [-0.4, 0, -side * 0.45]; P.chest[2] = -side * 0.12; P.hips[2] = side * 0.08; P.head[2] = side * 0.18; P.y = Math.abs(s) * 0.06; P.x = side * 0.06; },
  cheer(c, P) { const j = Math.abs(Math.sin(c.gb * Math.PI)), k = c.A; P.y = j * 0.26 * k; P.armL = [-0.1, 0, 2.25]; P.armR = [-0.1, 0, -2.25]; P.foreL = [0, 0, 0.5]; P.foreR = [0, 0, -0.5]; P.head[0] = -0.2; P.chest[0] = -0.12; P.legL[0] = -0.2 * j; P.legR[0] = 0.1 * j; P.shinL[0] = 0.5 * j; P.shinR[0] = 0.3 * j; },
  punch(c, P) { const ph = (c.gb * 2) % 2, side = Math.floor(c.gb * 2) % 2 ? 1 : -1, pu = Math.sin(Math.min(1, ph) * Math.PI), k = c.A; P.y = -0.09 + Math.abs(S(c, 1)) * 0.03; P.legL = [-0.1, 0, 0.32]; P.legR = [-0.1, 0, -0.32]; P.shinL[0] = P.shinR[0] = 0.35; P.spine[1] = side * 0.4 * pu * k; P.chest[1] = side * 0.25 * pu; P.armL = [-1.0, 0, 0.35]; P.armR = [-1.0, 0, -0.35]; P.foreL = [-1.6, 0, 0]; P.foreR = [-1.6, 0, 0]; const arm = side > 0 ? 'armL' : 'armR', fo = side > 0 ? 'foreL' : 'foreR'; P[arm] = [-1.45 * (0.6 + 0.4 * pu), 0, side * 0.1]; P[fo] = [-1.6 + 1.5 * pu, 0, 0]; P.head[1] = -side * 0.2 * pu; },
  flex(c, P) { const p = 0.5 + 0.5 * Math.sin(c.gb * TAU), k = c.A; P.y = -0.04 + Math.abs(S(c, 0.5)) * 0.04; P.armL = [-0.2, 0, 1.45]; P.armR = [-0.2, 0, -1.45]; P.foreL = [0, 0, 1.4 + 0.2 * p]; P.foreR = [0, 0, -(1.4 + 0.2 * p)]; P.legL[2] = 0.25; P.legR[2] = -0.25; P.chest[0] = -0.12; P.head[2] = S(c, 0.5) * 0.12 * k; },
  shy(c, P) { const s = S(c, 0.5); P.y = -0.01 + Math.abs(s) * 0.015; P.hips[2] = s * 0.05; P.armL = [-0.55, 0, 0.22]; P.armR = [-0.55, 0, -0.22]; P.foreL = [-1.75, 0, 0.55]; P.foreR = [-1.75, 0, -0.55]; P.head = [0.28, s * 0.12, 0.18 + s * 0.06]; P.spine[0] = 0.1; P.legL[2] = -0.05; P.legR[2] = 0.05; P.legL[1] = 0.12; P.legR[1] = -0.12; P.shinL[0] = P.shinR[0] = 0.08; },
  think(c, P) { const ph = (c.gb % 4) / 4, eureka = ph > 0.62, s = S(c, 0.5); P.y = Math.abs(s) * 0.02; P.head = [0.1, 0.18, eureka ? -0.12 : 0.16]; P.hips[2] = s * 0.04; if (!eureka) { P.armR = [-1.25, 0, -0.25]; P.foreR = [-2.35, 0, -0.2]; P.armL = [-0.8, 0, 0.5]; P.foreL = [-1.9, 0, -0.2]; P.chest[1] = 0.08; } else { P.armR = [-0.1, 0, -2.15]; P.foreR = [0, 0, -0.3]; P.armL = [-0.3, 0, 0.35]; P.y = 0.07 * Math.abs(S(c, 1)); P.head[0] = -0.15; } },
  curtsy(c, P) { const d = 0.5 - 0.5 * Math.cos(Math.min(1, c.u * 2) * Math.PI) * (c.u < 0.5 ? 1 : 0) + (c.u >= 0.5 ? 0.5 + 0.5 * Math.cos(Math.min(1, (c.u - 0.5) * 2) * Math.PI) * 0 : 0); const dip = Math.sin(clamp(c.u, 0, 1) * Math.PI); P.y = -0.14 * dip; P.legL[0] = -0.25 * dip; P.legR = [0.45 * dip, 0, -0.35 * dip]; P.shinL[0] = 0.5 * dip; P.shinR[0] = 0.7 * dip; P.spine[0] = 0.28 * dip; P.head[0] = 0.18 * dip; P.armL = [-0.1, 0, 0.55 + 0.2 * dip]; P.armR = [-0.1, 0, -(0.55 + 0.2 * dip)]; P.foreL = [-0.5, 0, -0.2]; P.foreR = [-0.5, 0, 0.2]; },
  wiggle(c, P) { const s = S(c, 1), k = c.A; P.x = s * 0.08; P.hips[2] = s * 0.2 * k; P.hips[1] = s * 0.2; P.chest[2] = -s * 0.15; P.head[2] = s * 0.2; P.y = Math.abs(C(c, 1)) * 0.05; P.armL = [-0.2, 0, 0.85]; P.armR = [-0.2, 0, -0.85]; P.foreL = [-0.3, 0, -1.15]; P.foreR = [-0.3, 0, 1.15]; P.legL[2] = 0.08; P.legR[2] = -0.08; },
  robot(c, P) { const st = Math.floor(c.gb * 2) % 4, q = (a) => a; P.y = 0; P.head = [0, [0.5, 0, -0.5, 0][st], 0]; P.chest[1] = [0.2, 0, -0.2, 0][st]; const poses = [[[0, 0, 1.55], [0, 0, 1.55]], [[-1.55, 0, 0.1], [-1.55, 0, 0.1]], [[0, 0, 1.55], [-1.55, 0, 0.1]], [[-1.55, 0, 0.1], [0, 0, 1.55]]][st]; P.armL = poses[0]; P.armR = [poses[1][0], 0, -poses[1][2]]; P.foreL = [st % 2 ? 0 : 0, 0, st % 2 ? 0 : 1.57]; P.foreR = [0, 0, st % 2 ? 0 : -1.57]; P.legL[2] = 0.1; P.legR[2] = -0.1; },
  swan(c, P) { const s = S(c, 0.25), p = 0.5 + 0.5 * s; P.armL = [-0.15, 0, 0.5 + 1.6 * p]; P.armR = [-0.15, 0, -(0.5 + 1.6 * (1 - p))]; P.foreL = [-0.3, 0, 0.5 + 0.5 * p]; P.foreR = [-0.3, 0, -(0.5 + 0.5 * (1 - p))]; P.hips[2] = s * 0.08; P.chest[2] = -s * 0.1; P.head[2] = -s * 0.15; P.head[0] = -0.05; P.y = 0.03 + 0.03 * Math.abs(S(c, 0.5)); P.legR[0] = -0.1 * (1 - p); P.legL[0] = -0.1 * p; P.shinL[0] = 0.15 * p; P.shinR[0] = 0.15 * (1 - p); },
  rest(c, P) { const b = S(c, 0.4); P.y = -0.12; P.spine[0] = 0.5 + b * 0.04; P.head[0] = 0.35; P.armL = [-0.5, 0, 0.3]; P.armR = [-0.5, 0, -0.3]; P.foreL[0] = P.foreR[0] = -0.7; P.legL[0] = P.legR[0] = -0.3; P.shinL[0] = P.shinR[0] = 0.6; },
};
const SIGNATURE_IDLE = { mika: 'shy', rin: 'punch', hana: 'sway', sora: 'sway', yuzu: 'bounce' };
function newPose() { const z = () => [0, 0, 0]; return { x: 0, y: 0, z: 0, yaw: 0, hips: z(), spine: z(), chest: z(), neck: z(), head: z(), armL: [0, 0, 0.12], armR: [0, 0, -0.12], foreL: [-0.12, 0, 0], foreR: [-0.12, 0, 0], legL: z(), legR: z(), shinL: z(), shinR: z() }; }
function mirrorPose(P) { const sw = (a, b) => { const t = P[a]; P[a] = [t[0], -t[1], -t[2]]; const u = P[b]; P[b] = [u[0], -u[1], -u[2]]; const x = P[a]; P[a] = P[b]; P[b] = x; }; sw('armL', 'armR'); sw('foreL', 'foreR'); sw('legL', 'legR'); sw('shinL', 'shinR'); ['hips', 'spine', 'chest', 'neck', 'head'].forEach((k) => { P[k] = [P[k][0], -P[k][1], -P[k][2]]; }); P.x = -P.x; P.yaw = -P.yaw; }

// ------------------------------------------------------------------ la scène
class Stage {
  constructor(canvas, cfgGirls, q, modelOverride) {
    this.modelOverride = modelOverride; this.q = q; this.girlsCfg = cfgGirls; this.t0 = performance.now(); this.bpm = 118; this.beatMs = 60000 / 118; this.clock = 0; this.debug = null;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    this.renderer.setPixelRatio(1); this.renderer.setSize(Math.round(W * q), Math.round(H * q), false); this.renderer.setClearColor(0x000000, 0); this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, W / H, 0.1, 60); this.camera.position.set(0, 3.4, 10.9); this.camera.lookAt(0, 2.0, 0);
    this.scene.add(new THREE.HemisphereLight(0xfff0ff, 0x6a4a9a, 1.55));
    this.key = new THREE.DirectionalLight(0xffffff, 2.2); this.key.position.set(-3, 6, 8); this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0xff7ad9, 2.4); this.rim.position.set(3, 4, -6); this.scene.add(this.rim);
    this.girls = {}; this.order = [];
    const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(10,0,30,.65)'); g.addColorStop(1, 'rgba(10,0,30,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
    cfgGirls.forEach((cfg, i) => {
      const g = buildGirl(cfg); this.scene.add(g.root);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.0), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01; this.scene.add(sh);
      const st = { g, sh, cfg, pose: newPose(), cur: newPose(), pos: { x: (i - 2) * 0.5, z: 0.3 }, curPos: { x: (i - 2) * 1.2, z: 0.3 }, role: 'backing', tl: null, startMs: 0, expr: 'happy', speakUntil: 0, nextBlink: 2000 + i * 700, blinkUntil: 0, lastFace: '', mirror: false, headPrev: new THREE.Vector3(), lag: [0, 0], spinPhase: 0 };
      this.girls[cfg.id] = st; this.order.push(cfg.id);
    });
    this.setIdleLayout(this.defaultLayout(), true);
    // modèles .vrm optionnels (girls.json -> "model": "models/mika.vrm") : remplacent le personnage fait maison une fois chargés
    cfgGirls.forEach((cfg) => { const url = (this.modelOverride || cfg.model); if (url) this.loadModel(cfg.id, url); });
  }
  async loadModel(id, url) {
    try {
      const { loadVRM } = await import('./vrm-avatar.js'); const st = this.girls[id]; if (!st) return;
      const av = await loadVRM(url, Object.assign({ look: st.cfg.look }, st.cfg), this.camera);
      this.scene.remove(st.g.root); this.scene.add(av.root); st.g = av; st.lastFace = ''; console.info('modèle VRM chargé :', id, url);
    } catch (err) { console.warn('VRM non chargé (' + id + ') : ' + err.message + ' -> personnage intégré conservé'); }
  }
  defaultLayout() { const s = [{ x: -1, z: 0.12 }, { x: -0.5, z: 0.32 }, { x: 0, z: 0.55 }, { x: 0.5, z: 0.32 }, { x: 1, z: 0.12 }], o = {}; this.order.forEach((id, i) => (o[id] = s[i])); return o; }
  setIdleLayout(lay, instant) { for (const id of this.order) { const g = this.girls[id]; if (lay[id]) { g.pos = lay[id]; if (instant) g.curPos = { x: lay[id].x * 2.0, z: lay[id].z * 2.4 - 0.7 }; } } }

  onStage(ev) {
    this.bpm = ev.bpm || this.bpm; this.beatMs = 60000 / this.bpm; const now = performance.now();
    for (const id of this.order) {
      const g = this.girls[id], d = ev.girls && ev.girls[id]; if (!d) continue;
      g.role = d.role; g.tl = d.tl || null; g.startMs = now; if (d.pos) g.pos = d.pos; g.expr = d.expr || 'happy';
    }
    this.mode = ev.mode; if (ev.lead) { const c = ev.lead.color; if (c) this.rim.color.set(c); }
    if (ev.mode === 'idle') this.rim.color.set('#ff7ad9');
  }
  onExtend(ev) { for (const id of this.order) { const g = this.girls[id]; if (g.tl && g.tl.length) { const last = g.tl[g.tl.length - 1], span = last.b1; const base = g.tl.slice(0, Math.max(1, Math.round(span / 4))); g.tl = g.tl.concat(base.map((s) => Object.assign({}, s, { b0: s.b0 + span, b1: s.b1 + span }))); } } }
  speak(id, ms) { const g = this.girls[id]; if (g) g.speakUntil = performance.now() + ms; }
  forceMove(move, id) { this.debug = { move, id }; }
  forceMap(map) { this.debugMap = map; }

  evalSegment(g, nowMs) {
    if (!g.tl) return null; const b = (nowMs - g.startMs) / this.beatMs;
    for (const s of g.tl) { const d = s.delay || 0; if (b >= s.b0 + d && b < s.b1 + d) return { s, u: (b - s.b0 - d) / (s.b1 - s.b0) }; }
    return null;
  }

  update(dt) {
    const nowMs = performance.now(); this.clock = nowMs; const gbBase = this.freeze != null ? this.freeze : (LL.beat ? LL.beat() : (nowMs - this.t0) / this.beatMs);
    for (const id of this.order) {
      const g = this.girls[id], P = newPose(); let move = 'idle', A = 0.85, mirror = false, pos = g.pos, u = 0, expr = 'happy', segDelay = 0;
      const sig = SIGNATURE_IDLE[id];
      if (this.debugMap && this.debugMap[id]) { move = this.debugMap[id]; A = 1; u = (gbBase % 4) / 4; }
      else if (this.debug && (!this.debug.id || this.debug.id === id)) { move = this.debug.move; A = 1; u = (gbBase % 4) / 4; }
      else if (g.role === 'rest') { move = 'rest'; A = 1; }
      else {
        const e = this.evalSegment(g, nowMs);
        if (e) { move = e.s.m; A = e.s.amp || 1; mirror = !!e.s.mirror; if (e.s.pos) pos = e.s.pos; u = clamp(e.u, 0, 0.999); expr = g.expr; segDelay = e.s.delay || 0; }
        else { move = g.role === 'lead' || g.role === 'show' ? 'sway' : (g.role === 'backing' ? (Math.floor(gbBase / 16) % 3 === 0 ? 'idle' : 'sway') : 'idle'); A = g.role === 'backing' ? 0.7 : 0.9; if (g.role === 'backing') { move = Math.floor(gbBase / 32 + this.order.indexOf(id)) % 2 ? 'idle' : 'sway'; } }
      }
      const c = { gb: gbBase - segDelay, u, A };
      (MOVES[move] || MOVES.idle)(c, P);
      if (mirror) mirrorPose(P);
      // lissage vers la pose cible
      const k = 1 - Math.exp(-dt * 16), C0 = g.cur;
      for (const key of BONES) for (let a = 0; a < 3; a++) C0[key][a] = lerp(C0[key][a], P[key][a], k);
      C0.x = lerp(C0.x, P.x, k); C0.y = lerp(C0.y, P.y, k); C0.yaw = P.yaw === 0 && Math.abs(C0.yaw) > 0.01 && move !== 'spin' ? lerp(C0.yaw % TAU, 0, k) : lerp(C0.yaw, P.yaw, move === 'spin' ? 1 : k);
      // position (déplacement fluide)
      const tx = pos.x * 2.0, tz = pos.z * 2.4 - 0.7, pk = 1 - Math.exp(-dt * 4.5);
      g.curPos.x = lerp(g.curPos.x, tx, pk); g.curPos.z = lerp(g.curPos.z, tz, pk);
      // application
      const r = g.g, b = r.b;
      r.root.position.set(g.curPos.x + C0.x, 0, g.curPos.z); r.body.position.y = Math.max(0, C0.y); r.body.rotation.y = C0.yaw + (g.curPos.x * -0.03);
      if (r.isVRM) r.applyPose(C0);
      else { b.hips.position.y = r.hipY + Math.min(0, C0.y); for (const key of BONES) b[key].rotation.set(C0[key][0], C0[key][1], C0[key][2]); }
      const sc = 1 + clamp((g.curPos.z + 0.7) / 2.4, 0, 1.2) * 0.04; const wantS = 1 + (g.role === 'lead' ? 0.3 : g.role === 'support' ? 0.14 : 0); g.sc = g.sc === undefined ? wantS : lerp(g.sc, wantS, 1 - Math.exp(-dt * 5)); r.root.scale.setScalar(g.sc);
      g.sh.position.set(g.curPos.x + C0.x, 0.01, g.curPos.z); const sh = 1 - clamp(C0.y * 1.2, 0, 0.5); g.sh.scale.set(sh * r.root.scale.x, sh * r.root.scale.x, 1);
      // cheveux "ressort"
      if (!r.isVRM) { const wp = new THREE.Vector3(); b.head.getWorldPosition(wp); const vx = (wp.x - g.headPrev.x) / Math.max(dt, 0.001), vy = (wp.y - g.headPrev.y) / Math.max(dt, 0.001); g.headPrev.copy(wp);
      g.lag[0] = lerp(g.lag[0], clamp(-vx * 0.05, -0.5, 0.5), 1 - Math.exp(-dt * 7)); g.lag[1] = lerp(g.lag[1], clamp(vy * 0.04, -0.4, 0.4), 1 - Math.exp(-dt * 7));
      r.tails.forEach((t, i) => { t.rotation.z = (t.userData.rz === undefined ? (t.userData.rz = t.rotation.z) : t.userData.rz) + g.lag[0] * 0.8 + Math.sin(nowMs / 420 + i) * 0.03; const rx0 = t.userData.rx === undefined ? (t.userData.rx = t.rotation.x) : t.userData.rx; t.rotation.x = rx0 + g.lag[1] * 0.6; }); }
      // visage : expression, clignement, bouche qui parle
      const speaking = nowMs < g.speakUntil, mouth = speaking && Math.floor(nowMs / 140) % 2 === 0;
      if (nowMs > g.nextBlink) { g.blinkUntil = nowMs + 130; g.nextBlink = nowMs + 2200 + Math.random() * 3200; }
      const blink = nowMs < g.blinkUntil && expr !== 'star' && expr !== 'surprised';
      const wantExpr = move === 'rest' ? 'surprised' : (g.role === 'lead' || g.role === 'show' || g.role === 'support') ? expr : (g.cfg.personality === 'shy' && move === 'idle' ? 'shy' : 'happy');
      if (r.isVRM) { r.setFace(wantExpr, mouth, blink); r.update(dt); continue; }
      const fk = wantExpr + mouth + blink; if (fk !== g.lastFace) { g.lastFace = fk; g.g.face.material.map = faceTex(g.look || g.cfg.look, wantExpr, mouth, blink); g.g.face.material.needsUpdate = true; }
    }
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

// ------------------------------------------------------------------ branchement
let stage = null, pending = [];
LL.Stage = {
  ready: false,
  init(canvas, girls, q, modelOverride) { stage = new Stage(canvas, girls, q, modelOverride); this.ready = true; pending.forEach((f) => f()); pending = []; this.stage = stage; },
  call(fn) { if (stage) fn(stage); else pending.push(() => fn(stage)); },
  onStage(ev) { this.call((s) => s.onStage(ev)); }, onExtend(ev) { this.call((s) => s.onExtend(ev)); },
  speak(id, ms) { this.call((s) => s.speak(id, ms)); },
  frame(dt) { if (stage) { stage.update(dt); stage.render(); } },
  moves: Object.keys(MOVES),
};
window.dispatchEvent(new Event('stage3d-loaded'));
