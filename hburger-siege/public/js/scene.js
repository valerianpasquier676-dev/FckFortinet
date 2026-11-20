// Construction de la scène 3D à partir du monde partagé (volumes, ouvertures, décors) et des données OSM
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { ptInPoly, FH } from '/shared/world.js';
import { MATS, makeTextures, makeMaterials, neonTexture } from './textures.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---------------------------------------------------------------- géométrie de boîtes avec UV monde + occlusion ambiante peinte
class Acc { constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; } }
function aoSide(y, y0) { const fl = Math.floor((y + 0.01) / FH) * FH; const k = clamp((y - fl) / 0.9, 0, 1); let v = 0.62 + 0.38 * k; v *= 1 - 0.16 * clamp((y - (fl + 2.45)) / 0.4, 0, 1); return v; }
function quad(a, P, N, uv, col) {
  const base = a.p.length / 3;
  for (let i = 0; i < 4; i++) { a.p.push(...P[i]); a.n.push(...N); a.u.push(...uv[i]); a.c.push(col[i], col[i], col[i]); }
  a.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
export function pushBox(a, b, su, sv) {
  const { x0, y0, z0, x1, y1, z1 } = b;
  // ±X (u = z), ±Z (u = x)
  const ys = [y0];
  const fl0 = Math.floor((y0 + 0.01) / FH);
  for (let f = fl0; f <= Math.floor((y1 - 0.01) / FH); f++) for (const o of [0.9, 2.45, 2.85]) { const y = f * FH + o; if (y > y0 + 0.05 && y < y1 - 0.05) ys.push(y); }
  ys.push(y1);
  for (let k = 0; k < ys.length - 1; k++) {
    const ya = ys[k], yb = ys[k + 1], ca = aoSide(ya), cb = aoSide(yb - 0.001);
    quad(a, [[x1, ya, z1], [x1, ya, z0], [x1, yb, z0], [x1, yb, z1]], [1, 0, 0], [[z1 / su, ya / sv], [z0 / su, ya / sv], [z0 / su, yb / sv], [z1 / su, yb / sv]], [ca, ca, cb, cb]);
    quad(a, [[x0, ya, z0], [x0, ya, z1], [x0, yb, z1], [x0, yb, z0]], [-1, 0, 0], [[z0 / su, ya / sv], [z1 / su, ya / sv], [z1 / su, yb / sv], [z0 / su, yb / sv]], [ca, ca, cb, cb]);
    quad(a, [[x0, ya, z1], [x1, ya, z1], [x1, yb, z1], [x0, yb, z1]], [0, 0, 1], [[x0 / su, ya / sv], [x1 / su, ya / sv], [x1 / su, yb / sv], [x0 / su, yb / sv]], [ca, ca, cb, cb]);
    quad(a, [[x1, ya, z0], [x0, ya, z0], [x0, yb, z0], [x1, yb, z0]], [0, 0, -1], [[x1 / su, ya / sv], [x0 / su, ya / sv], [x0 / su, yb / sv], [x1 / su, yb / sv]], [ca, ca, cb, cb]);
  }
  quad(a, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[x0 / su, z1 / su], [x1 / su, z1 / su], [x1 / su, z0 / su], [x0 / su, z0 / su]], [1, 1, 1, 1]);
  quad(a, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[x0 / su, z0 / su], [x1 / su, z0 / su], [x1 / su, z1 / su], [x0 / su, z1 / su]], [0.75, 0.75, 0.75, 0.75]);
}
function geoOf(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(a.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(a.c, 3));
  g.setIndex(a.i); g.computeBoundingSphere(); return g;
}

export class SceneBuilder {
  constructor(renderer, world, map, quality) {
    this.renderer = renderer; this.world = world; this.map = map; this.q = quality;
    this.scene = new THREE.Scene();
    this.tex = makeTextures(quality.tex);
    this.mats = makeMaterials(this.tex);
    this.boxMesh = new Map();   // id → mesh (volumes destructibles)
    this.openingObjs = [];
    this.dynMesh = new Map();
    this.lightPool = [];
    this.colorMats = new Map();
    this.flat = {};            // matériaux non peints (sol)
    this.neon = [];
    this.build();
  }

  mc(color, rough = 0.7, metal = 0, extra = {}) {
    const key = color + '_' + rough + '_' + metal + JSON.stringify(extra);
    let m = this.colorMats.get(key);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }); this.colorMats.set(key, m); }
    return m;
  }
  flatMat(name, ru = 1) {
    if (!this.flat[name]) { const t = this.tex[name]; this.flat[name] = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 1, roughness: MATS[name][2], metalness: MATS[name][3], polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); }
    return this.flat[name];
  }

  build() {
    const sc = this.scene, w = this.world;
    this.buildSky();
    this.buildBoxes();
    this.buildOpenings();
    this.buildGround();
    this.buildBackground();
    this.buildDecor();
    this.buildSigns();
    this.buildLights();
  }

  // ---------------------------------------------------------------- ciel, soleil, brouillard
  buildSky() {
    const sc = this.scene;
    const sky = new Sky(); sky.scale.setScalar(4000); sc.add(sky);
    const u = sky.material.uniforms;
    u.turbidity.value = 4.5; u.rayleigh.value = 1.8; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.82;
    const elev = 17, azim = 235;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
    u.sunPosition.value.copy(sun);
    this.sunDir = sun.clone();
    // éclairage
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x7a6a58, 0.85); sc.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffd7a8, 3.0);
    this.sun.castShadow = this.q.shadow > 0;
    this.sun.shadow.mapSize.set(this.q.shadow || 1024, this.q.shadow || 1024);
    const sh = this.sun.shadow.camera; sh.left = -42; sh.right = 42; sh.top = 42; sh.bottom = -42; sh.near = 1; sh.far = 160;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04; this.sun.shadow.radius = 3;
    sc.add(this.sun); sc.add(this.sun.target);
    this.amb = new THREE.AmbientLight(0xffffff, 0.34); sc.add(this.amb);
    sc.fog = new THREE.FogExp2(0xb9c6d6, 0.0105);
    // environnement (reflets)
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene(); const s2 = new Sky(); s2.scale.setScalar(4000); Object.assign(s2.material.uniforms.turbidity, { value: 4.5 }); s2.material.uniforms.rayleigh.value = 1.8; s2.material.uniforms.sunPosition.value.copy(sun); envScene.add(s2);
    sc.environment = pm.fromScene(envScene, 0.02).texture; sc.environmentIntensity = 0.55; pm.dispose();
  }
  followSun(pos) {
    this.sun.position.copy(pos).addScaledVector(this.sunDir, 90); this.sun.target.position.copy(pos);
    this.sun.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- volumes (murs, dalles…)
  buildBoxes() {
    const w = this.world, merged = {};
    for (const b of w.boxes) {
      if (b.hidden || b.kind === 'prep') continue;
      if (b.kind === 'door') continue;
      const dyn = b.kind === 'wall' || b.kind === 'reinf' || b.kind === 'hatch' || b.kind === 'barricade';
      let mat = b.mat; if (b.kind === 'barricade') mat = 'plank';
      if (mat === 'plaster2' && b.y1 > 3) mat = 'facade';
      const [su, sv] = MATS[mat] || MATS.concrete;
      const acc = dyn ? new Acc() : (merged[mat] ||= new Acc());
      pushBox(acc, b, su, sv);
      if (dyn) {
        const m = new THREE.Mesh(geoOf(acc), this.mats[mat]);
        m.castShadow = m.receiveShadow = true; m.userData.box = b; m.userData.mat = mat;
        if (b.kind === 'barricade') m.visible = false;
        this.scene.add(m); this.boxMesh.set(b.id, m);
        if (b.kind === 'reinf') this.setReinf(b.id, true);
      }
    }
    for (const [mat, acc] of Object.entries(merged)) {
      const m = new THREE.Mesh(geoOf(acc), this.mats[mat]); m.castShadow = true; m.receiveShadow = true; this.scene.add(m);
    }
  }
  setReinf(id, on) {
    const m = this.boxMesh.get(id); if (!m) return;
    if (on) {
      const b = m.userData.box; const [su, sv] = MATS.reinf; const acc = new Acc(); pushBox(acc, b, su, sv);
      m.geometry.dispose(); m.geometry = geoOf(acc); m.material = this.mats.reinf;
    }
  }
  resetWall(id) { const m = this.boxMesh.get(id); if (!m) return; const b = m.userData.box, mat = m.userData.mat; const [su, sv] = MATS[mat]; const acc = new Acc(); pushBox(acc, b, su, sv); m.geometry.dispose(); m.geometry = geoOf(acc); m.material = this.mats[mat]; }
  setBoxAlive(id, alive) { const m = this.boxMesh.get(id); if (m) m.visible = alive; }

  // ---------------------------------------------------------------- vitres, cadres, portes, barricades
  buildOpenings() {
    const w = this.world;
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x9fc7e6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28, transmission: 0, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
    const frameMat = this.mc(0x2d3136, 0.5, 0.6);
    const doorMat = this.mc(0x6b4a2e, 0.65, 0);
    for (const o of w.openings) {
      const obj = { o, glass: null, leaf: null, bar: w.boxes[o.bar.id] };
      const g = new THREE.Group(); this.scene.add(g);
      const cy0 = o.type === 'window' ? o.y0 + 0.8 : o.y0, cy1 = o.type === 'window' ? o.y0 + 2.65 : o.y0 + 2.3;
      const len = o.b - o.a, hgt = cy1 - cy0;
      const along = (a, b2, ya, yb, th) => { // petit parallélépipède dans le plan du mur
        const m = new THREE.Mesh(new THREE.BoxGeometry(o.ax === 'x' ? b2 - a : th, yb - ya, o.ax === 'x' ? th : b2 - a), frameMat);
        m.position.set(o.ax === 'x' ? (a + b2) / 2 : o.c, (ya + yb) / 2, o.ax === 'x' ? o.c : (a + b2) / 2); m.castShadow = true; g.add(m); return m;
      };
      const ft = o.t + 0.04, fw = 0.07;
      along(o.a, o.a + fw, cy0, cy1, ft); along(o.b - fw, o.b, cy0, cy1, ft); along(o.a, o.b, cy1 - fw, cy1, ft);
      if (o.type === 'window') {
        along(o.a, o.b, cy0, cy0 + fw, ft + 0.08);
        along((o.a + o.b) / 2 - 0.025, (o.a + o.b) / 2 + 0.025, cy0, cy1, 0.06);
        const gm = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.1, hgt - 0.1), glassMat);
        gm.position.set(o.ax === 'x' ? (o.a + o.b) / 2 : o.c, (cy0 + cy1) / 2, o.ax === 'x' ? o.c : (o.a + o.b) / 2);
        if (o.ax === 'z') gm.rotation.y = Math.PI / 2;
        g.add(gm); obj.glass = gm;
      } else {
        // battant de porte pivotant (charnière côté a)
        const pivot = new THREE.Group();
        pivot.position.set(o.ax === 'x' ? o.a : o.c, o.y0, o.ax === 'x' ? o.c : o.a);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(o.ax === 'x' ? len - 0.06 : 0.05, 2.28, o.ax === 'x' ? 0.05 : len - 0.06), doorMat);
        leaf.position.set(o.ax === 'x' ? (len - 0.06) / 2 + 0.03 : 0, 1.14, o.ax === 'x' ? 0 : (len - 0.06) / 2 + 0.03); leaf.castShadow = true;
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.16), this.mc(0xcccccc, 0.3, 0.9));
        handle.position.set(o.ax === 'x' ? len - 0.2 : 0.04, 1.0, o.ax === 'x' ? 0.04 : len - 0.2); if (o.ax === 'x') handle.rotation.y = Math.PI / 2;
        pivot.add(leaf, handle);
        if (o.type === 'door' && /entrée|HB-entrée|porte sud|vitrine/.test(o.name)) { /* porte vitrée possible */ }
        g.add(pivot); obj.leaf = pivot;
      }
      obj.group = g;
      this.openingObjs.push(obj);
      this.applyOpening(o.id, (o.door && o.door.alive ? 1 : 0) | (o.bar.alive ? 2 : 0));
    }
  }
  applyOpening(i, bits) {
    const ob = this.openingObjs[i]; if (!ob) return; const o = ob.o;
    const closed = !!(bits & 1), bar = !!(bits & 2), broken = !!(bits & 4);
    if (o.door) o.door.alive = closed; o.bar.alive = bar; o.broken = broken;
    if (ob.glass) ob.glass.visible = !broken;
    const bm = this.boxMesh.get(o.bar.id); if (bm) bm.visible = bar;
    if (ob.leaf) { ob.leaf.visible = !ob.destroyed; ob.leaf.rotation.y = closed ? 0 : (o.ax === 'x' ? -1.45 : 1.45); }
  }
  destroyDoor(i) { const ob = this.openingObjs[i]; if (ob) { ob.destroyed = true; if (ob.leaf) ob.leaf.visible = false; } }

  // ---------------------------------------------------------------- sol, routes, parcs
  buildGround() {
    const sc = this.scene, map = this.map;
    const base = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.mats.paving.clone());
    base.material.vertexColors = false; base.material.map = base.material.map.clone(); base.material.map.repeat.set(900 / 4, 900 / 4); base.material.map.needsUpdate = true;
    base.material.bumpMap = base.material.map; base.material.polygonOffset = false;
    base.rotation.x = -Math.PI / 2; base.receiveShadow = true; sc.add(base);
    const ribbon = (pts, wdt, mat, y, su) => {
      const p = [], u = [], idx = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 0.01) continue;
        const nx = -dz / L * wdt / 2, nz = dx / L * wdt / 2; const bI = p.length / 3;
        p.push(x0 + nx, y, z0 + nz, x0 - nx, y, z0 - nz, x1 - nx, y, z1 - nz, x1 + nx, y, z1 + nz);
        for (let k = 0; k < 4; k++) u.push(p[(bI + k) * 3] / su, p[(bI + k) * 3 + 2] / su);
        idx.push(bI, bI + 2, bI + 1, bI, bI + 3, bI + 2);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; sc.add(m); return m;
    };
    const polyFlat = (poly, mat, y, su) => {
      const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, z)));
      const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); // (x,y)->(x,0,y) avec inversion de sens
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) { pos.setY(i, y); uv.setXY(i, pos.getX(i) / su, pos.getZ(i) / su); }
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.material.side = THREE.DoubleSide; sc.add(m);
    };
    const asph = this.flatMat('asphalt'), pav = this.flatMat('paving'), grass = this.flatMat('grass');
    for (const a of map.areas) {
      if (a.kind === 'park' || a.kind === 'playground') polyFlat(a.poly, grass, 0.012, 4);
      else if (a.kind === 'parking') polyFlat(a.poly, asph, 0.016, 4);
      else if (a.kind === 'pitch') polyFlat(a.poly, this.mc(0x3d6e4a, 0.9), 0.014, 4);
    }
    const lineMat = this.mc(0xf0f0e8, 0.7);
    for (const r of map.roads) {
      // ignore les tronçons situés dans les bâtiments
      const keep = []; let cur = [];
      for (let i = 0; i < r.pts.length - 1; i++) {
        const mx = (r.pts[i][0] + r.pts[i + 1][0]) / 2, mz = (r.pts[i][1] + r.pts[i + 1][1]) / 2;
        if (this.world._insideBuilding(mx, mz)) { if (cur.length > 1) keep.push(cur); cur = []; } else { if (!cur.length) cur.push(r.pts[i]); cur.push(r.pts[i + 1]); }
      }
      if (cur.length > 1) keep.push(cur);
      for (const pts of keep) {
        if (['tertiary', 'residential', 'service'].includes(r.cls)) {
          ribbon(pts, r.w, asph, 0.03, 4);
          if (r.cls === 'tertiary') this.dashes(pts, lineMat, 0.04);
        } else if (r.cls === 'footway' || r.cls === 'path' || r.cls === 'track' || r.cls === 'steps') ribbon(pts, r.w, this.flatMat('stair'), 0.02, 3);
        else if (r.cls === 'pedestrian') ribbon(pts, r.w, pav, 0.02, 4);
      }
    }
    // passage piéton + places de parking (marquages)
    for (const z of [22, -58]) for (let i = -3; i <= 3; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 3.2), new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.x = -Math.PI / 2; m.position.set(-25.2 + i * 1.1, 0.045, z); m.rotation.z = Math.PI / 2; this.scene.add(m); }
    // trottoir bordé le long de l'avenue : bordures
    const curbMat = this.mc(0xbdbdb5, 0.9);
    for (const x of [-29.15, -20.85]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 130), curbMat); m.position.set(x, 0.07, -8); m.receiveShadow = true; this.scene.add(m); }
    // places de parking sud
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 5), lineMat); m.rotation.x = -Math.PI / 2; m.position.set(-8 + i * 2.9, 0.045, 21.4); this.scene.add(m); }
    // dalles texturées sur la plaza (carrelage clair) et sol du parking sud
    const pk = new THREE.Mesh(new THREE.PlaneGeometry(36, 24), asph); pk.rotation.x = -Math.PI / 2; pk.position.set(8, 0.02, 31); pk.receiveShadow = true; this.scene.add(pk);
    this.addPlazaDecor();
  }
  dashes(pts, mat, y) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1]; const L = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
      for (let d = 0; d < L - 2; d += 5) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 2.2), mat); m.rotation.x = -Math.PI / 2; m.rotation.z = -ang;
        m.position.set(x0 + (x1 - x0) * (d + 1.1) / L, y, z0 + (z1 - z0) * (d + 1.1) / L); this.scene.add(m);
      }
    }
  }
  addPlazaDecor() { }

  // ---------------------------------------------------------------- immeubles d'arrière-plan (OSM)
  buildBackground() {
    const sc = this.scene, map = this.map;
    const side = this.flatMat('facade'); // sera cloné par bâtiment pour la répétition par étage
    const roof = this.flatMat('roof');
    for (const bd of map.buildings) {
      if (bd.id === 86255782 || this.world.rasterIds.has(bd.id)) continue;
      const h = bd.levels * FH + 0.8;
      const shape = new THREE.Shape(bd.poly.map(([x, z]) => new THREE.Vector2(x, z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      g.rotateX(Math.PI / 2); g.translate(0, h, 0);
      // UV côté : bascule en repère mètres (u = longueur / 6, v = hauteur / 3.2)
      const pos = g.attributes.position, uv = g.attributes.uv, nrm = g.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(nrm.getY(i)) < 0.5) uv.setXY(i, (pos.getX(i) * Math.abs(nrm.getZ(i)) + pos.getZ(i) * Math.abs(nrm.getX(i))) / 6, pos.getY(i) / 3.2);
        else uv.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
      }
      const m = new THREE.Mesh(g, [roof, side]); m.castShadow = true; m.receiveShadow = true; sc.add(m);
    }
    // prolongement de la masse du centre commercial hors zone
    const mall = new THREE.Mesh(new THREE.BoxGeometry(60, 9.5, 90), this.mc(0xb9aa96, 0.9));
    mall.position.set(26 + 30, 4.75, -22); mall.castShadow = true; mall.receiveShadow = true; sc.add(mall);
    const mall2 = new THREE.Mesh(new THREE.BoxGeometry(90, 9.5, 40), this.mc(0xb9aa96, 0.9)); mall2.position.set(-9.7 + 35, 4.75, -62 - 20); sc.add(mall2);
    // grande façade du centre commercial (bandeaux)
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.2, 52), this.mc(0x3c4a63, 0.5, 0.4)); band.position.set(-10.1, 8.4, -35.5); sc.add(band);
    // masse nord (face plaza) texture facade
  }

  // ---------------------------------------------------------------- décors
  B(w, h, d, color, rough = 0.7, metal = 0, x = 0, y = 0, z = 0, parent) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mc(color, rough, metal));
    m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; if (parent) parent.add(m); return m;
  }
  cyl(r, h, color, x, y, z, parent, seg = 10, rough = 0.7, metal = 0) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), this.mc(color, rough, metal)); m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  buildDecor() {
    const sc = this.scene;
    for (const d of this.world.decor) {
      const g = this.makeProp(d); if (g) sc.add(g);
    }
  }
  makeProp(d) {
    const g = new THREE.Group(); g.position.set(d.x ?? 0, d.y ?? 0, d.z ?? 0);
    const c = d.c ?? 0x999999, B = (...a) => this.B(...a, g);
    switch (d.t) {
      case 'floor': {
        const [su] = MATS[d.m]; const m = new THREE.Mesh(new THREE.PlaneGeometry(d.x1 - d.x0, d.z1 - d.z0), this.flatMat(d.m).clone());
        m.material.map = this.tex[d.m].clone(); m.material.map.needsUpdate = true; m.material.bumpMap = m.material.map; m.material.map.repeat.set((d.x1 - d.x0) / su, (d.z1 - d.z0) / su);
        m.rotation.x = -Math.PI / 2; m.position.set((d.x0 + d.x1) / 2, d.y, (d.z0 + d.z1) / 2); m.receiveShadow = true; return m;
      }
      case 'table': B(d.w, 0.05, d.d, c, 0.6, 0, 0, 0.72, 0); for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0.06, 0.72, 0.06, 0x333333, 0.5, 0.6, sx * (d.w / 2 - 0.1), 0, sz * (d.d / 2 - 0.1)); break;
      case 'chair': g.rotation.y = d.rot || 0; B(0.4, 0.05, 0.4, 0x2b2b2b, 0.6, 0, 0, 0.45, 0); B(0.4, 0.45, 0.04, 0x2b2b2b, 0.6, 0, 0, 0.5, -0.18); for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0.03, 0.45, 0.03, 0x888888, 0.4, 0.8, sx * 0.17, 0, sz * 0.17); break;
      case 'counter': B(d.w, d.h, d.d, c, 0.5, 0, 0, 0, 0); B(d.w + 0.1, 0.05, d.d + 0.1, 0x444444, 0.4, 0.3, 0, d.h, 0); break;
      case 'cooker': B(d.w, d.h, d.d, 0x9aa0a6, 0.4, 0.7); B(d.w, 0.06, d.d, 0x222222, 0.5, 0.2, 0, d.h, 0); for (let i = 0; i < 4; i++) B(0.28, 0.02, 0.28, 0x111111, 0.4, 0.5, -d.w / 2 + 0.6 + i * (d.w - 1.2) / 3, d.h + 0.06, 0); B(d.w, 0.6, 0.2, 0x8a9096, 0.4, 0.7, 0, 1.6, -d.d / 2 + 0.1); break;
      case 'fridge': B(d.w, d.h, d.d, c, 0.35, 0.6); B(0.04, 0.5, 0.04, 0x222222, 0.4, 0.5, d.w / 2 - 0.2, 0.8, d.d / 2 + 0.02); break;
      case 'fryer': B(d.w, d.h, d.d, 0x70767c, 0.4, 0.7); B(d.w - 0.2, 0.08, d.d - 0.2, 0xd4a020, 0.3, 0.2, 0, d.h, 0); break;
      case 'crate': B(d.w, d.h, d.d, c, 0.85); B(d.w + 0.02, 0.06, d.d + 0.02, 0x6e4e2e, 0.9, 0, 0, d.h * 0.45, 0); break;
      case 'shelf': B(d.w, d.h, d.d, c, 0.6, 0.4); for (let i = 1; i < 5; i++) B(d.w + 0.02, 0.03, d.d + 0.02, 0x555a60, 0.5, 0.5, 0, i * d.h / 5, 0); for (let i = 0; i < 8; i++) B(0.2, 0.25, 0.2, [0xd23c3c, 0x3c8cd2, 0xe0c030, 0x3cd28c][i % 4], 0.6, 0, (i % 2 - 0.5) * d.w * 0.5, (1 + (i % 3)) * d.h / 5 + 0.03, (i - 4) * d.d / 10); break;
      case 'desk': B(d.w, 0.05, d.d, c, 0.5, 0, 0, 0.73, 0); B(d.w - 0.1, 0.7, 0.05, 0x3b2f26, 0.6, 0, 0, 0, d.d / 2 - 0.05); B(0.35, 0.22, 0.03, 0x111111, 0.3, 0.3, 0, 0.78, 0).rotation.x = -0.1; break;
      case 'safe': B(d.w, d.h, d.d, c, 0.35, 0.8); B(0.25, 0.25, 0.03, 0xaaaaaa, 0.3, 0.9, 0, 0.5, d.d / 2 + 0.01); break;
      case 'sofa': B(d.w, 0.45, d.d, c, 0.9); B(d.w, 0.5, 0.2, c, 0.9, 0, 0, 0.3, -d.d / 2 + 0.1); break;
      case 'locker': for (let i = 0; i < Math.max(1, Math.round(Math.max(d.w, d.d) / 0.5)); i++) { const horiz = d.w > d.d; B(horiz ? 0.48 : d.w, d.h, horiz ? d.d : 0.48, c, 0.5, 0.5, horiz ? -d.w / 2 + 0.25 + i * 0.5 : 0, 0, horiz ? 0 : -d.d / 2 + 0.25 + i * 0.5); } break;
      case 'banquette': B(d.w, d.h, d.d, c, 0.8); B(0.1, 0.5, d.d, c, 0.8, 0, -d.w / 2 + 0.05, d.h, 0); break;
      case 'menu': { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01)); break; }
      case 'car': case 'van': {
        const L = Math.max(d.w, d.d), W = Math.min(d.w, d.d); g.rotation.y = d.rot || 0; const van = d.t === 'van';
        const body = this.mc(c, 0.25, 0.7, {}); const glass = this.mc(0x10151c, 0.1, 0.9);
        const lower = new THREE.Mesh(new THREE.BoxGeometry(W, van ? 1.35 : 0.65, L), body); lower.position.y = van ? 0.9 : 0.62; lower.castShadow = true; g.add(lower);
        if (!van) { const cab = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.55, L * 0.52), glass); cab.position.set(0, 1.2, -L * 0.04); cab.castShadow = true; g.add(cab); const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.06, L * 0.48), body); roof.position.set(0, 1.5, -L * 0.04); g.add(roof); }
        else { const w1 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.4, 0.06), glass); w1.position.set(0, 1.35, L / 2 - 0.9); g.add(w1); }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14), this.mc(0x111111, 0.9)); wh.rotation.z = Math.PI / 2; wh.position.set(sx * (W / 2 - 0.05), 0.32, sz * L * 0.32); wh.castShadow = true; g.add(wh); }
        for (const sx of [-1, 1]) { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.05), new THREE.MeshBasicMaterial({ color: 0xfff2c8 })); hl.position.set(sx * (W / 2 - 0.3), 0.7, L / 2); g.add(hl); const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.05), new THREE.MeshBasicMaterial({ color: 0xcc1111 })); tl.position.set(sx * (W / 2 - 0.3), 0.75, -L / 2); g.add(tl); }
        break;
      }
      case 'dumpster': B(d.w, 1.1, d.d, c, 0.6, 0.3); B(d.w + 0.04, 0.08, d.d + 0.04, 0x1d4a34, 0.6, 0.3, 0, 1.1, 0); break;
      case 'pallet': B(d.w, 0.15, d.d, 0x9a7048, 0.9); B(d.w * 0.85, d.h - 0.15, d.d * 0.85, 0xc8a870, 0.9, 0, 0, 0.15, 0); break;
      case 'bin': this.cyl(0.26, d.h, c, 0, 0, 0, g, 10); break;
      case 'bike': B(0.05, 0.05, 1.5, 0x555555, 0.4, 0.7, 0, 0.5, 0); for (const z of [-0.6, 0.6]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 6, 14), this.mc(0x222222)); w.rotation.y = Math.PI / 2; w.position.set(0, 0.35, z); g.add(w); } g.rotation.y = 0; break;
      case 'bench': B(d.w, 0.06, 0.45, 0x7b5535, 0.8, 0, 0, 0.45, 0); B(d.w, 0.4, 0.05, 0x7b5535, 0.8, 0, 0, 0.5, -0.22); B(0.08, 0.45, 0.4, 0x333333, 0.5, 0.6, -d.w / 2 + 0.15, 0, 0); B(0.08, 0.45, 0.4, 0x333333, 0.5, 0.6, d.w / 2 - 0.15, 0, 0); break;
      case 'recycling': B(d.w, d.h, d.d, 0x2e7d32, 0.6, 0.2); B(0.5, 0.3, 0.05, 0xffffff, 0.5, 0, 0, 0.9, d.d / 2 + 0.01); break;
      case 'vending': B(d.w, d.h, d.d, c, 0.35, 0.4); B(d.w * 0.7, 1.0, 0.03, 0xffffcc, 0.2, 0, 0, 0.7, d.d / 2 + 0.01); break;
      case 'planter': B(d.w, d.h, d.d, 0x7d7d79, 0.9); B(d.w - 0.2, 0.3, d.d - 0.2, 0x3a2a1a, 1, 0, 0, d.h - 0.05, 0); for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35 + (i % 2) * 0.1, 0), this.mc([0x2f7a36, 0x3c8f3a, 0x4aa04a][i % 3], 0.9)); b.position.set(-d.w / 2 + 0.4 + i * (d.w - 0.8) / 4, d.h + 0.25, 0); b.castShadow = true; g.add(b); } break;
      case 'kiosk': B(d.w, d.h, d.d, c, 0.7); B(d.w + 0.4, 0.15, d.d + 0.4, 0xc0392b, 0.6, 0, 0, d.h, 0); B(d.w * 0.7, 0.9, 0.03, 0x88aacc, 0.1, 0.2, 0, 1.0, d.d / 2 + 0.01); break;
      case 'block': B(d.w, d.h, d.d, 0xa1a19b, 0.95); break;
      case 'lowwall': B(d.w, d.h, d.d, 0xa39c8c, 0.95); B(d.w + 0.1, 0.1, d.d + 0.1, 0xc2bcae, 0.9, 0, 0, d.h, 0); break;
      case 'busshelter': B(0.08, 2.4, 3.6, 0x405060, 0.4, 0.6, 0, 0, 0); B(1.6, 0.1, 3.8, 0x405060, 0.4, 0.6, 0.6, 2.4, 0); { const gl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.8, 3.4), this.mc(0x9fc7e6, 0.1, 0, { transparent: true, opacity: 0.3 })); gl.position.set(0, 1.3, 0); g.add(gl); } B(1.2, 0.06, 0.4, 0x666666, 0.5, 0.5, 0.5, 0.5, 0); break;
      case 'cone': { const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 10), this.mc(0xff7a00, 0.6)); c2.position.y = 0.35; c2.castShadow = true; g.add(c2); break; }
      case 'tree': {
        const s = d.s || 1;
        this.cyl(0.18 * s, 2.6 * s, 0x5b4129, 0, 0, 0, g, 7, 0.9);
        const cols = [0x2f6f34, 0x3b8a3c, 0x4a9a44];
        for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.IcosahedronGeometry((1.5 - i * 0.2) * s, 1), this.mc(cols[i], 0.95)); f.position.set((i - 1) * 0.5 * s, (3.1 + i * 0.7) * s, (i % 2 - 0.5) * 0.6 * s); f.castShadow = true; g.add(f); }
        break;
      }
      case 'lamp': this.cyl(0.07, 5.6, 0x3a3d42, 0, 0, 0, g, 8, 0.5, 0.6); B(1.2, 0.08, 0.14, 0x3a3d42, 0.5, 0.6, 0.55, 5.6, 0); { const h = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.2), new THREE.MeshBasicMaterial({ color: 0xffe6b0 })); h.position.set(1.0, 5.55, 0); g.add(h); } break;
      case 'hedge': { const m = new THREE.Mesh(new THREE.BoxGeometry(d.x1 - d.x0, 2.2, d.z1 - d.z0), this.mc(0x2f5f2e, 1)); m.position.set((d.x0 + d.x1) / 2, 1.1, (d.z0 + d.z1) / 2); m.castShadow = true; return m; }
      case 'fence': { const grp = new THREE.Group(); const L = Math.max(d.x1 - d.x0, d.z1 - d.z0), horiz = (d.x1 - d.x0) > (d.z1 - d.z0); const m = new THREE.Mesh(new THREE.BoxGeometry(horiz ? L : 0.1, 2.4, horiz ? 0.1 : L), this.mc(0x59616a, 0.5, 0.6)); m.position.set((d.x0 + d.x1) / 2, 1.2, (d.z0 + d.z1) / 2); grp.add(m); return grp; }
      case 'cross': { const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, d.s, d.s * 0.34), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2dff8a).multiplyScalar(2.2) })); const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, d.s * 0.34, d.s), m.material); g.add(m, m2); g.position.set(d.x, d.y, d.z); return g; }
      case 'roof': { // matériel de toit
        const rr = (x, z, w, h, dd, col) => B(w, h, dd, col, 0.6, 0.4, x, 0, z);
        const cx = (d.x0 + d.x1) / 2, cz = (d.z0 + d.z1) / 2; g.position.set(0, d.y + 0.9 - 0.9, 0);
        const ac = this.B(1.6, 0.9, 1.2, 0xb8bcc2, 0.5, 0.5, cx + 4, d.y, cz + 2, g); this.cyl(0.4, 0.1, 0x333333, cx + 4, d.y + 0.9, cz + 2, g, 12);
        this.B(0.7, 1.0, 0.7, 0x8e949a, 0.5, 0.6, cx - 3, d.y, cz - 3, g);
        break;
      }
      case 'mall': return null;
      default: return null;
    }
    if (d.t !== 'floor' && d.t !== 'roof' && d.t !== 'cross') { g.position.set(d.x, d.y || 0, d.z); }
    return g;
  }

  // ---------------------------------------------------------------- enseignes néon
  buildSigns() {
    for (const s of this.world.signs) {
      const aspect = s.w / s.h; const tw = 1024, th = Math.round(1024 / aspect);
      const tex = neonTexture(s.text, s.color, tw, Math.max(64, th));
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.4, s.h + 0.3, 0.12), this.mc(0x15161a, 0.6, 0.3));
      const grp = new THREE.Group(); grp.add(back); m.position.z = 0.07; grp.add(m);
      grp.position.set(s.x, s.y, s.z);
      grp.rotation.y = s.face === 'w' ? -Math.PI / 2 : s.face === 'e' ? Math.PI / 2 : s.face === 's' ? 0 : Math.PI;
      this.scene.add(grp); this.neon.push(m);
      if (s.neon) { const l = new THREE.PointLight(new THREE.Color(s.color), s.big ? 18 : 6, s.big ? 14 : 7, 2); l.position.set(s.x - 1.2, s.y - 0.4, s.z); this.scene.add(l); this.neonLights = (this.neonLights || []).concat(l); }
    }
    // tubes néon autour de l'enseigne H BURGER
    const big = this.world.signs.find(s => s.big);
    if (big) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.9), toneMapped: false });
      for (const [dy, len] of [[-0.9, big.w + 0.4], [0.9, big.w + 0.4]]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), mat); t.position.set(big.x - 0.1, big.y + dy, big.z); this.scene.add(t); }
    }
  }

  // ---------------------------------------------------------------- lumières intérieures (réserve de PointLights réutilisés)
  buildLights() {
    const n = this.q.lights;
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffe6c0, 0, 9, 2); l.visible = false; this.scene.add(l); this.lightPool.push(l); }
    // ampoules / dalles lumineuses
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.6), toneMapped: false });
    for (const L of this.world.lights) {
      if (L.y > 6.5) continue; // lampadaires gérés par le décor
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.35), mat); m.position.set(L.x, L.y + 0.12, L.z); this.scene.add(m);
    }
    this.lightT = 0;
  }
  updateLights(camPos, dt) {
    this.lightT -= dt; if (this.lightT > 0 || !this.lightPool.length) return; this.lightT = 0.25;
    const arr = this.world.lights.map(l => ({ l, d: (l.x - camPos.x) ** 2 + (l.y - camPos.y) ** 2 + (l.z - camPos.z) ** 2 })).sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.lightPool.length; i++) {
      const p = this.lightPool[i], s = arr[i];
      if (!s || s.d > 40 * 40) { p.visible = false; continue; }
      p.visible = true; p.position.set(s.l.x, s.l.y, s.l.z); p.color.setHex(s.l.color); p.intensity = s.l.intensity * 2.2; p.distance = s.l.dist + 2;
    }
  }

  // ---------------------------------------------------------------- boîtes dynamiques (bouclier)
  addDynBox(id, b, kind) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b[3] - b[0], b[4] - b[1], b[5] - b[2]), this.mc(0x3a6a9a, 0.2, 0.6, { transparent: true, opacity: 0.85 }));
    m.position.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); m.castShadow = true; this.scene.add(m); this.dynMesh.set(id, m);
  }
  removeDynBox(id) { const m = this.dynMesh.get(id); if (m) { this.scene.remove(m); this.dynMesh.delete(id); } }
  clearDyn() { for (const id of [...this.dynMesh.keys()]) this.removeDynBox(id); }
}
