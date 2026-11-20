// Forteresse : remparts (24 tronçons destructibles), 4 portes à herse, 12 tours, donjon, bâtiments, bannières, torches.
import * as THREE from 'three';
import { P, merge, boxUV, cylUV, rng, lerp, clamp } from './util.js';
import { stoneTex, woodTex, roofTex, bannerTex, bannerTexH, noiseTex } from './tex.js';

const T = window.TD;
const PI = Math.PI;
const WHITE = 0xffffff;

export function buildCastle(scene, Q) {
  const group = new THREE.Group(); scene.add(group);
  const st = stoneTex(512, 8, 7, [172, 164, 150]), stDark = stoneTex(512, 6, 19, [120, 114, 106]);
  const noise = noiseTex(128, 5, 160, 255);
  const stoneMat = new THREE.MeshStandardMaterial({ map: st.map, bumpMap: st.bump, bumpScale: 5, roughness: 0.93, metalness: 0, vertexColors: true });
  const darkMat = new THREE.MeshStandardMaterial({ map: stDark.map, bumpMap: stDark.bump, bumpScale: 5, roughness: 0.95, vertexColors: true });
  const wood = woodTex(256, 11);
  const woodMat = new THREE.MeshStandardMaterial({ map: wood, bumpMap: wood, bumpScale: 1.5, roughness: 0.85, vertexColors: true });
  const slate = roofTex(256, 5, [66, 74, 92]);
  const slateMat = new THREE.MeshStandardMaterial({ map: slate, bumpMap: slate, bumpScale: 2, roughness: 0.7, metalness: 0.05, vertexColors: true });
  const tileMat = new THREE.MeshStandardMaterial({ map: roofTex(256, 8, [132, 58, 40]), roughness: 0.8, vertexColors: true });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x4a4e54, metalness: 0.85, roughness: 0.42, vertexColors: true });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x1a1008, emissive: 0xffa24a, emissiveIntensity: 0.2, roughness: 0.6 });
  const uT = { value: 0 };
  const mkFlag = tex => {
    const m = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 });
    m.onBeforeCompile = sh => {
      sh.uniforms.uT = uT;
      sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float amp = uv.x * 0.55;
        transformed.z += sin(position.x * 2.6 + uT * 4.2 + position.y * 0.8) * amp * 0.5;
        transformed.y += sin(position.x * 3.1 + uT * 3.3) * amp * 0.12;`);
    };
    return m;
  };
  const flagMat = mkFlag(bannerTex()), flagMatH = mkFlag(bannerTexH());
  const cast = (m, c = true, r = true) => { m.castShadow = c; m.receiveShadow = r; return m; };
  const add = (geo, mat, c = true) => { const m = cast(new THREE.Mesh(geo, mat), c); group.add(m); return m; };

  const A = T.SEG_A, R = T.WALL_R, th = T.WALL_HALF * 2, H = T.WALL_H;
  const W = 2 * R * Math.sin(A / 2) + 0.15;      // largeur d'un tronçon (corde)

  // ---------- tronçons de rempart
  const segs = [];
  function segGeo(gate) {
    const parts = [];
    if (!gate) parts.push(P(boxUV(th, H, W, 4), WHITE, 0, H / 2, 0));
    else {
      const g = T.GATE_HALF, sh = new THREE.Shape();
      sh.moveTo(-W / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(W / 2, H); sh.lineTo(-W / 2, H); sh.lineTo(-W / 2, 0);
      const hole = new THREE.Path();
      hole.moveTo(-g, 0); hole.lineTo(-g, 3.4); hole.absarc(0, 3.4, g, PI, 0, true); hole.lineTo(g, 0); hole.lineTo(-g, 0);
      sh.holes.push(hole);
      const eg = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 10 });
      eg.rotateY(PI / 2); eg.translate(-th / 2, 0, 0);
      const uv = eg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
      parts.push(P(eg, WHITE));
      // clef de voûte + encadrement en pierre plus sombre
      parts.push(P(boxUV(0.7, 0.9, 1.0, 3), 0xa0988a, th / 2 + 0.05, 3.4 + g + 0.05, 0));
      parts.push(P(boxUV(0.7, 0.9, 1.0, 3), 0xa0988a, -th / 2 - 0.05, 3.4 + g + 0.05, 0));
    }
    // chemin de ronde : parapets et créneaux
    parts.push(P(boxUV(0.6, 1.0, W, 3), 0xd8d0c4, th / 2 - 0.3, H + 0.5, 0));
    parts.push(P(boxUV(0.4, 0.6, W, 3), 0xc8c0b4, -th / 2 + 0.2, H + 0.3, 0));
    for (let i = 0; i < 4; i++) parts.push(P(boxUV(0.8, 0.95, 1.35, 3), 0xe0d8cc, th / 2 - 0.4, H + 1.45, -W / 2 + (i + 0.5) * W / 4));
    if (!gate) {
      parts.push(P(boxUV(th + 0.4, 1.1, W, 4), 0x9a9288, 0, 0.55, 0));
      for (const z of [-2, 2]) parts.push(P(new THREE.BoxGeometry(0.25, 1.5, 0.28), 0x0c0c0c, th / 2 + 0.02, 5.2, z));
    }
    return merge(parts);
  }
  function rubbleGeo(gate, seed) {
    const r = rng(seed), parts = [];
    for (let i = 0; i < 38; i++) {
      const sx = 0.5 + r() * 1.5, sy = 0.4 + r() * 1.1, sz = 0.5 + r() * 1.4;
      const z = (r() - 0.5) * W * 0.95, x = (r() - 0.5) * th * 1.3;
      const pile = 1 - Math.abs(z) / (W / 2);
      parts.push(P(boxUV(sx, sy, sz, 3), r() < 0.4 ? 0x8a8378 : 0xb4ab9e, x, sy * 0.5 + pile * r() * 1.4, z, (r() - 0.5) * 0.9, r() * 3, (r() - 0.5) * 0.9));
    }
    parts.push(P(boxUV(th, 2.6, W * 0.25, 3), 0xa89f92, 0, 1.3, -W * 0.4));
    parts.push(P(boxUV(th * 0.8, 1.8, W * 0.2, 3), 0xa89f92, 0, 0.9, W * 0.42));
    for (let i = 0; i < 3; i++) parts.push(P(new THREE.CylinderGeometry(0.12, 0.14, 2.4, 6), 0x3a2a1c, (r() - 0.5) * 2, 1.2, (r() - 0.5) * 5, r(), r() * 3, 1.1));
    return merge(parts);
  }
  const geoPlain = segGeo(false), geoGate = segGeo(true);
  for (let i = 0; i < T.WALL_N; i++) {
    const a = T.segCenter(i), gate = T.isGate(i);
    const mat = stoneMat.clone();
    const g = new THREE.Group(); g.position.set(Math.cos(a) * R, 0, Math.sin(a) * R); g.rotation.y = -a;
    const body = cast(new THREE.Mesh(gate ? geoGate : geoPlain, mat));
    const rub = cast(new THREE.Mesh(rubbleGeo(gate, 100 + i), stoneMat)); rub.visible = false;
    g.add(body, rub);
    group.add(g);
    const seg = { i, body, rub, mat, hp: 1, gate, portcullis: null, open: 0 };
    if (gate) {
      const pc = new THREE.Group(), bars = [];
      for (let k = -3; k <= 3; k++) bars.push(P(new THREE.BoxGeometry(0.16, 6.0, 0.16), 0x3a3d42, 0, 3.0, k * 0.78));
      for (let k = 0; k < 5; k++) bars.push(P(new THREE.BoxGeometry(0.2, 0.2, 5.5), 0x2e3034, 0, 0.8 + k * 1.1, 0));
      for (let k = -3; k <= 3; k++) bars.push(P(new THREE.ConeGeometry(0.1, 0.45, 5), 0x555a60, 0, -0.2, k * 0.78, PI, 0, 0));
      const pm = cast(new THREE.Mesh(merge(bars), ironMat)); pc.add(pm); pc.position.set(0.5, 0, 0);
      g.add(pc); seg.portcullis = pc;
      // vantaux de bois cerclés de fer, côté cour, qui s'ouvrent vers l'intérieur
      const leaf = side => {
        const grp = new THREE.Group(); grp.position.set(-1.35, 0, side * T.GATE_HALF);
        const wd = cast(new THREE.Mesh(merge([P(boxUV(0.34, 5.2, T.GATE_HALF, 2), WHITE, 0, 2.6, -side * T.GATE_HALF / 2)]), woodMat));
        const bands = [0.8, 2.6, 4.4].map(y => P(boxUV(0.4, 0.22, T.GATE_HALF - 0.1, 1), WHITE, 0, y, -side * T.GATE_HALF / 2));
        for (const y of [1.4, 3.4]) for (let k = 0; k < 4; k++) bands.push(P(new THREE.SphereGeometry(0.07, 5, 4), WHITE, 0.2, y, -side * (0.3 + k * 0.6)));
        const ir = cast(new THREE.Mesh(merge(bands), ironMat));
        grp.add(wd, ir); return grp;
      };
      const dl = leaf(-1), dr = leaf(1); g.add(dl, dr); seg.doorL = dl; seg.doorR = dr;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff2a10, emissiveIntensity: 0 }));
      lamp.position.set(-th / 2 + 0.2, 6.2, T.GATE_HALF + 0.8); g.add(lamp); seg.lamp = lamp;
      // bannière au-dessus de la porte
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4, 12, 1), flagMat);
      fl.position.set(th / 2 + 0.15, 6.4, 0); fl.rotation.y = PI / 2; fl.geometry.translate(0, 0, 0);
      g.add(fl);
    }
    segs.push(seg);
  }

  // ---------- tours
  const fireSpots = [];
  const towerParts = (roofed, seed) => {
    const parts = [], rr = rng(seed);
    parts.push(P(cylUV(4.6, 4.9, 2.0, 20, 4), 0x948c80, 0, 1.0, 0));
    parts.push(P(cylUV(3.8, 4.1, 12.4, 20, 4), WHITE, 0, 8.2, 0));
    parts.push(P(cylUV(4.5, 3.9, 0.9, 20, 4), 0xcfc7ba, 0, 14.65, 0));
    for (let k = 0; k < 3; k++) {
      const an = k * 2.1 + 0.4;
      parts.push(P(new THREE.BoxGeometry(0.3, 1.5, 0.3), 0x0c0c0c, Math.cos(an) * 3.95, 8 + k, Math.sin(an) * 3.95, 0, -an, 0));
    }
    return parts;
  };
  const towerStoneParts = [], towerSlateParts = [], towerGlowParts = [], towerWoodParts = [];
  function addTower(angle, roofed, id) {
    const x = Math.cos(angle) * R, z = Math.sin(angle) * R;
    const parts = towerParts(roofed, 200 + id);
    const up = [];
    if (roofed) {
      up.push(P(cylUV(3.3, 3.6, 4.0, 18, 4), 0xd8d0c2, 0, 17.1, 0));
      for (let k = 0; k < 4; k++) { const an = k * PI / 2 + angle; towerGlowParts.push(P(new THREE.BoxGeometry(0.7, 1.3, 0.2), 0xffffff, x + Math.cos(an) * 3.45, 17.3, z + Math.sin(an) * 3.45, 0, -an + PI / 2, 0)); }
      towerSlateParts.push(P(new THREE.ConeGeometry(4.5, 6.2, 18), 0xffffff, x, 22.2, z));
      towerSlateParts.push(P(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 5), 0x2a2a2a, x, 26.8, z));
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.5, 10, 1), flagMatH); fl.position.set(x + 1.15, 27.2, z); fl.rotation.y = -angle * 0 ; fl.castShadow = false;
      fl.geometry.translate(0, 0, 0); group.add(fl);
    } else {
      for (let k = 0; k < 11; k++) { const an = k / 11 * PI * 2; up.push(P(boxUV(0.9, 1.15, 1.5, 3), 0xe2dace, Math.cos(an) * 3.85, 15.65, Math.sin(an) * 3.85, 0, -an + PI / 2, 0)); }
      up.push(P(new THREE.CylinderGeometry(0.55, 0.4, 0.7, 8), 0x2e2e2e, 0, 15.5, 0));
      fireSpots.push({ x: x, y: 16.4, z: z, k: 'brazier' });
    }
    for (const g of parts.concat(up)) { g.translate(x, 0, z); towerStoneParts.push(g); }
  }
  let tid = 0;
  for (let j = 0; j < 4; j++) {
    const g0 = j * T.GATE_EVERY;
    addTower((g0 - 0.5) * A, true, tid++); addTower((g0 + 0.5) * A, true, tid++);
    addTower((g0 + 2.5) * A, false, tid++);
  }
  add(merge(towerStoneParts), stoneMat);
  add(merge(towerSlateParts), slateMat);
  if (towerGlowParts.length) add(merge(towerGlowParts), glowMat, false);

  // ---------- donjon
  const kp = [], kroof = [], kglow = [], kwood = [], kiron = [];
  const KH = 14;
  kp.push(P(boxUV(13.4, 1.6, 13.4, 4), 0x948c80, 0, 0.8, 0));
  kp.push(P(boxUV(12, KH, 12, 4), WHITE, 0, KH / 2, 0));
  kp.push(P(boxUV(12.8, 0.8, 12.8, 4), 0xd2cabe, 0, KH + 0.1, 0));          // corniche
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    const o = -5.1 + i * 2.04;
    kp.push(P(boxUV(1.15, 1.3, 1.15, 3), 0xe0d8cc, o, KH + 1.15, s * 6.0));
    kp.push(P(boxUV(1.15, 1.3, 1.15, 3), 0xe0d8cc, s * 6.0, KH + 1.15, o));
  }
  const MH = 11;
  kp.push(P(boxUV(9.2, MH, 9.2, 4), 0xe4dcd0, 0, KH + MH / 2 + 0.4, 0));
  kp.push(P(boxUV(10, 0.8, 10, 4), 0xd2cabe, 0, KH + MH + 0.7, 0));
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    const o = -3.7 + i * 1.85;
    kp.push(P(boxUV(1.0, 1.2, 1.0, 3), 0xe0d8cc, o, KH + MH + 1.7, s * 4.6));
    kp.push(P(boxUV(1.0, 1.2, 1.0, 3), 0xe0d8cc, s * 4.6, KH + MH + 1.7, o));
  }
  kp.push(P(cylUV(3.6, 3.9, 9, 20, 4), 0xeee6da, 0, KH + MH + 4.5, 0));
  kp.push(P(cylUV(4.4, 3.7, 0.8, 20, 4), 0xcfc7ba, 0, KH + MH + 9.2, 0));
  kroof.push(P(new THREE.ConeGeometry(5.0, 9.5, 20), WHITE, 0, KH + MH + 14.1, 0));
  kp.push(P(new THREE.CylinderGeometry(0.1, 0.1, 7, 6), 0x2a2a2a, 0, KH + MH + 22, 0));
  // tourelles d'angle
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kp.push(P(cylUV(2.0, 2.2, 21, 14, 4), 0xdad2c6, sx * 6, 10.5, sz * 6));
    kp.push(P(cylUV(2.6, 2.1, 0.8, 14, 4), 0xcfc7ba, sx * 6, 21.2, sz * 6));
    kroof.push(P(new THREE.ConeGeometry(2.8, 4.8, 14), WHITE, sx * 6, 24, sz * 6));
    kp.push(P(cylUV(1.2, 1.3, 7, 12, 4), 0xdad2c6, sx * 4.4, KH + MH + 3.9, sz * 4.4));
    kroof.push(P(new THREE.ConeGeometry(1.7, 3.2, 12), WHITE, sx * 4.4, KH + MH + 8.8, sz * 4.4));
    kglow.push(P(new THREE.BoxGeometry(0.4, 1.2, 0.2), WHITE, sx * 6, 17, sz * 6 + sz * 1.95));
  }
  // contreforts
  for (const s of [-1, 1]) {
    kp.push(P(boxUV(1.5, 12, 1.7, 3), 0xb8b0a4, s * 3.2, 6, 6.6)); kp.push(P(boxUV(1.5, 12, 1.7, 3), 0xb8b0a4, s * 3.2, 6, -6.6));
    kp.push(P(boxUV(1.7, 12, 1.5, 3), 0xb8b0a4, 6.6, 6, s * 3.2)); kp.push(P(boxUV(1.7, 12, 1.5, 3), 0xb8b0a4, -6.6, 6, s * 3.2));
  }
  // fenêtres
  const win = (x, y, z, ry, w = 0.9, h = 2.0) => {
    kglow.push(P(new THREE.BoxGeometry(w, h, 0.25), WHITE, x, y, z, 0, ry, 0));
    kglow.push(P(new THREE.CylinderGeometry(w / 2, w / 2, 0.25, 10, 1, false, 0, PI), WHITE, x, y + h / 2, z, PI / 2, ry, 0));
    const fx = Math.sin(ry), fz = Math.cos(ry);
    kp.push(P(boxUV(w + 0.5, 0.35, 0.35, 2), 0x8c857b, x + fx * 0.05, y - h / 2 - 0.15, z + fz * 0.05, 0, ry, 0));
  };
  for (const [fx, fz, ry] of [[0, 1, 0], [0, -1, PI], [1, 0, PI / 2], [-1, 0, -PI / 2]]) {
    const px = -fz, pz = fx; // perpendiculaire
    for (const o of [-3.4, 3.4]) { win(fx * 6.03 + px * o, 9.2, fz * 6.03 + pz * o, ry); }
    for (const o of [-2, 2]) { win(fx * 4.63 + px * o, 22, fz * 4.63 + pz * o, ry, 0.8, 1.8); }
    win(fx * 3.62 * 1, 31.2, fz * 3.62, ry, 0.5, 1.6);
  }
  // porte du donjon (face +z)
  kwood.push(P(boxUV(3.2, 4.2, 0.35, 2), WHITE, 0, 2.2, 6.0));
  kwood.push(P(new THREE.CylinderGeometry(1.6, 1.6, 0.35, 14, 1, false, 0, PI), WHITE, 0, 4.3, 6.0, PI / 2, 0, 0));
  for (let k = 0; k < 3; k++) kiron.push(P(new THREE.BoxGeometry(3.3, 0.18, 0.1), 0xffffff, 0, 1 + k * 1.3, 6.2));
  kp.push(P(boxUV(4.4, 0.6, 2.4, 3), 0xa49c90, 0, 0.2, 7.2)); kp.push(P(boxUV(3.8, 0.6, 1.7, 3), 0xb0a89c, 0, 0.5, 7.0));
  kp.push(P(boxUV(0.7, 5.6, 0.7, 2), 0xcfc7ba, -2.4, 2.8, 6.2)); kp.push(P(boxUV(0.7, 5.6, 0.7, 2), 0xcfc7ba, 2.4, 2.8, 6.2));
  kp.push(P(boxUV(5.8, 0.7, 0.8, 2), 0xcfc7ba, 0, 5.6, 6.2));
  fireSpots.push({ x: -3.2, y: 2.8, z: 8.2, k: 'torch' }, { x: 3.2, y: 2.8, z: 8.2, k: 'torch' });
  for (const s of [-1, 1]) kiron.push(P(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), 0xffffff, s * 3.2, 1.3, 8.2));
  const keepStone = add(merge(kp), stoneMat);
  add(merge(kroof), slateMat);
  add(merge(kglow), glowMat, false);
  add(merge(kwood), woodMat);
  add(merge(kiron), ironMat);
  // grande bannière du donjon
  const bigFlag = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 4.3, 18, 1), flagMatH);
  bigFlag.position.set(3.35, KH + MH + 23.2, 0); group.add(bigFlag);
  const keepMatMain = stoneMat;

  // ---------- bâtiments de la cour
  function gable(w, d, h, o = 0.4) {
    const sh = new THREE.Shape(); sh.moveTo(-w / 2 - o, 0); sh.lineTo(w / 2 + o, 0); sh.lineTo(0, h); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: d + 2 * o, bevelEnabled: false });
    g.translate(0, 0, -(d + 2 * o) / 2);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    return g;
  }
  const bStone = [], bWood = [], bTile = [], bGlow = [], bIron = []; let tentRef = null;
  const place = (parts, x, z, ry) => { for (const g of parts) { g.rotateY(ry); g.translate(x, 0, z); } return parts; };
  // caserne
  { const p = [P(boxUV(9, 1.3, 5.4, 4), 0xa8a094, 0, 0.65, 0), P(boxUV(8.6, 3.2, 5.0, 4), 0xe6d9c2, 0, 2.9, 0), P(gable(5.0, 8.6, 2.8), WHITE, 0, 4.5, 0, 0, PI / 2, 0)];
    for (let i = -1; i <= 1; i++) { p.push(P(boxUV(0.25, 3.2, 0.3, 2), 0x4a3524, i * 2.8, 2.9, 2.55)); p.push(P(boxUV(0.25, 3.2, 0.3, 2), 0x4a3524, i * 2.8, 2.9, -2.55)); }
    const w = [P(boxUV(1.4, 2.4, 0.2, 2), WHITE, -2.5, 2.2, 2.55), P(boxUV(1.4, 2.4, 0.2, 2), WHITE, 2.5, 2.2, 2.55), P(boxUV(1.4, 2.4, 0.2, 2), WHITE, 0, 1.4, -2.55)];
    const ch = P(boxUV(1.0, 3, 1.0, 3), 0x8a8276, 2.8, 6, 1);
    const bx = -17, bz = -17, br = 0.78;
    bStone.push(...place([p[0], p[1], ch], bx, bz, br)); bTile.push(...place([p[2]], bx, bz, br)); bWood.push(...place(p.slice(3).concat(w), bx, bz, br));
    fireSpots.push({ x: bx + Math.cos(br) * 2.8 + Math.sin(br) * 1, y: 7.7, z: bz - Math.sin(br) * 2.8 + Math.cos(br) * 1, k: 'chimney' });
  }
  // écuries
  { const p = [P(boxUV(8, 0.5, 4.6, 3), 0x6a5a45, 0, 0.25, 0), P(gable(4.6, 8, 2.0, 0.6), WHITE, 0, 3.4, 0, 0, PI / 2, 0)];
    const posts = []; for (const x of [-3.6, 0, 3.6]) for (const z of [-2, 2]) posts.push(P(boxUV(0.35, 3.4, 0.35, 2), WHITE, x, 1.9, z));
    posts.push(P(boxUV(8, 0.2, 0.2, 2), WHITE, 0, 1.3, 2.2), P(boxUV(8, 0.2, 0.2, 2), WHITE, 0, 0.8, 2.2), P(boxUV(0.2, 0.2, 4.4, 2), WHITE, 3.9, 1.0, 0));
    for (let k = 0; k < 4; k++) posts.push(P(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 10), 0xc9a94a, -3 + k * 0.7 * 1.2, 0.45, -1.2 + (k % 2) * 0.6, PI / 2, 0, 0));
    bStone.push(p[0]); place([p[0]], 17, -17, -0.78); bTile.push(...place([p[1]], 17, -17, -0.78)); bWood.push(...place(posts, 17, -17, -0.78));
    bWood.splice(bWood.length, 0); p[1].translate(0, 0, 0); }
  // forge
  { const p = [P(boxUV(6, 1.2, 5.2, 4), 0x8d857a, 0, 0.6, 0), P(boxUV(5.6, 3.0, 4.8, 4), 0xa59d90, 0, 2.7, 0), P(gable(4.8, 5.6, 2.4), WHITE, 0, 4.2, 0, 0, PI / 2, 0), P(boxUV(1.1, 5.5, 1.1, 3), 0x7c746a, 1.9, 4.6, 1.4)];
    bStone.push(...place([p[0], p[1], p[3]], -16.3, 16.3, -0.8)); bTile.push(...place([p[2]], -16.3, 16.3, -0.8));
    const g = [P(new THREE.BoxGeometry(1.2, 0.9, 0.15), WHITE, -1, 1.6, 2.45)];
    bGlow.push(...place(g, -16.3, 16.3, -0.8));
    bIron.push(...place([P(boxUV(0.9, 0.5, 0.5, 1), 0xffffff, 3.3, 0.8, 0.5), P(boxUV(0.3, 0.7, 0.3, 1), 0xffffff, 3.3, 0.35, 0.5)], -16.3, 16.3, -0.8));
    fireSpots.push({ x: -17 + Math.cos(0.5) * 1.9 - Math.sin(0.5) * 1.4 * -1 * 0 + 0.9, y: 7.5, z: 14 + 0.5, k: 'chimney' }); }
  // tente d'armurerie
  { const p = [P(new THREE.ConeGeometry(3.4, 4.2, 12, 1, true), WHITE, 0, 2.1, 0), P(new THREE.CylinderGeometry(0.1, 0.1, 5.5, 6), 0x4a3524, 0, 2.7, 0)];
    const rack = [P(boxUV(2.6, 0.15, 0.2, 1), WHITE, 0, 1.5, 0), P(boxUV(2.6, 0.15, 0.2, 1), WHITE, 0, 0.8, 0)];
    for (let k = 0; k < 6; k++) rack.push(P(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 5), 0x6a6e74, -1.1 + k * 0.44, 1.2, 0.2, 0.1, 0, 0));
    rack.forEach(g => g.translate(0, 0, 3.7));
    const tent = new THREE.Mesh(p[0], new THREE.MeshStandardMaterial({ map: noiseTex(64, 3, 190, 255), color: 0xcdbd96, side: THREE.DoubleSide, roughness: 0.95 }));
    tent.position.set(16.3, 0, 16.3); tent.castShadow = tent.receiveShadow = true; group.add(tent); tentRef = tent;
    bWood.push(...place([p[1]], 16.3, 16.3, 0), ...place(rack, 16.3, 16.3, -0.6)); }
  // puits
  { const p = [P(cylUV(1.5, 1.6, 1.1, 14, 3), 0xb8b0a4, 0, 0.55, 0), P(boxUV(0.2, 2.6, 0.2, 1), WHITE, -1.3, 1.9, 0), P(boxUV(0.2, 2.6, 0.2, 1), WHITE, 1.3, 1.9, 0), P(boxUV(3, 0.2, 0.2, 1), WHITE, 0, 3.1, 0), P(gable(2.8, 3.2, 1.2, 0.3), WHITE, 0, 3.1, 0, 0, PI / 2, 0)];
    bStone.push(...place([p[0]], 0, 20.5, 0)); bWood.push(...place([p[1], p[2], p[3]], 0, 20.5, 0)); bTile.push(...place([p[4]], 0, 20.5, 0)); }
  // caisses / tonneaux le long du mur (hors escaliers et portes)
  { const crates = [], barrels = [];
    for (let k = 0; k < 24; k++) {
      const a = k * (2 * PI / 24) + 0.13; if (k % 6 === 0 || k % 3 === 1) continue;
      barrels.push(P(new THREE.CylinderGeometry(0.38, 0.42, 0.95, 10), 0x6b4a2a, Math.cos(a) * (R - 3.2), 0.5, Math.sin(a) * (R - 3.2)));
      if (k % 3 === 0) crates.push(P(boxUV(0.8, 0.8, 0.8, 1), WHITE, Math.cos(a + 0.05) * (R - 3.6), 0.4, Math.sin(a + 0.05) * (R - 3.6)));
    }
    bWood.push(...crates, ...barrels); }
  // escaliers de pierre : cour -> chemin de ronde
  { const stairs = [], d = (T.RAMP_R1 - T.RAMP_R0) / T.RAMP_STEPS, rise = H / T.RAMP_STEPS;
    for (const ang of T.RAMP_ANGLES) {
      const parts = [];
      for (let k = 0; k < T.RAMP_STEPS; k++) {
        const hh = (k + 1) * rise, u = T.RAMP_R0 + (k + 0.5) * d;
        parts.push(P(boxUV(d, hh, T.RAMP_HALF * 2, 3), k % 2 ? 0xd2cabc : 0xc4bcae, u, hh / 2, 0));
        parts.push(P(boxUV(d, hh + 0.55, 0.32, 3), 0xb8b0a2, u, (hh + 0.55) / 2, T.RAMP_HALF + 0.16));
        parts.push(P(boxUV(d, hh + 0.55, 0.32, 3), 0xb8b0a2, u, (hh + 0.55) / 2, -T.RAMP_HALF - 0.16));
      }
      const gg = merge(parts); gg.rotateY(-ang); stairs.push(gg);
    }
    add(merge(stairs), stoneMat); }
  const yardMeshes = [];
  yardMeshes.push(add(merge(bStone), stoneMat), add(merge(bWood), woodMat), add(merge(bTile), tileMat), add(merge(bIron), ironMat)); if (bGlow.length) yardMeshes.push(add(merge(bGlow), glowMat, false));

  // ---------- lumières statiques (torches du donjon, portes)
  const lights = [];
  const lightSpots = [[-3.2, 4.2, 9], [3.2, 4.2, 9], [R - 2, 5, 0], [0, 5, R - 2], [-(R - 2), 5, 0], [0, 5, -(R - 2)]];
  for (let i = 0; i < Math.min(Q.lights, lightSpots.length); i++) {
    const l = new THREE.PointLight(0xff9a40, 0, 34, 1.5); l.position.set(...lightSpots[i]); scene.add(l); lights.push(l);
  }
  for (let j = 0; j < 4; j++) { const a = j * PI / 2; for (const s of [-1, 1]) fireSpots.push({ x: Math.cos(a) * (R - 3.2) - Math.sin(a) * 3.4 * s, y: 3.2, z: Math.sin(a) * (R - 3.2) + Math.cos(a) * 3.4 * s, k: 'torch' }); }

  // ---------- état dynamique
  const damaged = new Float32Array(T.WALL_N).fill(1);
  const tints = new THREE.Color();
  return {
    group, segs, fireSpots, damaged, yardMeshes, get tent() { return tentRef; },
    setWalls(hp, wm) {
      for (const s of segs) {
        const max = s.gate ? wm[1] : wm[0], f = clamp(hp[s.i] / max, 0, 1);
        damaged[s.i] = f;
        const dead = hp[s.i] <= 0;
        if (s.body.visible === dead) { s.body.visible = !dead; s.rub.visible = dead; if (s.portcullis) s.portcullis.visible = !dead; }
        const k = 0.42 + 0.58 * Math.min(1, f * 1.2);
        s.mat.color.setRGB(k, k * 0.96, k * 0.92);
      }
    },
    setKeep(f) { const k = 0.45 + 0.55 * clamp(f * 1.3, 0, 1); keepMatMain.color.setRGB(1, 1, 1); keepStone.material.color.setRGB(k + 0.1 * f, k, k * 0.95); },
    update(dt, t, night, gates) {
      uT.value = t;
      glowMat.emissiveIntensity = 0.12 + night * 2.6;
      for (let i = 0; i < lights.length; i++) lights[i].intensity = night * (30 + 6 * Math.sin(t * 9 + i * 2.1) + 3 * Math.sin(t * 23 + i)) * (i < 2 ? 1 : 0.6) + 0.5 * (0.5 + 0.5 * Math.sin(t * 7 + i)) * (1 - night) * 0;
      for (const s of segs) if (s.portcullis) {
        const st = gates && gates[s.i / T.GATE_EVERY], want = st ? st.open : 0;
        s.open += (want - s.open) * Math.min(1, dt * 6);
        const e = s.open * s.open * (3 - 2 * s.open);
        s.portcullis.position.y = Math.min(1, s.open * 1.4) * 5.6;
        s.doorL.rotation.y = -e * 1.75; s.doorR.rotation.y = e * 1.75;
        s.lamp.material.emissiveIntensity = st && st.locked ? 3 : 0;
      }
    },
  };
}
