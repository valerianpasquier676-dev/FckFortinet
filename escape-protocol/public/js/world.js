// Construction du monde 3D à partir de la grille envoyée par le serveur + collisions + guidage.
import * as THREE from 'three';
import { TILE, WALL_H } from './shared.js';
import * as TX from './textures.js';

const T = TILE;
export const tileOf = (v) => Math.floor((v + T / 2) / T);

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

let TEXCACHE = null;
function textures() {
  if (TEXCACHE) return TEXCACHE;
  TEXCACHE = {
    walls: TX.makeWallTextures(), floor: TX.makeFloorTexture(), ceil: TX.makeCeilingTexture(), hazard: TX.makeHazardTexture(),
    truck: TX.makeTruckDecal(), door: TX.makeDoorTexture(), glowW: TX.makeGlowTexture('255,255,255'), glowR: TX.makeGlowTexture('255,40,40'),
    glowG: TX.makeGlowTexture('60,255,120'), glowC: TX.makeGlowTexture('80,240,255'),
  };
  return TEXCACHE;
}
export function glowTextures() { const t = textures(); return { w: t.glowW, r: t.glowR, g: t.glowG, c: t.glowC }; }

export class World {
  constructor(scene, level) {
    this.scene = scene; this.level = level;
    this.w = level.w; this.h = level.h;
    this.grid = level.grid.map(r => r.split('').map(Number));
    this.group = new THREE.Group(); scene.add(this.group);
    this.anim = []; this.lamps = []; this.levers = []; this.t = 0;
    this.rng = mulberry32(level.seed || 1);
    this.build();
  }

  solid(tx, tz, crouch) {
    if (tx < 0 || tz < 0 || tx >= this.w || tz >= this.h) return true;
    const v = this.grid[tz][tx];
    return v === 1 || v === 3 || (v === 2 && !crouch);
  }
  isHole(tx, tz) { return tx >= 0 && tz >= 0 && tx < this.w && tz < this.h && this.grid[tz][tx] === 2; }

  /** pousse le cercle (x,z,r) hors des cases pleines. Retourne true si collision. */
  collide(p, r, crouch) {
    let hit = false;
    for (let it = 0; it < 3; it++) {
      const gx = tileOf(p.x), gz = tileOf(p.z);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const tx = gx + dx, tz = gz + dz;
        if (!this.solid(tx, tz, crouch)) continue;
        const minX = tx * T - T / 2, maxX = tx * T + T / 2, minZ = tz * T - T / 2, maxZ = tz * T + T / 2;
        const nx = Math.max(minX, Math.min(p.x, maxX)), nz = Math.max(minZ, Math.min(p.z, maxZ));
        let ox = p.x - nx, oz = p.z - nz, d2 = ox * ox + oz * oz;
        if (d2 < r * r) {
          hit = true;
          if (d2 < 1e-8) { // centre dans la case : sortir par le côté le plus proche
            const l = p.x - minX, rr = maxX - p.x, u = p.z - minZ, dd = maxZ - p.z, m = Math.min(l, rr, u, dd);
            if (m === l) p.x = minX - r; else if (m === rr) p.x = maxX + r; else if (m === u) p.z = minZ - r; else p.z = maxZ + r;
          } else { const d = Math.sqrt(d2), k = (r - d) / d; p.x += ox * k; p.z += oz * k; }
        }
      }
    }
    return hit;
  }

  hasLOS(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), steps = Math.ceil(d / 0.8);
    for (let i = 1; i < steps; i++) { const tx = tileOf(ax + dx * i / steps), tz = tileOf(az + dz * i / steps); if (this.solid(tx, tz, false)) return false; }
    return true;
  }

  /** BFS pour le guidage (les trous sont franchissables par le joueur) */
  pathTo(sx, sz, tx, tz) {
    const w = this.w, N = w * this.h, prev = new Int32Array(N).fill(-2);
    const s = sz * w + sx, g = tz * w + tx; if (sx < 0 || sz < 0 || sx >= w || sz >= this.h) return [];
    const q = [s]; prev[s] = -1;
    for (let i = 0; i < q.length; i++) {
      const c = q[i]; if (c === g) break;
      const cx = c % w, cz = (c / w) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= w || nz >= this.h) continue;
        const v = this.grid[nz][nx]; if (v === 1 || v === 3) continue;
        const ni = nz * w + nx; if (prev[ni] !== -2) continue; prev[ni] = c; q.push(ni);
      }
    }
    if (prev[g] === -2) return [];
    const out = []; for (let c = g; c !== -1; c = prev[c]) out.push({ x: c % w, z: (c / w) | 0 });
    return out.reverse();
  }

  // ---------------------------------------------------------------- construction
  build() {
    const tx = textures(), L = this.level, g = this.group, W = this.w, H = this.h, rng = this.rng;

    // --- murs (3 matières) : on n'instancie que les cases visibles (au contact d'une case ouverte)
    const wallMats = tx.walls.map(t => new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 2.2, roughness: 0.93, metalness: 0.02 }));
    const boxGeo = new THREE.BoxGeometry(T, WALL_H, T);
    const holeH = WALL_H - 1.2, holeGeo = new THREE.BoxGeometry(T, holeH, T);
    const buckets = [[], [], []], holes = [];
    const open = (x, z) => x >= 0 && z >= 0 && x < W && z < H && this.grid[z][x] !== 1;
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      const v = this.grid[z][x];
      let vis = false;
      for (let dz = -1; dz <= 1 && !vis; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && open(x + dx, z + dz)) { vis = true; break; }
      if (!vis && v === 1) continue;
      if (v === 1) {
        const border = x === 0 || z === 0 || x === W - 1 || z === H - 1;
        const r = rng(); buckets[border ? 0 : r < 0.5 ? 0 : r < 0.8 ? 1 : 2].push([x, z]);
      } else if (v === 2) holes.push([x, z]);
    }
    const dummy = new THREE.Object3D();
    buckets.forEach((list, i) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(boxGeo, wallMats[i], list.length);
      list.forEach(([x, z], k) => { dummy.position.set(x * T, WALL_H / 2, z * T); dummy.rotation.set(0, Math.floor(rng() * 4) * Math.PI / 2, 0); dummy.updateMatrix(); im.setMatrixAt(k, dummy.matrix); });
      im.castShadow = true; im.receiveShadow = true; g.add(im);
    });
    if (holes.length) {
      const im = new THREE.InstancedMesh(holeGeo, wallMats[1], holes.length);
      const rim = new THREE.InstancedMesh(new THREE.BoxGeometry(T + 0.04, 0.16, T + 0.04), new THREE.MeshBasicMaterial({ map: tx.hazard }), holes.length);
      holes.forEach(([x, z], k) => {
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(x * T, 1.2 + holeH / 2, z * T); dummy.updateMatrix(); im.setMatrixAt(k, dummy.matrix);
        dummy.position.set(x * T, 1.12, z * T); dummy.updateMatrix(); rim.setMatrixAt(k, dummy.matrix);
      });
      im.castShadow = true; im.receiveShadow = true; g.add(im); g.add(rim);
    }

    // --- sol & plafond
    const gw = W * T, gh = H * T, cxm = (W - 1) * T / 2, czm = (H - 1) * T / 2;
    tx.floor.map.repeat.set(W, H); tx.floor.bump.repeat.set(W, H);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), new THREE.MeshStandardMaterial({ map: tx.floor.map, bumpMap: tx.floor.bump, bumpScale: 1.6, roughness: 0.75, metalness: 0.08 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cxm, 0, czm); floor.receiveShadow = true; g.add(floor);
    tx.ceil.map.repeat.set(W, H); tx.ceil.bump.repeat.set(W, H);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), new THREE.MeshStandardMaterial({ map: tx.ceil.map, bumpMap: tx.ceil.bump, bumpScale: 1.2, roughness: 0.95 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(cxm, WALL_H, czm); ceil.receiveShadow = true; g.add(ceil);

    // --- camion (zone de dépôt)
    const T0 = L.truck, tw = (T0.x1 - T0.x0 + 1) * T, th = (T0.z1 - T0.z0 + 1) * T;
    const tcx = (T0.x0 + T0.x1) / 2 * T, tcz = (T0.z0 + T0.z1) / 2 * T;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), new THREE.MeshBasicMaterial({ map: tx.truck, transparent: true, depthWrite: false }));
    decal.rotation.x = -Math.PI / 2; decal.position.set(tcx, 0.03, tcz); g.add(decal);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, WALL_H, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x33ff88, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(tcx, WALL_H / 2, tcz); g.add(beam); this.anim.push((t) => { beam.material.opacity = 0.14 + Math.sin(t * 2) * 0.04; });
    const tl = new THREE.PointLight(0x33ff88, 6, 14, 2); tl.position.set(tcx, 3, tcz); g.add(tl);
    this.truckCenter = { x: tcx, z: tcz };

    // --- porte de sortie
    const ex = L.exit;
    this.door = new THREE.Mesh(new THREE.BoxGeometry(T * 0.98, WALL_H * 0.98, T * 0.98), new THREE.MeshStandardMaterial({ map: tx.door, roughness: 0.6, metalness: 0.6, emissive: 0x330000, emissiveIntensity: 0.6 }));
    this.door.position.set(ex.x * T, WALL_H / 2, ex.z * T); g.add(this.door);
    this.doorGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx.glowR, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.doorGlow.scale.set(6, 6, 1); this.doorGlow.position.set(L.exitApproach.x * T, 2.6, L.exitApproach.z * T); g.add(this.doorGlow);
    this.exitBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, WALL_H, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x55eeff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.exitBeam.position.set(ex.x * T, WALL_H / 2, ex.z * T); g.add(this.exitBeam);
    this.doorOpen = 0; this.doorTarget = L.exitOpen ? 1 : 0;
    if (L.exitOpen) this.setExitOpen(true, true);

    // --- leviers
    L.levers.forEach((lv) => this.buildLever(lv));

    // --- lampes de plafond (lumières factices + 2 vraies lumières qui suivent le joueur)
    const lampGeo = new THREE.BoxGeometry(1.5, 0.07, 0.45);
    const lm = {
      ok: new THREE.MeshBasicMaterial({ color: 0xcfd6ff }), dim: new THREE.MeshBasicMaterial({ color: 0x8a8f9e }),
      fl1: new THREE.MeshBasicMaterial({ color: 0xcfd6ff }), fl2: new THREE.MeshBasicMaterial({ color: 0xffe9c0 }), dead: new THREE.MeshBasicMaterial({ color: 0x1a1a1c }),
    };
    this.lampMats = lm;
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      if (this.grid[z][x] !== 0) continue;
      const inTruck = x >= T0.x0 && x <= T0.x1 && z >= T0.z0 && z <= T0.z1;
      const r = rng(); if (!inTruck && r > 0.2) continue; if (inTruck && ((x - T0.x0) % 2 || (z - T0.z0) % 2)) continue;
      const kind = inTruck ? 'ok' : (r < 0.03 ? 'fl1' : r < 0.06 ? 'fl2' : r < 0.09 ? 'dead' : r < 0.14 ? 'dim' : 'ok');
      const m = new THREE.Mesh(lampGeo, lm[kind]); m.position.set(x * T, WALL_H - 0.05, z * T); m.rotation.y = rng() < 0.5 ? 0 : Math.PI / 2; g.add(m);
      if (kind !== 'dead') this.lamps.push({ x: x * T, z: z * T, kind });
    }
    this.poolLights = [0, 1].map(() => { const l = new THREE.PointLight(0xaab6ff, 0, 15, 2); l.position.set(0, WALL_H - 0.6, 0); g.add(l); return l; });

    // --- décor mural : graffitis, tuyaux, voyants d'alerte
    const faces = [];
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      if (this.grid[z][x] !== 1) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.grid[z + dz][x + dx] === 0) faces.push({ x, z, dx, dz });
    }
    // mélange déterministe
    for (let i = faces.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [faces[i], faces[j]] = [faces[j], faces[i]]; }
    const nGraf = Math.min(faces.length, 10 + Math.floor(W / 2));
    const grafTexts = [...TX.GRAFFITI_LIST].sort(() => rng() - 0.5);
    for (let i = 0; i < nGraf; i++) {
      const f = faces[i], text = grafTexts[i % grafTexts.length];
      const p = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.94), new THREE.MeshBasicMaterial({ map: TX.makeGraffiti(text, i), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      p.material.color.setScalar(0.55);
      p.position.set(f.x * T + f.dx * (T / 2 + 0.02), 1.5 + rng() * 0.7, f.z * T + f.dz * (T / 2 + 0.02) + (f.dz ? 0 : (rng() - 0.5) * 1.2));
      if (f.dz) p.position.x += (rng() - 0.5) * 1.2;
      p.rotation.y = Math.atan2(f.dx, f.dz); g.add(p);
    }
    const pipeGeo = new THREE.CylinderGeometry(0.11, 0.11, T, 8), pipeMat = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.8 });
    const pipes = faces.slice(nGraf).filter(() => rng() < 0.16);
    if (pipes.length) {
      const im = new THREE.InstancedMesh(pipeGeo, pipeMat, pipes.length);
      pipes.forEach((f, k) => {
        dummy.position.set(f.x * T + f.dx * (T / 2 + 0.14), WALL_H - 0.5 - (k % 3) * 0.2, f.z * T + f.dz * (T / 2 + 0.14));
        dummy.rotation.set(f.dz ? 0 : Math.PI / 2, 0, f.dz ? Math.PI / 2 : 0); dummy.updateMatrix(); im.setMatrixAt(k, dummy.matrix);
      });
      im.rotation.set(0, 0, 0); g.add(im);
    }
    const sirenMat = new THREE.MeshBasicMaterial({ color: 0xff2200 });
    const sirens = faces.slice(nGraf).filter(() => rng() < 0.04);
    sirens.forEach((f) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), sirenMat);
      m.position.set(f.x * T + f.dx * (T / 2 + 0.1), 3.3, f.z * T + f.dz * (T / 2 + 0.1)); g.add(m);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx.glowR, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
      s.scale.set(2.6, 2.6, 1); s.position.copy(m.position); g.add(s);
      const ph = rng() * 6; this.anim.push((t) => { s.material.opacity = 0.2 + Math.max(0, Math.sin(t * 3 + ph)) * 0.6; });
    });
  }

  buildLever(lv) {
    const tx = textures(), g = new THREE.Group();
    // appuyé contre un mur voisin
    let dir = [0, 1];
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.grid[lv.z + d[1]] && this.grid[lv.z + d[1]][lv.x + d[0]] === 1) { dir = d; break; }
    g.position.set(lv.x * T + dir[0] * 1.45, 0, lv.z * T + dir[1] * 1.45);
    g.rotation.y = Math.atan2(-dir[0], -dir[1]);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.6, 0.5), new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.5, metalness: 0.7 }));
    cab.position.y = 0.8; g.add(cab);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.05), new THREE.MeshStandardMaterial({ color: 0x1a1d20, roughness: 0.8 })); plate.position.set(0, 1.0, 0.27); g.add(plate);
    const pivot = new THREE.Group(); pivot.position.set(0, 1.0, 0.32); g.add(pivot);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.9, roughness: 0.3 })); stick.position.y = 0.27; pivot.add(stick);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff2020 })); knob.position.y = 0.58; pivot.add(knob);
    pivot.rotation.x = 0.7;
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), lampMat); lamp.position.set(0, 1.5, 0.3); g.add(lamp);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx.glowR, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.set(3.4, 3.4, 1); glow.position.set(0, 1.5, 0.5); g.add(glow);
    // balise verticale pour repérer le levier de loin
    const bm = new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, WALL_H, 10, 1, true), bm); beacon.position.set(0, WALL_H / 2, 0.3); g.add(beacon);
    this.group.add(g);
    const obj = { id: lv.id, active: !!lv.active, pivot, lampMat, glow, knob, bm, ph: Math.random() * 6 };
    this.levers[lv.id] = obj; if (lv.active) this.setLever(lv.id, true, true);
  }

  setLever(id, active, instant = false) {
    const o = this.levers[id]; if (!o) return; o.active = active; o.target = active ? -0.7 : 0.7; if (instant) o.pivot.rotation.x = o.target;
    const col = active ? 0x22ff66 : 0xff2020;
    o.lampMat.color.setHex(col); o.knob.material.color.setHex(col); o.bm.color.setHex(col); o.glow.material.map = active ? textures().glowG : textures().glowR; o.glow.material.needsUpdate = true;
  }

  setExitOpen(open, instant = false) {
    this.doorTarget = open ? 1 : 0; if (instant) this.doorOpen = this.doorTarget;
    this.grid[this.level.exit.z][this.level.exit.x] = open ? 0 : 3;
    this.doorGlow.material.map = open ? textures().glowC : textures().glowR; this.doorGlow.material.needsUpdate = true;
  }

  update(t, dt, camPos) {
    this.t = t;
    for (const f of this.anim) f(t);
    for (const o of this.levers) if (o) { o.pivot.rotation.x += ((o.target ?? 0.7) - o.pivot.rotation.x) * Math.min(1, dt * 8); if (!o.active) o.glow.material.opacity = 0.5 + Math.sin(t * 4 + o.ph) * 0.3; else o.glow.material.opacity = 0.5; }
    // porte qui coulisse vers le haut
    this.doorOpen += (this.doorTarget - this.doorOpen) * Math.min(1, dt * 1.6);
    this.door.position.y = WALL_H / 2 + this.doorOpen * (WALL_H + 0.5);
    this.exitBeam.material.opacity = this.doorOpen * (0.22 + Math.sin(t * 3) * 0.05);
    // lampes qui clignotent
    const lm = this.lampMats;
    lm.fl1.color.setScalar(Math.random() < 0.08 ? 0.05 : (0.7 + Math.random() * 0.3)).multiply(new THREE.Color(0.8, 0.85, 1));
    lm.fl2.color.setScalar(Math.sin(t * 11) > 0.6 ? 0.1 : 0.9).multiply(new THREE.Color(1, 0.9, 0.7));
    // 2 vraies lumières sur les lampes les plus proches (donne des flaques de lumière)
    if (camPos) {
      let best = [null, null], bd = [1e9, 1e9];
      for (const l of this.lamps) {
        if (l.kind === 'dead') continue;
        const d = (l.x - camPos.x) ** 2 + (l.z - camPos.z) ** 2;
        if (d < bd[0]) { bd[1] = bd[0]; best[1] = best[0]; bd[0] = d; best[0] = l; } else if (d < bd[1]) { bd[1] = d; best[1] = l; }
      }
      this.poolLights.forEach((pl, i) => { const l = best[i]; if (!l) { pl.intensity = 0; return; } pl.position.set(l.x, WALL_H - 0.7, l.z); const k = l.kind === 'dim' ? 0.4 : l.kind === 'fl1' ? (lm.fl1.color.r > 0.4 ? 1 : 0.05) : l.kind === 'fl2' ? (Math.sin(t * 11) > 0.6 ? 0.1 : 1) : 1; pl.intensity += (k * 9 - pl.intensity) * 0.3; });
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}
