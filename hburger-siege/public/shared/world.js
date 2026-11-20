// Monde de jeu : géométrie générée de façon procédurale (partagée client / serveur).
// Repère : X = est (tourné pour aligner l'avenue de Verdun), Z = sud, Y = haut. Unités : mètres.
import { PLAYER } from './defs.js';

export const FH = 3.2;      // hauteur d'étage
export const SL = 0.3;      // épaisseur de dalle
const CELL = 4;
const WALL_HP = 160, REINF_HP = 2000, HATCH_HP = 140, BAR_HP = 110;

export class World {
  constructor(map) {
    this.map = map;
    this.zone = map.zone;
    this.boxes = [];
    this.grid = new Map();
    this.openings = [];
    this.decor = [];
    this.lights = [];
    this.signs = [];
    this.sites = [];
    this.spawns = { atk: [], def: [] };
    this.rasterIds = new Set();
    this.prepBoxes = [];
    this.rev = 0; this.dynN = 0; this.dynMap = new Map();
    this._build();
  }

  // ------------------------------------------------------------ boîtes & grille
  add(x0, y0, z0, x1, y1, z1, o = {}) {
    const kind = o.kind || 'solid';
    const hpDef = kind === 'wall' ? WALL_HP : kind === 'reinf' ? REINF_HP : kind === 'hatch' ? HATCH_HP : kind === 'barricade' ? BAR_HP : kind === 'door' ? 90 : 0;
    const b = {
      id: o.dyn ? (o.id ?? (1e6 + this.dynN++)) : this.boxes.length, x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1),
      kind, mat: o.mat || 'concrete', hp: o.hp ?? hpDef, alive: o.alive !== false, hidden: !!o.hidden,
      move: o.move !== false, bullet: o.bullet !== false, dyn: !!o.dyn, team: o.team || null, st: o.st || null,
    };
    b.maxhp = b.hp; b.k0 = kind; b.hp0 = b.hp;
    if (o.dyn) this.dynMap.set(b.id, b); else this.boxes.push(b);
    this._index(b);
    return b;
  }
  _index(b) {
    const i0 = Math.floor(b.x0 / CELL), i1 = Math.floor(b.x1 / CELL), j0 = Math.floor(b.z0 / CELL), j1 = Math.floor(b.z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i * 4096 + j; let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(b);
    }
  }
  // Boîte dynamique (bouclier, etc.) : retourne la boîte (ids partagés client/serveur dans l'ordre de création)
  addDyn(x0, y0, z0, x1, y1, z1, o) { return this.add(x0, y0, z0, x1, y1, z1, { ...o, dyn: true }); }
  removeDyn(b) {
    if (!b) return; b.alive = false; this.dynMap.delete(b.id);
    const i0 = Math.floor(b.x0 / CELL), i1 = Math.floor(b.x1 / CELL), j0 = Math.floor(b.z0 / CELL), j1 = Math.floor(b.z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = this.grid.get(i * 4096 + j); if (a) { const k = a.indexOf(b); if (k >= 0) a.splice(k, 1); } }
  }
  getBox(id) { return id >= 1e6 ? this.dynMap.get(id) : this.boxes[id]; }
  resetRound() {
    for (const b of [...this.dynMap.values()]) this.removeDyn(b);
    for (const b of this.boxes) {
      if (b.kind === 'prep') { b.alive = false; continue; }
      b.kind = b.k0; b.hp = b.hp0; b.maxhp = b.hp0; b.st = null;
      if (b.k0 === 'door' || b.k0 === 'barricade') b.alive = false; else b.alive = true;
    }
    for (const o of this.openings) o.broken = false;
  }

  collide(x, y, z, h, r = PLAYER.r) {
    if (y < -0.001) return true;
    const x0 = x - r, x1 = x + r, z0 = z - r, z1 = z + r, y1 = y + h;
    const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.grid.get(i * 4096 + j); if (!a) continue;
      for (let n = 0; n < a.length; n++) {
        const b = a[n];
        if (!b.alive || !b.move) continue;
        if (x1 > b.x0 && x0 < b.x1 && z1 > b.z0 && z0 < b.z1 && y1 > b.y0 + 1e-4 && y < b.y1 - 1e-4) return true;
      }
    }
    return false;
  }

  // Lancer de rayon : renvoie {t, box, nx, ny, nz} ou null. opts.bullet : ne considère que les boîtes qui arrêtent les balles.
  raycast(ox, oy, oz, dx, dy, dz, maxT, filter) {
    let best = null, bt = maxT;
    // DDA 2D sur la grille
    let ci = Math.floor(ox / CELL), cj = Math.floor(oz / CELL);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(CELL / dx) : Infinity, tdz = dz !== 0 ? Math.abs(CELL / dz) : Infinity;
    let tmx = dx !== 0 ? ((dx > 0 ? (ci + 1) * CELL - ox : ox - ci * CELL) / Math.abs(dx)) : Infinity;
    let tmz = dz !== 0 ? ((dz > 0 ? (cj + 1) * CELL - oz : oz - cj * CELL) / Math.abs(dz)) : Infinity;
    let guard = 0;
    for (;;) {
      const a = this.grid.get(ci * 4096 + cj);
      if (a) for (let n = 0; n < a.length; n++) {
        const b = a[n];
        if (!b.alive || !b.bullet) continue;
        if (filter && !filter(b)) continue;
        const r = rayBox(ox, oy, oz, dx, dy, dz, b);
        if (r && r.t < bt && r.t >= 0) { bt = r.t; best = { t: r.t, box: b, nx: r.nx, ny: r.ny, nz: r.nz }; }
      }
      const tn = Math.min(tmx, tmz);
      if (tn > bt || tn > maxT || ++guard > 200) break;
      if (tmx < tmz) { ci += sx; tmx += tdx; } else { cj += sz; tmz += tdz; }
    }
    // sol
    if (dy < 0 && oy > 0) { const tg = -oy / dy; if (tg < bt && tg > 0 && tg <= maxT) best = { t: tg, box: null, nx: 0, ny: 1, nz: 0, ground: true }; }
    return best;
  }

  // Y de la surface praticable sous un point (xz) en dessous de yMax (pour la navigation / placement)
  floorAt(x, z, yMax) {
    let best = 0;
    const a = this.grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (a) for (const b of a) if (b.alive && b.move && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 <= yMax + 1e-3 && b.y1 > best) best = b.y1;
    return best;
  }

  // ------------------------------------------------------------ primitives de construction
  wall(ax, c, s0, s1, y0, h, t, o = {}) {
    const kind = o.kind || 'wall', mat = o.mat || 'plaster';
    const ops = (o.open || []).slice().sort((p, q) => p.at - q.at);
    const panel = (a, b, ya, yb) => {
      if (ax === 'x') return this.add(a, ya, c - t / 2, b, yb, c + t / 2, { kind, mat });
      return this.add(c - t / 2, ya, a, c + t / 2, yb, b, { kind, mat });
    };
    const seg = (a, b, ya, yb) => {
      if (b - a < 0.02 || yb - ya < 0.02) return;
      const n = Math.max(1, Math.ceil((b - a) / 1.5)); const w = (b - a) / n;
      for (let i = 0; i < n; i++) panel(a + i * w, a + (i + 1) * w, ya, yb);
    };
    let cur = s0;
    for (const op of ops) {
      const a = op.at - op.w / 2, b = op.at + op.w / 2;
      seg(cur, a, y0, y0 + h);
      const win = op.type === 'window';
      const top = win ? 2.65 : 2.3;
      if (win) seg(a, b, y0, y0 + 0.8);
      seg(a, b, y0 + top, y0 + h);
      const dt2 = 0.07, bt = t + 0.1;
      const mk = (ya, yb, th, ok) => ax === 'x' ? this.add(a, ya, c - th / 2, b, yb, c + th / 2, ok) : this.add(c - th / 2, ya, a, c + th / 2, yb, b, ok);
      const opening = {
        id: this.openings.length, type: op.type, ax, c, a, b, y0, t, w: op.w, name: op.name || '', level: Math.round(y0 / FH),
        door: win ? null : (op.type === 'gap' ? null : mk(y0, y0 + 2.3, dt2, { kind: 'door', mat: 'wood', alive: false })),
        bar: mk(win ? y0 + 0.8 : y0, y0 + top, bt, { kind: 'barricade', mat: 'wood', alive: false }),
        broken: false, cx: ax === 'x' ? op.at : c, cz: ax === 'x' ? c : op.at, hinge: op.hinge || 0,
      };
      this.openings.push(opening);
      cur = b;
    }
    seg(cur, s1, y0, y0 + h);
  }

  // dalle avec trous ; hatches = [{x,z,s}] cases destructibles
  slab(x0, z0, x1, z1, yTop, holes = [], mat = 'concrete', thick = SL, hatches = []) {
    const xs = [x0, x1], zs = [z0, z1];
    const all = holes.concat(hatches.map(h => ({ x0: h.x - h.s / 2, x1: h.x + h.s / 2, z0: h.z - h.s / 2, z1: h.z + h.s / 2 })));
    for (const h of all) { xs.push(h.x0, h.x1); zs.push(h.z0, h.z1); }
    const ux = [...new Set(xs.map(v => +v.toFixed(3)))].sort((a, b) => a - b), uz = [...new Set(zs.map(v => +v.toFixed(3)))].sort((a, b) => a - b);
    for (let i = 0; i < ux.length - 1; i++) for (let j = 0; j < uz.length - 1; j++) {
      const cx = (ux[i] + ux[i + 1]) / 2, cz = (uz[j] + uz[j + 1]) / 2;
      if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
      if (all.some(h => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1)) continue;
      this.add(ux[i], yTop - thick, uz[j], ux[i + 1], yTop, uz[j + 1], { kind: 'floor', mat });
    }
    for (const h of hatches) this.add(h.x - h.s / 2, yTop - thick, h.z - h.s / 2, h.x + h.s / 2, yTop, h.z + h.s / 2, { kind: 'hatch', mat: 'wood' });
  }

  // escalier ; dir = '+x' '-x' '+z' '-z' ; (x,z) = bas de la première marche (bord gauche) ; renvoie le trou pour la dalle supérieure
  stairs(x, z, dir, w, y0, h = FH) {
    const n = Math.round(h / 0.2), rise = h / n, tread = 0.28;
    for (let i = 0; i < n; i++) {
      const a = i * tread, b = (i + 1) * tread;
      let bx0, bx1, bz0, bz1;
      if (dir === '+z') { bx0 = x; bx1 = x + w; bz0 = z + a; bz1 = z + b; }
      else if (dir === '-z') { bx0 = x; bx1 = x + w; bz0 = z - b; bz1 = z - a; }
      else if (dir === '+x') { bz0 = z; bz1 = z + w; bx0 = x + a; bx1 = x + b; }
      else { bz0 = z; bz1 = z + w; bx0 = x - b; bx1 = x - a; }
      this.add(bx0, y0, bz0, bx1, y0 + (i + 1) * rise, bz1, { kind: 'solid', mat: 'stair' });
    }
    const L = n * tread;
    if (dir === '+z') return { x0: x, x1: x + w, z0: z, z1: z + L };
    if (dir === '-z') return { x0: x, x1: x + w, z0: z - L, z1: z };
    if (dir === '+x') return { x0: x, x1: x + L, z0: z, z1: z + w };
    return { x0: x - L, x1: x, z0: z, z1: z + w };
  }

  prop(type, x, z, w, d, h, o = {}) {
    const y = o.y || 0, col = o.collide !== false;
    this.decor.push({ t: type, x, y, z, w, d, h, rot: o.rot || 0, c: o.c });
    if (col) this.add(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, { kind: 'prop', mat: 'metal', hidden: true, bullet: o.bullet !== false });
  }

  light(x, y, z, color = 0xffe2b0, intensity = 8, dist = 9) { this.lights.push({ x, y, z, color, intensity, dist }); }
  sign(text, x, y, z, w, h, face, o = {}) { this.signs.push({ text, x, y, z, w, h, face, ...o }); }

  // ------------------------------------------------------------ construction du quartier
  _build() {
    const Z = this.zone;
    const T = 0.35, ti = 0.2;
    const x0 = -9.7, x1 = 10.3;

    // --- limites de la zone (invisibles) + prep barrier
    const bh = 14;
    this.add(Z.x0 - 1, 0, Z.z0 - 1, Z.x0, bh, Z.z1 + 1, { kind: 'solid', hidden: true });
    this.add(Z.x1, 0, Z.z0 - 1, Z.x1 + 1, bh, Z.z1 + 1, { kind: 'solid', hidden: true });
    this.add(Z.x0 - 1, 0, Z.z0 - 1, Z.x1 + 1, bh, Z.z0, { kind: 'solid', hidden: true });
    this.add(Z.x0 - 1, 0, Z.z1, Z.x1 + 1, bh, Z.z1 + 1, { kind: 'solid', hidden: true });
    const pb = this.add(Z.x0, 0, 27.6, Z.x1, 4, 28.4, { kind: 'prep', hidden: true, alive: false, bullet: false });
    this.prepBoxes.push(pb);

    // --- masses du centre commercial (fond) : façade ouest + nord + est (cour de service)
    this.add(16, 0, -62, Z.x1, 9.5, 13, { kind: 'solid', mat: 'brick' });                 // masse est
    this.add(x0 - 0.4, 0, -62, 16, 9.5, -49, { kind: 'solid', mat: 'brick' });            // masse nord
    this.add(10.3, 0, 13, 16.1, 3.2, 13.4, { kind: 'wall', mat: 'metal' });             // portail sud de la cour
    this.decor.push({ t: 'mall', x0: x0 - 0.4, x1: Z.x1, z0: -62, z1: 13, h: 9.5, sx0: 16 });
    this.sign('CENTRE COMMERCIAL DU PERRIER', x0 - 0.45, 7.3, -55.5, 10, 1.0, 'w', { color: '#ffd24a' });

    // --- H BURGER (RDC + étage) -----------------------------------------------------------
    {
      const y1 = FH, hh = FH - SL; // hauteur utile d'un niveau = 2.9
      // dalle de l'étage + trous : escalier (kitchen→étage) + 2 trappes
      const st = this.stairs(1.2, -8.7, '+z', 1.2, 0);
      this.slab(x0, -23, x1, 0, y1, [st], 'wood', SL, [{ x: -5, z: -15, s: 1.4 }, { x: 5, z: -18, s: 1.4 }]);
      this.slab(x0, -23, x1, 0, 2 * FH, [], 'concrete');
      // RDC murs extérieurs
      this.wall('z', -9.5, -23, 0, 0, hh, T, { kind: 'reinf', mat: 'plaster', open: [
        { at: -20.5, w: 1.8, type: 'window', name: 'HB-vitrine N' }, { at: -16.5, w: 1.8, type: 'window', name: 'HB-vitrine' },
        { at: -11.5, w: 1.5, type: 'door', name: 'HB-entrée' },
        { at: -6.5, w: 1.8, type: 'window', name: 'HB-vitrine' }, { at: -2.5, w: 1.8, type: 'window', name: 'HB-vitrine S' }] });
      this.wall('x', -23, x0, x1, 0, hh, T, { kind: 'reinf', mat: 'brick' });
      this.wall('x', -0.2, x0, x1, 0, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -5.5, w: 1.2, type: 'door', name: 'HB-porte sud' }, { at: 7, w: 1.4, type: 'window', name: 'HB-fenêtre réserve' }] });
      this.wall('z', 10.1, -23, 0, 0, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -17, w: 1.4, type: 'window', name: 'HB-fenêtre cuisine' }, { at: -4, w: 1.2, type: 'door', name: 'HB-porte arrière' }] });
      // cloisons RDC
      this.wall('z', 0.5, -23, 0, 0, hh, ti, { kind: 'wall', mat: 'tile', open: [
        { at: -21, w: 1.2, type: 'door', name: 'HB-porte cuisine' }, { at: -13, w: 1.6, type: 'window', name: 'HB-passe-plat' }, { at: -3, w: 1.2, type: 'door', name: 'HB-porte réserve' }] });
      this.wall('x', -9, 0.5, 10.1, 0, hh, ti, { kind: 'reinf', mat: 'tile', open: [
        { at: 1.8, w: 1.2, type: 'door', name: 'HB-cuisine→escalier' }, { at: 7, w: 1.2, type: 'door', name: 'HB-cuisine→réserve' }] });
      // étage murs extérieurs
      this.wall('z', -9.5, -23, 0, y1, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -20.5, w: 1.6, type: 'window', name: 'HB-bureau fenêtre' }, { at: -14.5, w: 1.6, type: 'window', name: 'HB-bureau fenêtre' }, { at: -5.5, w: 1.6, type: 'window', name: 'HB-repos fenêtre' }] });
      this.wall('x', -23, x0, x1, y1, hh, T, { kind: 'reinf', mat: 'brick' });
      this.wall('x', -0.2, x0, x1, y1, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -5, w: 1.6, type: 'window', name: 'HB-repos S' }, { at: 4, w: 1.4, type: 'window', name: 'HB-vestiaire S' }] });
      this.wall('z', 10.1, -23, 0, y1, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -17, w: 1.4, type: 'window', name: 'HB-stock E' }, { at: -5, w: 1.4, type: 'window', name: 'HB-vestiaire E' }] });
      // étage cloisons : bureau (site B) renforcé
      this.wall('z', 0.5, -23, 0, y1, hh, ti, { kind: 'reinf', mat: 'plaster', open: [
        { at: -16, w: 1.2, type: 'door', name: 'HB-bureau porte' }, { at: -3.5, w: 1.2, type: 'door', name: 'HB-repos→couloir' }] });
      this.wall('x', -8, x0, 0.5, y1, hh, ti, { kind: 'wall', mat: 'plaster', open: [{ at: -4, w: 1.2, type: 'door', name: 'HB-bureau→repos' }] });
      this.wall('x', -12, 0.5, 10.1, y1, hh, ti, { kind: 'wall', mat: 'plaster', open: [{ at: 5, w: 1.2, type: 'door', name: 'HB-stock→vestiaire' }] });
      this._parapet(x0, -23, x1, 0, 2 * FH);

      // mobilier RDC : salle
      this.decor.push({ t: 'floor', x0: x0, x1: 0.5, z0: -23, z1: 0, y: 0.01, m: 'tile' });
      this.decor.push({ t: 'floor', x0: 0.5, x1: x1, z0: -23, z1: 0, y: 0.01, m: 'tile2' });
      this.prop('counter', -2.6, -14, 1.2, 10, 1.05, { c: 0xe8e0d0 });
      this.prop('counter', -1.5, -3.2, 2.6, 1.0, 1.0, { c: 0xe8e0d0 });
      const tbl = [[-7.4, -19.5], [-7.4, -14], [-7.4, -8.6], [-5.2, -4.6], [-6.2, -22], [-4.6, -17.5], [-4.6, -11]];
      for (const [tx, tz] of tbl) this.prop('table', tx, tz, 1.1, 0.8, 0.78, { c: 0xb98a58 });
      for (const [tx, tz] of tbl) { this.prop('chair', tx - 0.8, tz, 0.4, 0.4, 0.9, { collide: false, rot: 1.57 }); this.prop('chair', tx + 0.8, tz, 0.4, 0.4, 0.9, { collide: false, rot: -1.57 }); }
      this.prop('menu', -9.2, -9.1, 0.1, 2.2, 1.1, { collide: false, y: 1.6, c: 0 });
      this.prop('banquette', -9.0, -19, 0.6, 4.4, 0.5, { c: 0xc0392b });
      // cuisine
      this.prop('counter', 4.6, -15.5, 4.2, 1.4, 0.95, { c: 0xbfc5c9 });
      this.prop('cooker', 3.8, -22.2, 5.2, 1.0, 0.95, { c: 0x8e949a });
      this.prop('fridge', 9.2, -21.6, 1.3, 1.4, 2.0, { c: 0xd0d4d8 });
      this.prop('fryer', 7.6, -22.2, 1.4, 1.0, 1.0, { c: 0x6c7075 });
      this.prop('crate', 9.4, -11, 1.0, 1.0, 0.9, { c: 0x9a7048 });
      // réserve
      this.prop('shelf', 9.4, -3, 0.6, 3, 2.0, { c: 0x7c8590 });
      this.prop('crate', 5.4, -1.6, 1.0, 1.0, 1.0, { c: 0x9a7048 });
      this.prop('crate', 5.4, -2.7, 0.9, 0.9, 0.6, { c: 0x9a7048 });
      // étage
      this.decor.push({ t: 'floor', x0: x0, x1: x1, z0: -23, z1: 0, y: y1 + 0.01, m: 'carpet' });
      this.prop('desk', -5, -20.2, 2.2, 0.9, 0.78, { y: y1, c: 0x5a4636 });
      this.prop('desk', -2.2, -17.5, 0.9, 2.4, 0.78, { y: y1, c: 0x5a4636 });
      this.prop('safe', -8.6, -22, 0.9, 0.9, 1.2, { y: y1, c: 0x3b3f44 });
      this.prop('sofa', -7.8, -3.5, 2.0, 0.9, 0.8, { y: y1, c: 0x2e5a7a });
      this.prop('shelf', 9.4, -20.5, 0.6, 3.5, 2.0, { y: y1, c: 0x7c8590 });
      this.prop('crate', 3.0, -22, 1.2, 1.0, 1.0, { y: y1, c: 0x9a7048 });
      this.prop('crate', 6.5, -14, 1.0, 1.0, 0.9, { y: y1, c: 0x9a7048 });
      this.prop('locker', 7, -0.9, 3.0, 0.6, 1.9, { y: y1, c: 0x4f6d86 });
      this.prop('locker', 9.4, -8, 0.6, 2.4, 1.9, { y: y1, c: 0x4f6d86 });
      // lumières
      for (const [lx, lz] of [[-5, -18], [-5, -7], [-5, -2], [4, -17], [4, -4]]) this.light(lx, 2.7, lz, 0xfff0d0, 5, 8);
      for (const [lx, lz] of [[-5, -15], [-5, -4], [5, -17], [5, -5]]) this.light(lx, y1 + 2.7, lz, 0xffe9c0, 4, 7);
      this.sign('H BURGER', -9.95, 4.55, -11.5, 6.2, 1.3, 'w', { color: '#ff2a6d', neon: true, big: true });
      this.sign('OUVERT', -9.95, 1.95, -7.4, 1.0, 0.3, 'w', { color: '#37f2a0', neon: true, small: true });
      this.sites.push({ id: 'A', name: 'CUISINE', sub: 'Rez-de-chaussée', x: 5.5, y: 0, z: -19.5, x0: 1.2, x1: 9.9, z0: -22.6, z1: -9.4, y0: 0, y1: 2.9 });
      this.sites.push({ id: 'B', name: 'BUREAU', sub: 'Étage', x: -5, y: y1, z: -18, x0: -9.0, x1: 0.2, z0: -22.6, z1: -8.4, y0: y1, y1: y1 + 2.9 });
    }

    // --- PHARMACIE ----------------------------------------------------------------------
    {
      const y1 = FH, hh = FH - SL;
      const st = this.stairs(8.2, -24.4, '-z', 1.2, 0);
      this.slab(x0, -45, x1, -23, y1, [st], 'wood', SL, [{ x: -3, z: -30, s: 1.4 }]);
      this.slab(x0, -45, x1, -23, 2 * FH, [], 'concrete');
      this.wall('z', -9.5, -45, -23, 0, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -42, w: 1.8, type: 'window', name: 'PH-vitrine N' }, { at: -38, w: 1.8, type: 'window', name: 'PH-vitrine' },
        { at: -34, w: 1.5, type: 'door', name: 'PH-entrée' }, { at: -29.5, w: 1.8, type: 'window', name: 'PH-vitrine' }, { at: -25.5, w: 1.8, type: 'window', name: 'PH-vitrine S' }] });
      this.wall('x', -45, x0, x1, 0, hh, T, { kind: 'wall', mat: 'brick', open: [
        { at: -2, w: 1.2, type: 'door', name: 'PH-porte nord' }, { at: 6, w: 1.4, type: 'window', name: 'PH-fenêtre nord' }] });
      this.wall('z', 10.1, -45, -23, 0, hh, T, { kind: 'wall', mat: 'brick', open: [
        { at: -40, w: 1.4, type: 'window', name: 'PH-fenêtre est' }, { at: -27, w: 1.2, type: 'door', name: 'PH-porte arrière' }] });
      this.wall('z', 3, -45, -23, 0, hh, ti, { kind: 'wall', mat: 'tile', open: [
        { at: -33, w: 1.2, type: 'door', name: 'PH-réserve' }, { at: -26, w: 1.2, type: 'door', name: 'PH-escalier' }] });
      this.wall('z', -9.5, -45, -23, y1, hh, T, { kind: 'wall', mat: 'plaster', open: [
        { at: -42, w: 1.6, type: 'window', name: 'PH-étage' }, { at: -36, w: 1.6, type: 'window', name: 'PH-étage' }, { at: -28, w: 1.6, type: 'window', name: 'PH-étage' }] });
      this.wall('x', -45, x0, x1, y1, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: 0, w: 1.6, type: 'window', name: 'PH-étage nord' }] });
      this.wall('z', 10.1, -45, -23, y1, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: -40, w: 1.4, type: 'window', name: 'PH-étage est' }, { at: -32, w: 1.4, type: 'window', name: 'PH-étage est' }] });
      this.wall('z', 3, -45, -23, y1, hh, ti, { kind: 'wall', mat: 'plaster', open: [{ at: -32, w: 1.2, type: 'door', name: 'PH-étage porte' }, { at: -26, w: 1.2, type: 'door', name: 'PH-étage palier' }] });
      this._parapet(x0, -45, x1, -23, 2 * FH);
      this.decor.push({ t: 'floor', x0, x1, z0: -45, z1: -23, y: 0.01, m: 'tile' });
      this.decor.push({ t: 'floor', x0, x1, z0: -45, z1: -23, y: y1 + 0.01, m: 'carpet' });
      this.prop('counter', -5, -27.5, 4.0, 1.0, 1.0, { c: 0xe6efe6 });
      for (const sz of [-40, -36]) this.prop('shelf', -2.6, sz, 0.6, 3.0, 1.9, { c: 0xdfe8e4 });
      this.prop('shelf', -8.9, -41, 0.5, 3.0, 1.9, { c: 0xdfe8e4 });
      this.prop('crate', 8, -43, 1.2, 1.0, 1.0, { c: 0x9a7048 });
      this.prop('crate', 6.2, -43.4, 0.9, 0.9, 0.7, { c: 0x9a7048 });
      this.prop('desk', -4, -40, 2.0, 0.9, 0.78, { y: y1, c: 0x5a4636 });
      this.prop('shelf', 9.4, -38, 0.6, 3.0, 2.0, { y: y1, c: 0x7c8590 });
      this.prop('sofa', -7.5, -28, 1.0, 2.2, 0.8, { y: y1, c: 0x2e7a5a });
      for (const [lx, lz] of [[-5, -40], [-5, -30], [6, -38], [6, -28]]) this.light(lx, 2.7, lz, 0xe8fff0, 4, 8);
      for (const [lx, lz] of [[-5, -38], [6, -34]]) this.light(lx, y1 + 2.7, lz, 0xfff0d0, 3, 7);
      this.sign('PHARMACIE', -9.95, 4.3, -34, 4.2, 1.0, 'w', { color: '#2dff8a', neon: true });
      this.decor.push({ t: 'cross', x: -10.1, y: 3.4, z: -30, s: 1.1 });
    }

    // --- CAFÉ du Perrier ---------------------------------------------------------------
    {
      const y1 = FH, hh = FH - SL, zA = 3, zB = 13;
      const st = this.stairs(2, 11.3, '+x', 1.2, 0);
      this.slab(x0, zA, x1, zB, y1, [st], 'wood', SL, [{ x: -4, z: 8, s: 1.4 }]);
      this.slab(x0, zA, x1, zB, 2 * FH, [], 'concrete');
      this.wall('z', -9.5, zA, zB, 0, hh, T, { kind: 'wall', mat: 'brick', open: [
        { at: 5.2, w: 1.8, type: 'window', name: 'CF-vitrine' }, { at: 8, w: 1.5, type: 'door', name: 'CF-entrée' }, { at: 10.8, w: 1.8, type: 'window', name: 'CF-vitrine' }] });
      this.wall('x', zB, x0, x1, 0, hh, T, { kind: 'wall', mat: 'brick', open: [
        { at: -5, w: 1.8, type: 'window', name: 'CF-fenêtre S' }, { at: 0, w: 1.8, type: 'window', name: 'CF-fenêtre S' }, { at: 6, w: 1.2, type: 'door', name: 'CF-porte sud' }] });
      this.wall('x', zA, x0, x1, 0, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: -4, w: 1.4, type: 'window', name: 'CF-fenêtre ruelle' }] });
      this.wall('z', 10.1, zA, zB, 0, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: 7.5, w: 1.2, type: 'door', name: 'CF-porte cour' }] });
      this.wall('z', -9.5, zA, zB, y1, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: 6, w: 1.6, type: 'window', name: 'CF-étage' }, { at: 10, w: 1.6, type: 'window', name: 'CF-étage' }] });
      this.wall('x', zB, x0, x1, y1, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: -5, w: 1.6, type: 'window', name: 'CF-étage S' }, { at: 2, w: 1.6, type: 'window', name: 'CF-étage S' }] });
      this.wall('x', zA, x0, x1, y1, hh, T, { kind: 'wall', mat: 'brick' });
      this.wall('z', 10.1, zA, zB, y1, hh, T, { kind: 'wall', mat: 'brick', open: [{ at: 8, w: 1.4, type: 'window', name: 'CF-étage E' }] });
      this._parapet(x0, zA, x1, zB, 2 * FH);
      this.decor.push({ t: 'floor', x0, x1, z0: zA, z1: zB, y: 0.01, m: 'wood' });
      this.decor.push({ t: 'floor', x0, x1, z0: zA, z1: zB, y: y1 + 0.01, m: 'wood' });
      this.prop('counter', 3, 5.2, 5, 1.0, 1.05, { c: 0x6b4a2e });
      for (const [tx, tz] of [[-6, 6], [-6, 10], [-2, 6.5], [-2, 10.5], [-4, 8.5]]) this.prop('table', tx, tz, 0.9, 0.9, 0.76, { c: 0xb98a58 });
      this.prop('crate', 7.5, 11.5, 1.0, 1.0, 0.9, { y: y1, c: 0x9a7048 });
      this.prop('sofa', -6, 11, 2.4, 0.9, 0.8, { y: y1, c: 0x8a3a2e });
      this.light(-4, 2.7, 8, 0xffe0b0, 5, 8); this.light(4, 2.7, 8, 0xffe0b0, 4, 7); this.light(-3, y1 + 2.7, 8, 0xffe0b0, 3, 7);
      this.sign('CAFÉ DU PERRIER', -9.95, 4.1, 8, 4.8, 0.9, 'w', { color: '#ffb347', neon: true });
    }

    // --- extérieur : cour de service, plaza, voitures, mobilier -----------------------
    this._outdoor();
    this._rasterBackground();
    this._spawns();
  }

  _parapet(x0, z0, x1, z1, yTop) {
    const p = 0.9, t = 0.25;
    this.add(x0, yTop, z0, x1, yTop + p, z0 + t, { kind: 'solid', mat: 'concrete' });
    this.add(x0, yTop, z1 - t, x1, yTop + p, z1, { kind: 'solid', mat: 'concrete' });
    this.add(x0, yTop, z0, x0 + t, yTop + p, z1, { kind: 'solid', mat: 'concrete' });
    this.add(x1 - t, yTop, z0, x1, yTop + p, z1, { kind: 'solid', mat: 'concrete' });
    this.decor.push({ t: 'roof', x0, x1, z0, z1, y: yTop });
  }

  _outdoor() {
    const Z = this.zone;
    // cour de service
    this.prop('dumpster', 14.2, -40, 1.0, 2.0, 1.3, { c: 0x2f6f4f });
    this.prop('dumpster', 14.2, -20, 1.0, 2.0, 1.3, { c: 0x2f6f4f });
    this.prop('pallet', 13, -10, 1.2, 1.2, 0.9, { c: 0x9a7048 });
    this.prop('pallet', 13.5, -9, 1.0, 1.0, 0.6, { c: 0x9a7048 });
    this.prop('van', 13.4, 6, 1.9, 4.8, 1.9, { c: 0xe8e8ee });
    this.prop('crate', 12, -31, 1.1, 1.1, 1.2, { c: 0x9a7048 });
    this.prop('crate', 12.1, -47.5, 1.1, 1.1, 1.2, { c: 0x9a7048 });
    // ruelle H Burger / Café : bacs
    this.prop('bin', 5, 1.5, 0.8, 0.9, 1.1, { c: 0x2b3a55 });
    this.prop('bin', 7, 1.6, 0.8, 0.9, 1.1, { c: 0x2b3a55 });
    this.prop('cone', 12, -2.5, 0.5, 0.5, 0.7, { c: 0xff7a00 });
    // plaza : voitures le long de l'avenue (côté est) et au parking sud
    const cars = [[-22.2, -48, 0], [-22.2, -38, 0], [-22.2, -27, 0], [-22.2, -4, 0], [-22.2, 13, 0], [-22.2, 28, 0], [-22.2, 39, 0],
      [-4, 21, 1.57], [-1, 26.2, 1.57], [4, 20, 1.57], [10, 20, 1.57], [17, 23, 1.57], [-12, 44.6, 1.57], [-3, 44.6, 1.57], [8, 44.6, 1.57], [14, 34, 0], [19, 34, 0]];
    const cc = [0xb02a2a, 0x2a4fb0, 0xd6d6d6, 0x222222, 0x8a8f96, 0x2a8a52, 0xe0c030, 0x6a2ab0];
    cars.forEach(([x, z, r], i) => {
      const w = r ? 4.4 : 1.8, d = r ? 1.8 : 4.4;
      this.prop('car', x, z, w, d, 1.45, { c: cc[i % cc.length], rot: r });
    });
    // abribus, kiosque, jardinières, bancs, blocs
    this.prop('busshelter', -31.5, -14, 0.5, 3.6, 2.4, { c: 0x405060, bullet: false });
    this.prop('planter', -14, -31.2, 2.6, 1.0, 0.8, { c: 0x6a6a6a });
    this.prop('planter', -14, -18, 2.6, 1.0, 0.8, { c: 0x6a6a6a });
    this.prop('planter', -14, 5, 2.6, 1.0, 0.8, { c: 0x6a6a6a });
    this.prop('planter', -14, 17, 2.6, 1.0, 0.8, { c: 0x6a6a6a });
    this.prop('kiosk', -16, -45, 2.8, 2.8, 2.6, { c: 0xd8d0c0 });
    this.prop('block', -17, -3, 1.6, 0.6, 1.0, { c: 0x9a9a9a });
    this.prop('block', -17, -9, 1.6, 0.6, 1.0, { c: 0x9a9a9a });
    this.prop('block', -15, 24, 0.6, 2.0, 1.1, { c: 0x9a9a9a });
    this.prop('block', -26, 34, 2.4, 0.7, 1.1, { c: 0x9a9a9a });
    this.prop('block', -33, 33, 2.4, 0.7, 1.1, { c: 0x9a9a9a });
    this.prop('lowwall', -38, 14, 6, 0.5, 1.0, { c: 0x8f8a80 });
    this.prop('lowwall', -38, -30, 8, 0.5, 1.0, { c: 0x8f8a80 });
    // mobilier OSM (bancs, poubelles, vélos)
    for (const p of this.map.props) {
      const [x, z] = p.p;
      if (x < Z.x0 + 1 || x > Z.x1 - 1 || z < Z.z0 + 1 || z > Z.z1 - 1) continue;
      if (this._insideBuilding(x, z)) continue;
      if (p.k === 'bench') this.prop('bench', x, z, 1.6, 0.5, 0.5, { c: 0x6b4a2e });
      else if (p.k === 'bin') this.prop('bin', x, z, 0.5, 0.5, 0.9, { c: 0x2b3a55 });
      else if (p.k === 'bike') this.prop('bike', x, z, 1.6, 0.4, 0.9, { c: 0x888888, collide: false });
      else if (p.k === 'recycling') this.prop('recycling', x, z, 1.0, 1.0, 1.4, { c: 0x2e7d32 });
      else if (p.k === 'vending') this.prop('vending', x, z, 0.9, 0.8, 1.9, { c: 0xd23c3c });
    }
    // arbres OSM
    for (const [x, z] of this.map.trees) {
      if (x < Z.x0 + 1.5 || x > Z.x1 - 1.5 || z < Z.z0 + 1.5 || z > Z.z1 - 1.5) continue;
      if (this._insideBuilding(x, z, 1.5)) continue;
      const s = 0.85 + (Math.abs(Math.sin(x * 12.9 + z * 78.2)) % 1) * 0.5;
      this.decor.push({ t: 'tree', x, z, s });
      this.add(x - 0.25, 0, z - 0.25, x + 0.25, 4, z + 0.25, { kind: 'solid', mat: 'wood', hidden: true });
    }
    // arbres de plaza supplémentaires (alignement le long de la façade)
    for (const z of [-56, -40, -26, -4, 12, 24, 36]) { this.decor.push({ t: 'tree', x: -18.5, z, s: 1.0 }); this.add(-18.75, 0, z - 0.25, -18.25, 4, z + 0.25, { kind: 'solid', hidden: true }); }
    // clôtures/haies de limite (visuel, collision déjà au bord)
    this.decor.push({ t: 'hedge', x0: Z.x0, x1: Z.x0 + 1.6, z0: Z.z0, z1: Z.z1 });
    this.decor.push({ t: 'fence', x0: Z.x0, x1: Z.x1, z0: Z.z1 - 0.3, z1: Z.z1 });
    this.decor.push({ t: 'fence', x0: Z.x0, x1: Z.x1, z0: Z.z0, z1: Z.z0 + 0.3 });
    this.decor.push({ t: 'fence', x0: Z.x1 - 0.3, x1: Z.x1, z0: 13.4, z1: Z.z1 });
    // lampadaires
    for (const z of [-50, -28, -6, 16, 36]) { this.decor.push({ t: 'lamp', x: -20.5, z }); this.light(-20.2, 5.6, z, 0xffc98a, 14, 16); }
    this.light(-12, 4.2, -11.5, 0xff2a6d, 9, 14); // lueur néon du H Burger sur la plaza
  }

  _insideBuilding(x, z, m = 0) {
    if (x > -9.7 - m && x < 26 && z > -62 && z < 13 + m) return true;
    for (const b of this.map.buildings) { if (b.id === 86255782) continue; if (ptInPoly(x, z, b.poly)) return true; }
    return false;
  }

  // Bâtiments OSM situés dans la zone : collision par rastérisation (cases de 1 m fusionnées)
  _rasterBackground() {
    const Z = this.zone;
    for (const b of this.map.buildings) {
      if (b.id === 86255782) continue;
      const xs = b.poly.map(p => p[0]), zs = b.poly.map(p => p[1]);
      const bx0 = Math.min(...xs), bx1 = Math.max(...xs), bz0 = Math.min(...zs), bz1 = Math.max(...zs);
      if (bx1 < Z.x0 || bx0 > Z.x1 || bz1 < Z.z0 || bz0 > Z.z1) continue;
      this.rasterIds.add(b.id);
      const h = b.levels * FH + 0.8, cell = 1;
      const rows = [];
      for (let z = Math.floor(Math.max(bz0, Z.z0)); z < Math.min(bz1, Z.z1); z += cell) {
        const runs = []; let start = null;
        for (let x = Math.floor(Math.max(bx0, Z.x0)); x <= Math.min(bx1, Z.x1) + 1; x += cell) {
          const inside = x < Z.x1 && ptInPoly(x + 0.5, z + 0.5, b.poly);
          if (inside && start === null) start = x;
          if (!inside && start !== null) { runs.push([start, x]); start = null; }
        }
        rows.push({ z, runs });
      }
      const open = new Map();
      const flush = (key) => { const r = open.get(key); if (r) { this.add(r.x0, 0, r.z0, r.x1, h, r.z1, { kind: 'solid', mat: b.kind === 'apartments' ? 'plaster2' : 'brick' }); open.delete(key); } };
      for (const row of rows) {
        const keys = new Set();
        for (const [a, c] of row.runs) {
          const key = a + '_' + c; keys.add(key);
          const r = open.get(key); if (r && Math.abs(r.z1 - row.z) < 1e-6) r.z1 = row.z + cell; else { flush(key); open.set(key, { x0: a, x1: c, z0: row.z, z1: row.z + cell }); }
        }
        for (const k of [...open.keys()]) if (!keys.has(k)) flush(k);
      }
      for (const k of [...open.keys()]) flush(k);
    }
  }

  _spawns() {
    // attaquants : place sud ; défenseurs : dans le H Burger
    const a = [[-18, 40], [-14, 40], [-10, 40], [-16, 43], [-12, 43], [-8, 43], [-20, 36], [-6, 40]];
    for (const [x, z] of a) this.spawns.atk.push({ x, y: 0, z, yaw: Math.PI }); // regarde vers le nord (-Z)
    const d = [[5, -19.5, 0], [-5, -15, 0], [5, -5, 0], [-5, -18, FH], [5, -17, FH], [-6, -4, FH], [5, -6, FH], [-4, -9, 0]];
    for (const [x, z, y] of d) this.spawns.def.push({ x, y, z, yaw: Math.PI / 2 });
    // attaquants regardent -Z : yaw=0 regarde -Z dans notre convention
    this.spawns.atk.forEach(s => s.yaw = 0);
  }

  // ------------------------------------------------------------ état sérialisé
  openingState() {
    return this.openings.map(o => (o.door && o.door.alive ? 1 : 0) | (o.bar.alive ? 2 : 0) | (o.broken ? 4 : 0));
  }
  deadBoxes() { const r = []; for (const b of this.boxes) if (!b.alive && !b.dyn && !(b.kind === 'door' || b.kind === 'barricade' || b.kind === 'prep')) r.push(b.id); return r; }
  reinfBoxes() { const r = []; for (const b of this.boxes) if (b.kind === 'reinf' && b.st === 'made') r.push(b.id); return r; }
}

// ------------------------------------------------------------ utilitaires géométriques
export function ptInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (((zi > z) !== (zj > z)) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function rayBox(ox, oy, oz, dx, dy, dz, b) {
  let tmin = -Infinity, tmax = Infinity, nx = 0, ny = 0, nz = 0;
  // x
  if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) return null; }
  else { let t1 = (b.x0 - ox) / dx, t2 = (b.x1 - ox) / dx, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tmin) { tmin = t1; nx = s; ny = 0; nz = 0; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) return null; }
  else { let t1 = (b.y0 - oy) / dy, t2 = (b.y1 - oy) / dy, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tmin) { tmin = t1; nx = 0; ny = s; nz = 0; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) return null; }
  else { let t1 = (b.z0 - oz) / dz, t2 = (b.z1 - oz) / dz, s = -1; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; } if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = s; } if (t2 < tmax) tmax = t2; if (tmin > tmax) return null; }
  if (tmax < 0) return null;
  if (tmin < 0) return { t: 0, nx: 0, ny: 0, nz: 0 }; // origine dans la boîte
  return { t: tmin, nx, ny, nz };
}
export { rayBox };

// ------------------------------------------------------------ déplacement partagé (prédiction client + serveur)
// p = {x,y,z,vx,vz,vy,og,cr} ; inp = {mx,mz,yaw,j,c,a} ; sm = multiplicateur de vitesse (opérateur, ralentissement)
export function stepPlayer(world, p, inp, dt, sm = 1) {
  const R = PLAYER.r;
  // accroupi
  const wantC = !!inp.c;
  if (wantC && !p.cr) p.cr = 1;
  else if (!wantC && p.cr) { if (!world.collide(p.x, p.y, p.z, PLAYER.h)) p.cr = 0; }
  const H = p.cr ? PLAYER.hc : PLAYER.h;
  // direction souhaitée
  let mx = inp.mx || 0, mz = inp.mz || 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
  const wx = -sy * mz + cy * mx, wz = -cy * mz - sy * mx;
  let sp = PLAYER.speed * sm;
  if (p.cr) sp = PLAYER.crouchSpeed * sm * 1.1;
  else if (inp.a) sp *= PLAYER.adsSpeed;
  const ax = PLAYER.accel * dt * (p.og ? 1 : 0.35);
  const tx = wx * sp, tz = wz * sp;
  p.vx += clamp(tx - p.vx, -ax, ax); p.vz += clamp(tz - p.vz, -ax, ax);
  // saut
  const wasOg = p.og; let jumped = false;
  if (inp.j && p.og && !p.cr) { p.vy = PLAYER.jump; p.og = false; jumped = true; }
  p.vy -= PLAYER.g * dt;
  if (p.vy < -30) p.vy = -30;
  // horizontal (axe par axe avec montée de marche)
  for (let ax2 = 0; ax2 < 2; ax2++) {
    const d = (ax2 === 0 ? p.vx : p.vz) * dt;
    if (d === 0) continue;
    const nx = ax2 === 0 ? p.x + d : p.x, nz = ax2 === 1 ? p.z + d : p.z;
    if (!world.collide(nx, p.y, nz, H, R)) { p.x = nx; p.z = nz; continue; }
    // marche ?
    if (p.og || p.vy <= 0.5) {
      let ok = false;
      for (const lift of [0.22, PLAYER.step]) {
        if (!world.collide(nx, p.y + lift, nz, H, R)) {
          // descend au sol le plus proche
          let lo = p.y, hi = p.y + lift;
          if (world.collide(nx, lo, nz, H, R)) { for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (world.collide(nx, m, nz, H, R)) lo = m; else hi = m; } p.y = hi; } else p.y = lo;
          p.x = nx; p.z = nz; ok = true; break;
        }
      }
      if (ok) continue;
    }
    if (ax2 === 0) p.vx = 0; else p.vz = 0;
  }
  // vertical
  const ny = p.y + p.vy * dt;
  if (!world.collide(p.x, ny, p.z, H, R)) { p.y = ny; p.og = false; }
  else {
    let lo = p.y, hi = ny;
    for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (world.collide(p.x, m, p.z, H, R)) hi = m; else lo = m; }
    p.y = lo;
    if (p.vy < 0) p.og = true;
    p.vy = 0;
  }
  if (wasOg && !p.og && !jumped && world.collide(p.x, p.y - 0.3, p.z, H, R)) {
    let lo = p.y - 0.3, hi = p.y;
    for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (world.collide(p.x, m, p.z, H, R)) lo = m; else hi = m; }
    p.y = hi; p.vy = 0; p.og = true;
  }
  if (!p.og && p.vy <= 0 && world.collide(p.x, p.y - 0.02, p.z, H, R)) p.og = true;
  return p;
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
