'use strict';
// Front Arena - simulation autoritative (aucune E/S : pilotée par server.js ou par les tests)
const FA = require('./public/shared.js');
const E = FA.ECO;
const TPS = FA.TPS;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = v => Math.round(v * 10) / 10;

class Heap {                       // tas-min sur la priorité p
  constructor() { this.a = []; }
  get length() { return this.a.length; }
  push(it) {
    const a = this.a; let i = a.length; a.push(it);
    while (i > 0) { const pi = (i - 1) >> 1; if (a[pi].p <= it.p) break; a[i] = a[pi]; i = pi; }
    a[i] = it;
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) {
        let c = i * 2 + 1; if (c >= n) break;
        if (c + 1 < n && a[c + 1].p < a[c].p) c++;
        if (a[c].p >= last.p) break;
        a[i] = a[c]; i = c;
      }
      a[i] = last;
    }
    return top;
  }
}

class Game {
  constructor(o) {
    this.opts = o;
    this.seed = o.seed | 0;
    this.sizeKey = o.size in FA.SIZES ? o.size : 'medium';
    this.styleKey = o.style in FA.STYLES ? o.style : 'continents';
    const sz = FA.SIZES[this.sizeKey];
    this.w = sz.w; this.h = sz.h;
    this.map = FA.genMap(this.seed, this.w, this.h, this.styleKey);
    this.ter = this.map.ter;
    const n = this.w * this.h;
    this.owner = new Uint16Array(n);
    this.defN = new Uint8Array(n);        // nb de postes de défense couvrant la case
    this.defO = new Uint16Array(n);       // propriétaire du poste couvrant
    this.stamp = new Int32Array(n); this.stampId = 0;
    this.rand = FA.rng((this.seed ^ 0x9e3779b9) >>> 0);
    this.diff = Math.max(0, Math.min(3, o.diff | 0));
    this.limitTicks = (o.limitMin | 0) > 0 ? o.limitMin * 60 * TPS : 0;

    this.tick = 0;
    this.phase = 'spawn';
    this.nid = 1;
    this.P = [null];                 // joueurs par id
    this.plist = [];
    this.structs = new Map();
    this.structAt = new Map();
    this.attacks = new Map();
    this.units = new Map();
    this.missiles = new Map();
    this.zones = [];
    this.pending = [];               // interceptions SAM programmées
    this.rails = [];                 // [[a,b,len]]
    this.railsDirty = false; this.defDirty = false;
    this.changes = [];               // [idx, owner, ...]
    this.ev = [];                    // événements publics du tick
    this.priv = new Map();           // pid -> événements privés
    this.pathCache = new Map();
    this.astar = null;
    this.over = null;
    this.elimOrder = [];
    this.allyAllSince = 0;
    this.stats = { attacks: 0, boats: 0, nukes: 0, built: 0, sunk: 0, trains: 0, trades: 0, intercepts: 0 };
    this.landMax = this.map.landCount;
  }

  // ------------------------------------------------------------ utilitaires
  pl(id) { return this.P[id]; }
  idx(x, y) { return y * this.w + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  emit(e) { this.ev.push(e); }
  tell(pid, txt, kind) {
    const P = this.P[pid]; if (!P || P.bot) return;
    let l = this.priv.get(pid); if (!l) this.priv.set(pid, l = []);
    l.push({ e: 'msg', txt, kind: kind || 'info' });
  }
  log(txt, kind) { this.emit({ e: 'log', txt, kind: kind || 'info' }); }
  allied(a, b) { const A = this.P[a]; return !!(A && A.allies.has(b)); }
  hostile(a, b) { return a !== b && !this.allied(a, b); }
  rnd() { return this.rand(); }

  addPlayer(name, color, bot) {
    const id = this.P.length;
    const P = {
      id, name, color, bot: bot || null, alive: true, spawned: false, human: !bot, tribe: false,
      tiles: 0, sx: 0, sy: 0, troops: 0, workers: 0, gold: 0, ratio: E.START_RATIO,
      maxPop: 0, inc: 0, incEma: 0, gained: 0,
      border: new Set(), allies: new Set(), reqIn: new Map(), embargo: new Set(),
      cnt: {}, op: {}, traitor: 0, blitz: 0,
      label: { x: 0, y: 0, r: 4 }, bbox: [0, 0, this.w, this.h],
      alertAt: new Map(), lastHitBy: 0, lastHitAt: -9999, irr: 0, connected: true,
      kills: 0, peakTiles: 0, spawnAt: -1, deadAt: 0, nukesIn: 0,
    };
    for (const k of FA.STRUCT_ORDER) P.cnt[k] = 0;
    P.cnt.warship = 0;
    this.P.push(P); this.plist.push(P);
    return P;
  }

  // ------------------------------------------------------------ propriété des cases
  setOwner(i, no) {
    const old = this.owner[i];
    if (old === no) return;
    const w = this.w, x = i % w, y = (i / w) | 0;
    if (old) {
      const O = this.P[old]; O.tiles--; O.sx -= x; O.sy -= y; O.border.delete(i);
      if (O.tiles === 0) this.elimCheck = true;
    }
    this.owner[i] = no;
    if (no) { const N = this.P[no]; N.tiles++; N.sx += x; N.sy += y; if (N.tiles > N.peakTiles) N.peakTiles = N.tiles; }
    this.changes.push(i, no);
    const s = this.structAt.get(i);
    if (s) { if (no === 0) this.destroyStruct(s, 'tile'); else this.captureStruct(s, no); }
    this.fixBorder(i);
    if (x > 0) this.fixBorder(i - 1);
    if (x < w - 1) this.fixBorder(i + 1);
    if (y > 0) this.fixBorder(i - w);
    if (y < this.h - 1) this.fixBorder(i + w);
  }
  fixBorder(j) {
    const o = this.owner[j]; if (!o) return;
    const w = this.w, ter = this.ter, own = this.owner, x = j % w, y = (j / w) | 0;
    let b = false;
    if (x > 0 && ter[j - 1] && own[j - 1] !== o) b = true;
    else if (x < w - 1 && ter[j + 1] && own[j + 1] !== o) b = true;
    else if (y > 0 && ter[j - w] && own[j - w] !== o) b = true;
    else if (y < this.h - 1 && ter[j + w] && own[j + w] !== o) b = true;
    const set = this.P[o].border;
    if (b) set.add(j); else set.delete(j);
  }
  ownedNeighbors(i, o) {
    const w = this.w, x = i % w, y = (i / w) | 0, own = this.owner;
    return (x > 0 && own[i - 1] === o ? 1 : 0) + (x < w - 1 && own[i + 1] === o ? 1 : 0) +
           (y > 0 && own[i - w] === o ? 1 : 0) + (y < this.h - 1 && own[i + w] === o ? 1 : 0);
  }
  circleTiles(cx, cy, r, fn) {
    const w = this.w, h = this.h;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
      if (d2 <= r2) fn(y * w + x, Math.sqrt(d2), x, y);
    }
  }

  // ------------------------------------------------------------ apparition
  spawnOk(x, y, P) {
    if (!this.inb(x, y)) return 'Hors carte';
    const i = this.idx(x, y);
    if (!this.ter[i]) return 'Il faut choisir une case de terre';
    if (this.map.landSizes[this.map.landComp[i]] < 120) return 'Île trop petite';
    let bad = false;
    const minD = 11;
    for (const Q of this.plist) {
      if (Q === P || !Q.spawned || Q.tribe) continue;
      if (Math.hypot(Q.spawnX - x, Q.spawnY - y) < minD) { bad = true; break; }
    }
    if (bad) return 'Trop près d\'un autre joueur';
    return null;
  }
  clearPlayer(P) {
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === P.id) this.setOwner(i, 0);
  }
  spawnPlayer(P, x, y) {
    const err = this.spawnOk(x, y, P);
    if (err) return { err };
    if (P.spawned) this.clearPlayer(P);
    P.spawned = true; P.spawnX = x; P.spawnY = y; P.spawnAt = this.tick;
    let got = 0;
    this.circleTiles(x, y, E.SPAWN_R + 0.5, i => {
      if (this.ter[i] && (!this.owner[i] || this.P[this.owner[i]].tribe)) { this.setOwner(i, P.id); got++; }
    });
    const pop = E.START_POP;
    P.troops = Math.round(pop * P.ratio); P.workers = pop - P.troops;
    P.gold = E.START_GOLD;
    return { ok: true };
  }
  autoSpawn(P) {
    let minD = 24;
    for (let tries = 0; tries < 800; tries++) {
      if (tries % 100 === 99) minD = Math.max(6, minD - 4);
      const x = (this.rnd() * this.w) | 0, y = (this.rnd() * this.h) | 0;
      const i = this.idx(x, y);
      if (!this.ter[i] || this.ter[i] === 3) continue;
      if (this.map.landSizes[this.map.landComp[i]] < 250) continue;
      let ok = true;
      for (const Q of this.plist) if (Q !== P && Q.spawned && !Q.tribe && Math.hypot(Q.spawnX - x, Q.spawnY - y) < minD) { ok = false; break; }
      if (!ok) continue;
      if (!this.spawnOk(x, y, P)) return this.spawnPlayer(P, x, y);
    }
    for (let i = 0; i < this.owner.length; i++) {
      if (this.ter[i] && !this.owner[i] && !this.spawnOk(i % this.w, (i / this.w) | 0, P)) return this.spawnPlayer(P, i % this.w, (i / this.w) | 0);
    }
    return { err: 'Aucune place' };
  }
  // ------------------------------------------------------------ tribus (petits « bots » passifs à conquérir)
  addTribes(n) {
    const w = this.w, cell = Math.max(5, Math.sqrt(this.map.landCount / Math.max(1, n)) * 0.55);
    const grid = new Map();
    const key = (x, y) => ((x / cell) | 0) + ',' + ((y / cell) | 0);
    const put = (x, y) => { const k = key(x, y); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push([x, y]); };
    for (const Q of this.plist) if (Q.spawned) put(Q.spawnX, Q.spawnY);
    const near = (x, y) => {
      const cx = (x / cell) | 0, cy = (y / cell) | 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = grid.get((cx + dx) + ',' + (cy + dy)); if (l) for (const q of l) if (Math.hypot(q[0] - x, q[1] - y) < cell) return true; }
      return false;
    };
    const hsl = (h, s, l) => { s /= 100; l /= 100; const k = m => (m + h / 30) % 12, a = s * Math.min(l, 1 - l), f = m => l - a * Math.max(-1, Math.min(k(m) - 3, Math.min(9 - k(m), 1))); const x = v => Math.round(v * 255).toString(16).padStart(2, '0'); return '#' + x(f(0)) + x(f(8)) + x(f(4)); };
    let made = 0;
    for (let tries = 0; tries < n * 40 && made < n; tries++) {
      const x = (this.rnd() * this.w) | 0, y = (this.rnd() * this.h) | 0, i = y * w + x;
      if (!this.ter[i] || this.owner[i] || this.map.landSizes[this.map.landComp[i]] < 25 || near(x, y)) continue;
      let free = 0; this.circleTiles(x, y, 2.8, j => { if (this.ter[j] && !this.owner[j]) free++; });
      if (free < 12) continue;
      const id = this.P.length;
      const P = this.addPlayer('Tribu', hsl((id * 47 + (this.rnd() * 30)) % 360, 38 + (id % 4) * 8, 58 + (id % 3) * 6), { tribe: true });
      P.tribe = true; P.human = false; P.spawned = true; P.spawnX = x; P.spawnY = y; P.ratio = 0.8;
      this.circleTiles(x, y, 2.8, j => { if (this.ter[j] && !this.owner[j]) this.setOwner(j, P.id); });
      P.troops = 90 + ((this.rnd() * 60) | 0); P.workers = 30; P.gold = 120 + ((this.rnd() * 150) | 0);
      put(x, y); made++;
    }
    return made;
  }
  tribeThink(P) {
    if (P.tiles >= 140 || P.troops < 60) return;
    for (const a of this.attacks.values()) if (a.a === P.id) return;
    const arr = Array.from(P.border); if (!arr.length) return;
    const w = this.w, n = this.owner.length;
    for (let k = 0; k < 6; k++) {
      const i = arr[(this.rnd() * arr.length) | 0];
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < n && this.ter[j] && !this.owner[j]) { this.cmdAttack(P, j % w, (j / w) | 0, 45); return; }
    }
  }

  startPlay() {
    for (const P of this.plist) if (!P.spawned) this.autoSpawn(P);
    this.phase = 'play'; this.tick = 0;
    this.emit({ e: 'phase', p: 'play' });
    this.log('La partie commence !', 'info');
    this.labelPass();
  }

  // ------------------------------------------------------------ commandes
  cmdRatio(P, v) {
    if (!P.alive) return { err: 'Éliminé' };
    P.ratio = clamp(+v || 0, 0, 1);
    return { ok: true };
  }

  attackCost(a, i, T) {
    // retourne [perte attaquant, perte défenseur, ralentissement]
    const t = this.ter[i], tm = FA.TERR_COST[t];
    if (!T) return [tm * (E.NEUTRAL_BASE + E.NEUTRAL_PER_TILE * this.P[a.a].tiles), 0, FA.TERR_SLOW[t]];
    const d = Math.min(E.DENS_CAP, T.troops / Math.max(1, T.tiles));
    let defMult = 1, slow = FA.TERR_SLOW[t];
    const dn = this.defN[i];
    if (dn && this.defO[i] && (this.defO[i] === T.id || this.allied(this.defO[i], T.id))) {
      const n = Math.min(3, dn);
      defMult += 1.2 * n; slow *= 1 + 0.5 * n;
    }
    let att = tm * defMult * (E.PVP_BASE + E.PVP_DENS * d);
    const A = this.P[a.a];
    if (T.traitor > this.tick) att *= 0.75;
    if (A.blitz > this.tick) att *= 0.75;
    return [att, E.PVP_DEF * d, slow];
  }

  pushCand(a, i) {
    // ajoute la case i (de la cible) dans la file de l'attaque
    if (a.queued.has(i)) return;
    const w = this.w, A = a.a;
    const x = i % w, y = (i / w) | 0;
    const nOwn = this.ownedNeighbors(i, A);
    let p = a.depth * 1 + this.rnd() * 2.6 - nOwn * 0.8 + (this.ter[i] - 1) * 1.2;
    if (a.fx >= 0) p += Math.hypot(x - a.fx, y - a.fy) * a.fk;
    a.queued.add(i);
    a.heap.push({ p, t: i });
  }
  newAttack(P, tid, troops, seeds, fx, fy) {
    const a = {
      id: this.nid++, a: P.id, t: tid, troops, heap: new Heap(), queued: new Set(),
      acc: 0, depth: 0, fx: fx == null ? -1 : fx, fy: fy == null ? -1 : fy, fk: tid ? 0.10 : 0.06,
      taken: 0, start: this.tick, sea: !!seeds,
    };
    const w = this.w, h = this.h, own = this.owner, ter = this.ter;
    const scan = i => {
      const x = i % w, y = (i / w) | 0;
      if (x > 0 && ter[i - 1] && own[i - 1] === tid) this.pushCand(a, i - 1);
      if (x < w - 1 && ter[i + 1] && own[i + 1] === tid) this.pushCand(a, i + 1);
      if (y > 0 && ter[i - w] && own[i - w] === tid) this.pushCand(a, i - w);
      if (y < h - 1 && ter[i + w] && own[i + w] === tid) this.pushCand(a, i + w);
    };
    if (seeds) for (const i of seeds) scan(i);
    else for (const i of P.border) scan(i);
    this.attacks.set(a.id, a);
    return a;
  }

  cmdAttack(P, x, y, pct) {
    if (!P.alive || !P.spawned || this.phase !== 'play') return { err: 'Impossible maintenant' };
    x = x | 0; y = y | 0;
    if (!this.inb(x, y)) return { err: 'Hors carte' };
    const i = this.idx(x, y);
    pct = clamp(+pct || 0, 1, 100);
    let amount = Math.floor(P.troops * pct / 100);
    if (amount < 15) return { err: 'Pas assez de troupes' };
    let o = this.owner[i];
    if (!this.ter[i]) {
      // clic sur l'eau : débarquement vers la côte la plus proche
      return this.cmdBoat(P, x, y, pct);
    }
    if (o === P.id) return { err: 'C\'est déjà votre territoire' };
    if (o && this.allied(P.id, o)) return { err: 'Allié : rompez l\'alliance d\'abord' };
    const T = o ? this.P[o] : null;
    if (T && !T.alive) return { err: 'Joueur éliminé' };
    // fusion avec une attaque existante ?
    for (const a of this.attacks.values()) {
      if (a.a === P.id && a.t === o && !a.sea) {
        P.troops -= amount; a.troops += amount; a.fx = x; a.fy = y;
        return { ok: true, merged: true };
      }
    }
    // frontière commune ?
    const probe = this.newAttack(P, o, 0, null, x, y);
    if (!probe.heap.length) {
      this.attacks.delete(probe.id);
      return this.cmdBoat(P, x, y, pct);
    }
    // choc d'attaques opposées
    if (T) {
      for (const b of this.attacks.values()) {
        if (b.a === o && b.t === P.id && b.troops > 0) {
          const m = Math.min(amount, b.troops);
          b.troops -= m; amount -= m; P.troops -= m;
          if (b.troops <= 1) this.endAttack(b, 'clash');
          if (amount < 15) { this.attacks.delete(probe.id); return { ok: true, clash: true }; }
        }
      }
    }
    P.troops -= amount; probe.troops = amount;
    this.stats.attacks++;
    if (T) this.noteHit(T, P, amount);
    return { ok: true, id: probe.id };
  }
  noteHit(T, P, amount) {
    T.lastHitBy = P.id; T.lastHitAt = this.tick;
    const last = T.alertAt.get(P.id) || -9999;
    if (this.tick - last > 150) {
      T.alertAt.set(P.id, this.tick);
      this.tell(T.id, `${P.name} vous attaque avec ${fmt(amount)} soldats !`, 'alert');
    }
  }

  endAttack(a, why) {
    if (!this.attacks.has(a.id)) return;
    this.attacks.delete(a.id);
    const A = this.P[a.a];
    if (A && A.alive && a.troops > 0) A.troops += a.troops;
    a.troops = 0;
  }
  cmdCancel(P, id) {
    const a = this.attacks.get(id | 0);
    if (!a || a.a !== P.id) return { err: 'Attaque introuvable' };
    this.endAttack(a, 'cancel');
    return { ok: true };
  }

  takeTile(a, i, A, T) {
    const [att, def, slow] = this.attackCost(a, i, T);
    a.troops -= att;
    if (T) {
      T.troops = Math.max(0, T.troops - def);
      // butin : or du vaincu au prorata des cases prises, et recrues qui rejoignent l'attaque
      const loot = T.gold / Math.max(1, T.tiles) + (T.tribe ? 4 : 0);
      T.gold = Math.max(0, T.gold - loot); A.gold += loot; A.gained += loot;
      a.troops += def * 0.35 + (T.tribe ? 2 : 0);
    }
    this.setOwner(i, A.id);
    a.taken++;
    return slow;
  }

  stepAttack(a) {
    const A = this.P[a.a];
    if (!A || !A.alive) return this.endAttack(a, 'dead');
    let T = null;
    if (a.t) {
      T = this.P[a.t];
      if (!T || !T.alive) { a.t = 0; T = null; }   // la cible est tombée : on continue sur terrain neutre
      else if (this.allied(A.id, T.id)) return this.endAttack(a, 'ally');
    }
    if (a.troops < 2) return this.endAttack(a, 'spent');
    const q = a.heap.length;
    if (!q) return this.endAttack(a, 'done');
    let speed = T ? (0.45 + 0.10 * Math.sqrt(q)) : (0.8 + 0.16 * Math.sqrt(q));
    if (A.blitz > this.tick) speed *= 2.2;
    // une petite attaque avance moins vite
    speed *= clamp(a.troops / 400, 0.25, 1);
    a.acc += speed;
    const own = this.owner;
    let guard = 0;
    while (a.acc >= 1 && a.heap.length && guard++ < 400) {
      const it = a.heap.pop();
      const i = it.t;
      a.queued.delete(i);
      if (own[i] !== (T ? T.id : 0) || !this.ter[i]) continue;
      if (this.ownedNeighbors(i, A.id) === 0) continue;
      const slow = this.takeTile(a, i, A, T);
      a.acc -= slow;
      a.depth = it.p > a.depth ? Math.min(a.depth + 0.02, it.p) : a.depth;
      // voisins
      const w = this.w, x = i % w, y = (i / w) | 0, tid = T ? T.id : 0;
      if (x > 0 && this.ter[i - 1] && own[i - 1] === tid) this.pushCand(a, i - 1);
      if (x < w - 1 && this.ter[i + 1] && own[i + 1] === tid) this.pushCand(a, i + 1);
      if (y > 0 && this.ter[i - w] && own[i - w] === tid) this.pushCand(a, i - w);
      if (y < this.h - 1 && this.ter[i + w] && own[i + w] === tid) this.pushCand(a, i + w);
      if (a.troops < 2) break;
    }
    if (a.acc > 6) a.acc = 6;
    if (a.troops < 2 || !a.heap.length) this.endAttack(a, 'done');
  }

  // ------------------------------------------------------------ eau : chemins
  waterPath(sx, sy, tx, ty) {
    const w = this.w, h = this.h, ter = this.ter, n = w * h;
    if (!this.astar) this.astar = { g: new Float32Array(n), par: new Int32Array(n), mark: new Int32Array(n), cur: 0 };
    const S = this.astar; S.cur++;
    const si = sy * w + sx, ti = ty * w + tx;
    if (ter[si] || ter[ti]) return null;
    const heap = new Heap();
    S.g[si] = 0; S.par[si] = -1; S.mark[si] = S.cur;
    const hh = (x, y) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    heap.push({ p: hh(sx, sy), t: si });
    let found = false, iter = 0;
    const closed = new Uint8Array(0);
    const done = new Set();
    while (heap.length && iter++ < 80000) {
      const it = heap.pop(); const i = it.t;
      if (done.has(i)) continue; done.add(i);
      if (i === ti) { found = true; break; }
      const x = i % w, y = (i / w) | 0, gi = S.g[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (ter[j]) continue;
        if (dx && dy && (ter[y * w + nx] || ter[ny * w + x])) continue;
        const ng = gi + (dx && dy ? 1.414 : 1);
        if (S.mark[j] !== S.cur || ng < S.g[j]) {
          S.mark[j] = S.cur; S.g[j] = ng; S.par[j] = i;
          heap.push({ p: ng + hh(nx, ny), t: j });
        }
      }
    }
    if (!found) return null;
    const pts = [];
    for (let i = ti; i !== -1; i = S.par[i]) pts.push([i % w, (i / w) | 0]);
    pts.reverse();
    // lissage par ligne de vue
    const clear = (a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2);
      for (let s = 1; s < steps; s++) {
        const x = Math.round(a[0] + dx * s / steps), y = Math.round(a[1] + dy * s / steps);
        if (ter[y * w + x]) return false;
        const x2 = Math.floor(a[0] + dx * s / steps + 0.5), y2 = Math.floor(a[1] + dy * s / steps);
        if (ter[y2 * w + x2]) return false;
      }
      return true;
    };
    const out = [pts[0]];
    let anchor = 0;
    while (anchor < pts.length - 1) {
      let far = anchor + 1;
      for (let k = pts.length - 1; k > anchor + 1; k--) { if (clear(pts[anchor], pts[k])) { far = k; break; } }
      out.push(pts[far]); anchor = far;
    }
    return out;
  }
  waterNeighbor(i, comp) {
    const w = this.w, x = i % w, y = (i / w) | 0, ter = this.ter, wc = this.map.waterComp;
    const c = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
    for (const [nx, ny] of c) {
      if (!this.inb(nx, ny)) continue;
      const j = ny * w + nx;
      if (!ter[j] && this.map.waterSizes[wc[j]] >= 60 && (comp == null || wc[j] === comp)) return j;
    }
    return -1;
  }

  // ------------------------------------------------------------ bateaux de transport
  cmdBoat(P, x, y, pct) {
    if (!P.alive || this.phase !== 'play') return { err: 'Impossible' };
    x = x | 0; y = y | 0;
    if (!this.inb(x, y)) return { err: 'Hors carte' };
    let boats = 0, maxBoats = 3 + Math.min(5, P.op.port || 0);
    for (const u of this.units.values()) if (u.o === P.id && u.k === 'boat') boats++;
    if (boats >= maxBoats) return { err: 'Trop de bateaux en mer' };
    const w = this.w, ter = this.ter, coast = this.map.coast;
    let target = this.idx(x, y);
    // trouve une case côtière de destination
    let landing = -1, bd = 1e9;
    const R = ter[target] ? 10 : 14;
    this.circleTiles(x, y, R, (i, d) => {
      if (!ter[i] || !coast[i]) return;
      if (this.owner[i] === P.id) return;
      const o = this.owner[i];
      if (o && this.allied(P.id, o)) return;
      if (this.waterNeighbor(i) < 0) return;
      if (ter[target] && this.map.landComp[i] !== this.map.landComp[target]) return;
      if (d < bd) { bd = d; landing = i; }
    });
    if (landing < 0) return { err: 'Aucune côte accessible' };
    const lx = landing % w, ly = (landing / w) | 0;
    const wcT = this.map.waterComp[this.waterNeighbor(landing)];
    const wLand = this.waterNeighbor(landing, wcT);
    // case côtière de départ la plus proche
    let src = -1, sd = 1e9;
    for (let i = 0; i < this.owner.length; i++) {
      if (this.owner[i] !== P.id || !coast[i]) continue;
      const ix = i % w, iy = (i / w) | 0;
      const d = Math.abs(ix - lx) + Math.abs(iy - ly);
      if (d >= sd) continue;
      if (this.waterNeighbor(i, wcT) < 0) continue;
      sd = d; src = i;
    }
    if (src < 0) return { err: 'Pas de côte reliée à cette mer' };
    const wSrc = this.waterNeighbor(src, wcT);
    const path = this.waterPath(wSrc % w, (wSrc / w) | 0, wLand % w, (wLand / w) | 0);
    if (!path) return { err: 'Aucun chemin maritime' };
    const amount = Math.floor(P.troops * clamp(+pct || 0, 1, 100) / 100);
    if (amount < 30) return { err: 'Pas assez de troupes pour un débarquement' };
    P.troops -= amount;
    const u = {
      id: this.nid++, k: 'boat', o: P.id, x: path[0][0] + 0.5, y: path[0][1] + 0.5, path, pi: 1,
      hp: 60, troops: amount, land: landing, speed: 0.42, tgt: this.owner[landing],
    };
    this.units.set(u.id, u);
    this.stats.boats++;
    const T = this.owner[landing] ? this.P[this.owner[landing]] : null;
    if (T) this.noteHit(T, P, amount);
    return { ok: true, id: u.id };
  }
  landBoat(u) {
    const P = this.P[u.o];
    this.units.delete(u.id);
    if (!P || !P.alive) return;
    const i = u.land, o = this.owner[i];
    if (o === P.id) { P.troops += u.troops; return; }
    if (o && this.allied(P.id, o)) { P.troops += u.troops; return; }
    const T = o ? this.P[o] : null;
    const a = this.newAttack(P, o, u.troops, [], u.x, u.y);
    a.sea = true;
    // tête de pont : la case + ses voisines de même propriétaire
    const beach = [];
    const w = this.w;
    this.circleTiles(i % w, (i / w) | 0, 1.5, j => {
      if (this.ter[j] && this.owner[j] === o) beach.push(j);
    });
    for (const j of beach) {
      if (a.troops < 1) break;
      this.takeTile(a, j, P, T);
    }
    for (const j of beach) {
      if (this.owner[j] !== P.id) continue;
      const x = j % w, y = (j / w) | 0;
      const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
      for (const [nx, ny] of nb) { if (this.inb(nx, ny)) { const k = ny * w + nx; if (this.ter[k] && this.owner[k] === o) this.pushCand(a, k); } }
    }
    a.fx = -1;
    if (T) this.noteHit(T, P, u.troops);
    this.emit({ e: 'land', x: i % w, y: (i / w) | 0, o: P.id });
    if (!a.heap.length && a.troops > 0) this.endAttack(a, 'done');
  }

  // ------------------------------------------------------------ structures
  countOwned(P, type) { return P.cnt[type] || 0; }
  structCostFor(P, type) { return FA.structCost(type, P.cnt[type] || 0); }

  cmdBuild(P, type, x, y) {
    if (!P.alive || this.phase !== 'play') return { err: 'Impossible maintenant' };
    const spec = FA.STRUCTS[type];
    if (!spec) return { err: 'Type inconnu' };
    x = x | 0; y = y | 0;
    if (!this.inb(x, y)) return { err: 'Hors carte' };
    const i = this.idx(x, y);
    if (this.owner[i] !== P.id) return { err: 'Ce n\'est pas votre territoire' };
    if (!this.ter[i]) return { err: 'Il faut de la terre' };
    if (type === 'port' && (!this.map.coast[i] || this.waterNeighbor(i) < 0)) return { err: 'Un port doit être sur une côte (grande mer)' };
    if (type === 'factory' && P.cnt.factory >= 6) return { err: 'Maximum 6 usines' };
    for (const s of this.structs.values()) {
      if (Math.abs(s.x - x) < FA.MIN_SPACING && Math.abs(s.y - y) < FA.MIN_SPACING) return { err: 'Trop près d\'une autre structure' };
    }
    const cost = this.structCostFor(P, type);
    if (P.gold < cost) return { err: 'Pas assez d\'or (' + fmt(cost) + ')' };
    P.gold -= cost;
    const s = this.addStruct(type, P.id, x, y, this.tick + spec.build);
    this.stats.built++;
    return { ok: true, id: s.id };
  }
  addStruct(type, o, x, y, readyAt) {
    const s = { id: this.nid++, type, o, x, y, readyAt, dis: 0, cd: 0, trainAt: readyAt + 40, tradeAt: readyAt + 80, i: this.idx(x, y) };
    this.structs.set(s.id, s); this.structAt.set(s.i, s);
    this.P[o].cnt[type]++;
    this.emit({ e: 'sa', id: s.id, type, o, x, y, ready: readyAt });
    if (type === 'defense') this.defDirty = true;
    if (type === 'station') this.railsDirty = true;
    return s;
  }
  destroyStruct(s, how) {
    if (!this.structs.has(s.id)) return;
    this.structs.delete(s.id); this.structAt.delete(s.i);
    const P = this.P[s.o]; if (P) P.cnt[s.type]--;
    this.emit({ e: 'sd', id: s.id, how: how || 'x', x: s.x, y: s.y, type: s.type });
    if (s.type === 'defense') this.defDirty = true;
    if (s.type === 'station') this.railsDirty = true;
  }
  captureStruct(s, no) {
    const O = this.P[s.o]; if (O) O.cnt[s.type]--;
    s.o = no; this.P[no].cnt[s.type]++;
    if (s.type !== 'defense' && s.type !== 'sam' && s.type !== 'silo') { /* conservée telle quelle */ }
    s.dis = Math.max(s.dis, this.tick + 150);          // 15 s hors service après capture
    this.emit({ e: 'so', id: s.id, o: no, dis: s.dis });
    if (s.type === 'defense') this.defDirty = true;
    if (s.type === 'station') this.railsDirty = true;
  }
  opStructs(type, owner) {
    const out = [];
    for (const s of this.structs.values()) if (s.type === type && (owner == null || s.o === owner) && s.readyAt <= this.tick && s.dis <= this.tick) out.push(s);
    return out;
  }
  rebuildDefense() {
    this.defN.fill(0); this.defO.fill(0);
    for (const s of this.structs.values()) {
      if (s.type !== 'defense' || s.readyAt > this.tick || s.dis > this.tick) continue;
      this.circleTiles(s.x, s.y, FA.DEF_RANGE, i => { if (this.defN[i] < 255) this.defN[i]++; this.defO[i] = s.o; });
    }
    this.defDirty = false;
  }
  rebuildRails() {
    this.railsDirty = false;
    const st = [];
    for (const s of this.structs.values()) if (s.type === 'station' && s.readyAt <= this.tick && s.dis <= this.tick) st.push(s);
    const edges = new Map();
    for (const s of st) s.adj = [];
    for (const s of st) {
      const c = [];
      for (const t of st) {
        if (t === s) continue;
        if (!(t.o === s.o || this.allied(s.o, t.o))) continue;
        if (this.map.landComp[s.i] !== this.map.landComp[t.i]) continue;
        const d = Math.hypot(t.x - s.x, t.y - s.y);
        if (d <= FA.RAIL_RANGE) c.push([d, t]);
      }
      c.sort((a, b) => a[0] - b[0]);
      for (const [d, t] of c.slice(0, 2)) {
        const key = s.id < t.id ? s.id + '_' + t.id : t.id + '_' + s.id;
        if (!edges.has(key)) edges.set(key, [s, t, d]);
      }
    }
    this.rails = [];
    for (const [s, t, d] of edges.values()) {
      s.adj.push({ to: t, len: d }); t.adj.push({ to: s, len: d });
      this.rails.push([s.id, t.id, Math.round(d)]);
    }
    this.emit({ e: 'rails', list: this.rails });
    for (const u of [...this.units.values()]) if (u.k === 'train') this.units.delete(u.id);
  }

  // ------------------------------------------------------------ armes
  nearestSilo(P, x, y) {
    let best = null, bd = 1e9;
    for (const s of this.structs.values()) {
      if (s.type !== 'silo' || s.o !== P.id || s.readyAt > this.tick || s.dis > this.tick || s.cd > this.tick) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  weaponCostFor(P, type) { return FA.weaponCost(type, P.op.factory || 0); }
  cmdLaunch(P, type, x, y) {
    if (!P.alive || this.phase !== 'play') return { err: 'Impossible maintenant' };
    const W = FA.WEAPONS[type];
    if (!W) return { err: 'Arme inconnue' };
    x = +x; y = +y;
    if (!W.noTarget) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !this.inb(x | 0, y | 0)) return { err: 'Cible hors carte' };
    }
    const cost = this.weaponCostFor(P, type);
    if (P.gold < cost) return { err: 'Pas assez d\'or (' + fmt(cost) + ')' };
    if (type === 'blitz') {
      P.gold -= cost; P.blitz = this.tick + W.dur;
      this.emit({ e: 'buff', o: P.id, k: 'blitz', until: P.blitz });
      this.log(`${P.name} lance une offensive éclair !`, 'war');
      return { ok: true };
    }
    const ti = this.idx(x | 0, y | 0);
    if (type === 'dome') {
      if (this.owner[ti] !== P.id) return { err: 'Le dôme se pose sur votre territoire' };
      P.gold -= cost;
      this.addZone('dome', x, y, W.r, this.tick + W.dur, P.id);
      this.log(`${P.name} déploie un dôme d'énergie`, 'info');
      return { ok: true };
    }
    const tOwner = this.owner[ti];
    if (tOwner && this.allied(P.id, tOwner)) return { err: 'Cible alliée' };
    let src;
    if (W.silo) {
      src = this.nearestSilo(P, x, y);
      if (!src) return { err: P.cnt.silo ? 'Aucun silo prêt (en construction / rechargement / EMP)' : 'Il faut un silo à missiles' };
      src.cd = this.tick + FA.SILO_RELOAD;
      this.emit({ e: 'sc', id: src.id, cd: src.cd });
    } else {
      // artillerie : à moins de range d'une de nos structures opérationnelles
      let best = null, bd = 1e9;
      for (const s of this.structs.values()) {
        if (s.o !== P.id || s.readyAt > this.tick || s.dis > this.tick) continue;
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < bd) { bd = d; best = s; }
      }
      if (!best || bd > W.range) return { err: 'Cible hors de portée (' + W.range + ' cases d\'une de vos structures)' };
      src = best;
    }
    P.gold -= cost;
    P.nukesOut = (P.nukesOut || 0) + 1;
    const dist = Math.hypot(src.x - x, src.y - y);
    if (type === 'artillery') {
      for (let k = 0; k < W.shells; k++) {
        const a = this.rnd() * Math.PI * 2, rr = Math.sqrt(this.rnd()) * W.r;
        const dur = Math.max(25, Math.ceil(dist / W.speed)) + k * 3;
        this.addMissile('shell', P.id, src.x, src.y, x + Math.cos(a) * rr, y + Math.sin(a) * rr, dur);
      }
    } else {
      const dur = Math.max(45, Math.ceil(dist / W.speed));
      this.addMissile(type, P.id, src.x, src.y, x, y, dur);
      this.stats.nukes++;
    }
    const tn = tOwner ? this.P[tOwner].name : 'terrain neutre';
    this.log(`${P.name} lance ${W.name.toLowerCase()} sur ${tn} !`, 'nuke');
    if (tOwner) this.P[tOwner].nukesIn++;
    // alerte aux joueurs proches de la cible
    const warn = new Set();
    this.circleTiles(x, y, (W.r || 5) + 10, i => { const o = this.owner[i]; if (o) warn.add(o); });
    for (const o of warn) this.tell(o, `⚠ ${W.name} en approche sur votre territoire !`, 'alert');
    return { ok: true };
  }
  addMissile(k, o, x0, y0, x1, y1, dur, t0) {
    const m = { id: this.nid++, k, o, x0, y0, x1, y1, t0: t0 == null ? this.tick : t0, dur, tgted: false, tried: new Set(), sep: false };
    this.missiles.set(m.id, m);
    this.emit({ e: 'ml', id: m.id, k, o, x0: r1(x0), y0: r1(y0), x1: r1(x1), y1: r1(y1), t0: m.t0, dur });
    return m;
  }
  missilePos(m, tick) {
    const p = clamp((tick - m.t0) / m.dur, 0, 1);
    return [m.x0 + (m.x1 - m.x0) * p, m.y0 + (m.y1 - m.y0) * p];
  }
  addZone(kind, x, y, r, until, o) {
    const z = { id: this.nid++, kind, x, y, r, until, o: o || 0 };
    this.zones.push(z);
    this.emit({ e: 'zone', id: z.id, kind, x: r1(x), y: r1(y), r, until, o: z.o });
    return z;
  }
  domeAt(x, y, attacker) {
    for (const z of this.zones) {
      if (z.kind !== 'dome' || z.until <= this.tick) continue;
      if (z.o === attacker || this.allied(z.o, attacker)) continue;
      if (Math.hypot(z.x - x, z.y - y) <= z.r) return z;
    }
    return null;
  }

  stepMissiles() {
    const t = this.tick;
    // interceptions programmées
    if (this.pending.length) {
      const rest = [];
      for (const q of this.pending) {
        if (q.at > t) { rest.push(q); continue; }
        const m = this.missiles.get(q.m);
        q.sam.busy = false;
        if (!m) continue;
        m.tgted = false;
        if (q.ok) {
          this.missiles.delete(m.id);
          this.stats.intercepts++;
          this.emit({ e: 'int', id: m.id, x: r1(q.ix), y: r1(q.iy) });
          if (this.P[m.o]) this.tell(m.o, 'Votre missile a été intercepté.', 'info');
          const tgt = this.owner[this.idx(clamp(m.x1 | 0, 0, this.w - 1), clamp(m.y1 | 0, 0, this.h - 1))];
          if (tgt) this.tell(tgt, 'Un missile a été intercepté par vos défenses !', 'good');
        }
      }
      this.pending = rest;
    }
    if (!this.missiles.size) return;
    let sams = null;
    for (const m of [...this.missiles.values()]) {
      const remain = m.t0 + m.dur - t;
      // séparation MIRV
      if (m.k === 'mirv' && !m.sep && t >= m.t0 + m.dur * 0.6) {
        m.sep = true;
        const [sx, sy] = this.missilePos(m, t);
        this.missiles.delete(m.id);
        const W = FA.WEAPONS.mirv;
        const warheads = [];
        for (let k = 0; k < W.warheads; k++) {
          const a = k / W.warheads * Math.PI * 2 + this.rnd() * 0.5, rr = (k === 0 ? 0 : 0.35 + 0.65 * this.rnd()) * W.spread;
          const tx = clamp(m.x1 + Math.cos(a) * rr, 1, this.w - 2), ty = clamp(m.y1 + Math.sin(a) * rr, 1, this.h - 2);
          const wh = this.addMissile('warhead', m.o, sx, sy, tx, ty, 26 + (this.rnd() * 6 | 0));
          warheads.push(wh.id);
        }
        this.emit({ e: 'sep', id: m.id, x: r1(sx), y: r1(sy) });
        continue;
      }
      if (t >= m.t0 + m.dur) { this.missiles.delete(m.id); this.impact(m); continue; }
      // SAM
      if (m.tgted || remain < 9 || m.k === 'shell') continue;
      if (!sams) sams = this.opStructs('sam');
      if (!sams.length) continue;
      const [mx, my] = this.missilePos(m, t);
      let best = null, bd = 1e9;
      for (const s of sams) {
        if (s.cd > t || m.tried.has(s.id) || !this.hostile(s.o, m.o)) continue;
        const d = Math.hypot(s.x - mx, s.y - my);
        if (d <= FA.SAM_RANGE && d < bd) { bd = d; best = s; }
      }
      if (!best) continue;
      const W = FA.WEAPONS[m.k === 'warhead' ? 'mirv' : m.k];
      const chance = m.k === 'warhead' ? W.warSam : W.sam;
      const at = t + 10;
      const [ix, iy] = this.missilePos(m, at);
      const ok = this.rnd() < chance;
      best.cd = t + FA.SAM_RELOAD; best.busy = true;
      m.tgted = true; m.tried.add(best.id);
      this.pending.push({ m: m.id, sam: best, at, ok, ix, iy });
      this.emit({ e: 'sam', s: best.id, m: m.id, ix: r1(ix), iy: r1(iy), t, at, ok, sx: best.x, sy: best.y });
      this.emit({ e: 'sc', id: best.id, cd: best.cd });
    }
  }

  impact(m) {
    const x = m.x1, y = m.y1;
    const dome = this.domeAt(x, y, m.o);
    if (dome) { this.emit({ e: 'blk', x: r1(x), y: r1(y), id: m.id }); return; }
    this.explode(m.k, x, y, m.o);
  }

  explode(k, x, y, owner) {
    const key = k === 'warhead' ? 'mirv' : k === 'shell' ? 'artillery' : k;
    const W = FA.WEAPONS[key];
    const r = k === 'shell' ? 2.6 : W.r;
    this.emit({ e: 'x', k, x: r1(x), y: r1(y), r, o: owner });
    const w = this.w;
    const inner = r * 0.55;
    const hits = new Map();
    const crater = [];
    const kills = k === 'atom' || k === 'hydrogen' || k === 'warhead' || k === 'napalm' || k === 'neutron' || k === 'shell';
    if (kills) {
      this.circleTiles(x, y, r, (i, d) => {
        if (!this.ter[i]) return;
        const o = this.owner[i]; if (!o) return;
        const wgt = d <= inner ? 1 : 1 - 0.7 * (d - inner) / Math.max(0.1, r - inner);
        hits.set(o, (hits.get(o) || 0) + wgt);
        if (d <= inner && k !== 'neutron' && k !== 'shell' && this.rnd() < (k === 'napalm' ? 0.35 : 0.75)) crater.push(i);
      });
    }
    // pertes de population
    const K = { atom: 1.15, hydrogen: 1.15, warhead: 1.0, napalm: 0.6, neutron: 1.5, shell: 0.55 }[k] || 0;
    const maxLoss = k === 'neutron' ? 0.85 : 0.92;
    for (const [o, wsum] of hits) {
      const P = this.P[o];
      const lf = clamp(wsum / Math.max(1, P.tiles) * K, 0, maxLoss);
      if (lf < 0.003) continue;
      const lost = Math.round((P.troops + P.workers) * lf);
      P.troops = Math.round(P.troops * (1 - lf)); P.workers = Math.round(P.workers * (1 - lf));
      if (lost > 300 && owner !== o) this.tell(o, `${fmt(lost)} habitants perdus (${Math.round(lf * 100)} %)`, 'alert');
      if (owner && this.P[owner] && owner !== o) this.P[owner].kills += lost;
    }
    // structures
    const R2 = r * 0.92;
    for (const s of [...this.structs.values()]) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (k === 'emp') { if (d <= r) { s.dis = this.tick + 450; this.emit({ e: 'sx', id: s.id, dis: s.dis }); this.defDirty = this.railsDirty = true; } continue; }
      if (k === 'neutron') continue;
      if (k === 'shell') { if (d <= 2.0 && this.rnd() < 0.6) this.destroyStruct(s, 'x'); continue; }
      if (d > R2) continue;
      if (k === 'napalm') {
        const hard = s.type === 'silo' || s.type === 'sam' || s.type === 'defense';
        if (hard && this.rnd() < 0.5) continue;
      }
      this.destroyStruct(s, 'x');
    }
    // cratères : territoire perdu
    for (const i of crater) this.setOwner(i, 0);
    // unités en mer / trains dans la zone
    for (const u of [...this.units.values()]) {
      if (kills && Math.hypot(u.x - x, u.y - y) <= r) { this.units.delete(u.id); this.emit({ e: 'sink', x: r1(u.x), y: r1(u.y), k: u.k }); }
    }
    if (W.fall) this.addZone(k === 'napalm' ? 'fire' : 'fall', x, y, r * 1.1, this.tick + W.fall, owner);
    this.elimCheck = true;
  }

  // ------------------------------------------------------------ diplomatie
  cmdAlly(P, to, act) {
    const Q = this.P[to | 0];
    if (!Q || Q === P || !Q.alive || !P.alive) return { err: 'Joueur invalide' };
    if (act === 'break') {
      if (!P.allies.has(Q.id)) return { err: 'Pas allié' };
      P.allies.delete(Q.id); Q.allies.delete(P.id);
      P.traitor = this.tick + 600;
      this.emit({ e: 'unally', a: P.id, b: Q.id });
      this.log(`${P.name} a rompu son alliance avec ${Q.name} : traître !`, 'war');
      this.railsDirty = true;
      return { ok: true };
    }
    if (act === 'reject') { P.reqIn.delete(Q.id); return { ok: true }; }
    if (P.allies.has(Q.id)) return { err: 'Déjà alliés' };
    // accepter une demande reçue ?
    if (P.reqIn.has(Q.id)) {
      P.reqIn.delete(Q.id); Q.reqIn.delete(P.id);
      P.allies.add(Q.id); Q.allies.add(P.id);
      // arrête les attaques entre alliés
      for (const a of [...this.attacks.values()]) if ((a.a === P.id && a.t === Q.id) || (a.a === Q.id && a.t === P.id)) this.endAttack(a, 'ally');
      this.emit({ e: 'ally', a: P.id, b: Q.id });
      this.log(`${P.name} et ${Q.name} sont maintenant alliés`, 'good');
      this.railsDirty = true;
      return { ok: true };
    }
    if (Q.reqIn.has(P.id)) return { err: 'Demande déjà envoyée' };
    Q.reqIn.set(P.id, this.tick + 300);
    this.tell(Q.id, `${P.name} vous propose une alliance`, 'ally');
    this.emit({ e: 'req', a: P.id, b: Q.id });
    return { ok: true, sent: true };
  }
  cmdDonate(P, to, kind, pct) {
    const Q = this.P[to | 0];
    if (!Q || !Q.alive || !P.alive || !P.allies.has(Q.id)) return { err: 'Il faut être allié' };
    pct = clamp(+pct || 0, 1, 100);
    if (kind === 'gold') {
      const a = Math.floor(P.gold * pct / 100); if (a < 10) return { err: 'Montant trop faible' };
      P.gold -= a; Q.gold += a;
      this.tell(Q.id, `${P.name} vous donne ${fmt(a)} or`, 'good');
      this.tell(P.id, `Vous donnez ${fmt(a)} or à ${Q.name}`, 'info');
    } else {
      const a = Math.floor(P.troops * pct / 100); if (a < 10) return { err: 'Montant trop faible' };
      P.troops -= a; Q.troops += a;
      this.tell(Q.id, `${P.name} vous envoie ${fmt(a)} soldats`, 'good');
      this.tell(P.id, `Vous envoyez ${fmt(a)} soldats à ${Q.name}`, 'info');
    }
    return { ok: true };
  }
  cmdEmbargo(P, to, on) {
    const Q = this.P[to | 0]; if (!Q || Q === P) return { err: 'Joueur invalide' };
    if (on) P.embargo.add(Q.id); else P.embargo.delete(Q.id);
    return { ok: true };
  }

  // ------------------------------------------------------------ navires de guerre, commerce, trains
  cmdWarship(P, x, y) {
    if (!P.alive || this.phase !== 'play') return { err: 'Impossible' };
    const ports = this.opStructs('port', P.id);
    if (!ports.length) return { err: 'Il faut un port opérationnel' };
    const cost = FA.structCost('warship', P.cnt.warship);
    if (P.gold < cost) return { err: 'Pas assez d\'or (' + fmt(cost) + ')' };
    let port = ports[0];
    if (x != null) { let bd = 1e9; for (const s of ports) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; port = s; } } }
    const wn = this.waterNeighbor(port.i);
    if (wn < 0) return { err: 'Port bloqué' };
    P.gold -= cost; P.cnt.warship++;
    const u = { id: this.nid++, k: 'war', o: P.id, x: (wn % this.w) + 0.5, y: ((wn / this.w) | 0) + 0.5, hp: 100, path: null, pi: 0, speed: 0.35, cd: 0, orderAt: 0, manual: false };
    this.units.set(u.id, u);
    return { ok: true, id: u.id };
  }
  cmdMove(P, id, x, y) {
    const u = this.units.get(id | 0);
    if (!u || u.o !== P.id || u.k !== 'war') return { err: 'Navire introuvable' };
    x = x | 0; y = y | 0;
    if (!this.inb(x, y) || this.ter[this.idx(x, y)]) return { err: 'Cliquez sur la mer' };
    const path = this.waterPath(u.x | 0, u.y | 0, x, y);
    if (!path) return { err: 'Aucun chemin' };
    u.path = path; u.pi = 1; u.manual = true;
    return { ok: true };
  }
  moveUnit(u) {
    if (!u.path || u.pi >= u.path.length) return true;
    const [tx, ty] = u.path[u.pi]; const px = tx + 0.5, py = ty + 0.5;
    const dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
    if (d <= u.speed) { u.x = px; u.y = py; u.pi++; return u.pi >= u.path.length; }
    u.x += dx / d * u.speed; u.y += dy / d * u.speed;
    return false;
  }
  stepUnits() {
    const t = this.tick;
    for (const u of [...this.units.values()]) {
      if (!this.units.has(u.id)) continue;
      if (u.k === 'boat') {
        if (this.moveUnit(u)) this.landBoat(u);
      } else if (u.k === 'trade') {
        if (this.moveUnit(u)) this.tradeArrive(u);
      } else if (u.k === 'train') {
        this.stepTrain(u);
      } else if (u.k === 'war') {
        const P = this.P[u.o];
        if (!P || !P.alive) { this.units.delete(u.id); continue; }
        if (u.cd > 0) u.cd--;
        const arrived = this.moveUnit(u);
        if (arrived) { u.path = null; u.manual = false; }
        if ((t + u.id) % 4 === 0) {
          // cible à portée
          let tgt = null, bd = 1e9;
          for (const v of this.units.values()) {
            if (v === u || (v.k !== 'boat' && v.k !== 'trade' && v.k !== 'war')) continue;
            if (!this.hostile(u.o, v.o)) continue;
            const d = Math.hypot(v.x - u.x, v.y - u.y);
            if (d < bd) { bd = d; tgt = v; }
          }
          if (tgt && bd <= 9 && u.cd <= 0) {
            u.cd = 12;
            const dmg = tgt.k === 'war' ? 16 : 34;
            tgt.hp -= dmg;
            this.emit({ e: 'shot', x: r1(u.x), y: r1(u.y), tx: r1(tgt.x), ty: r1(tgt.y) });
            if (tgt.hp <= 0) {
              this.units.delete(tgt.id);
              this.stats.sunk++;
              this.emit({ e: 'sink', x: r1(tgt.x), y: r1(tgt.y), k: tgt.k });
              const V = this.P[tgt.o];
              if (tgt.k === 'trade') { P.gold += 60; this.tell(P.id, 'Navire marchand coulé : +60 or', 'good'); }
              if (tgt.k === 'boat') { this.tell(tgt.o, 'Votre transport a été coulé !', 'alert'); }
              if (tgt.k === 'war') V.cnt.warship--;
              if (tgt.k === 'trade') V && this.tell(tgt.o, 'Un de vos navires marchands a été coulé', 'alert');
            }
          } else if (tgt && bd <= 22 && !u.manual && !u.path && (t % 10) === (u.id % 10)) {
            const p = this.waterPath(u.x | 0, u.y | 0, tgt.x | 0, tgt.y | 0);
            if (p && p.length > 1) { u.path = p.slice(0, Math.max(2, Math.min(p.length, 6))); u.pi = 1; }
          }
        }
        if (u.hp <= 0 && this.units.has(u.id)) { this.units.delete(u.id); P.cnt.warship--; }
      }
    }
    // ports : lancement de navires marchands ; stations : trains
    if (t % 5 === 0) {
      let trades = 0;
      for (const u of this.units.values()) if (u.k === 'trade') trades++;
      for (const s of this.structs.values()) {
        if (s.readyAt > t || s.dis > t) continue;
        if (s.type === 'port' && s.tradeAt <= t && trades < 120) {
          s.tradeAt = t + 260 + (this.rnd() * 80 | 0);
          if (this.startTrade(s)) trades++;
        } else if (s.type === 'station' && s.trainAt <= t && s.adj && s.adj.length) {
          s.trainAt = t + 150 + (this.rnd() * 40 | 0);
          const e = s.adj[(this.rnd() * s.adj.length) | 0];
          const u = { id: this.nid++, k: 'train', o: s.o, from: s, to: e.to, len: e.len, prog: 0, hops: 0, x: s.x + 0.5, y: s.y + 0.5 };
          this.units.set(u.id, u); this.stats.trains++;
        }
      }
    }
  }
  startTrade(s) {
    const ports = this.opStructs('port');
    const cands = [];
    for (const p of ports) {
      if (p === s) continue;
      if (this.map.waterComp[this.waterNeighbor(p.i)] !== this.map.waterComp[this.waterNeighbor(s.i)]) continue;
      if (p.o !== s.o && (this.P[s.o].embargo.has(p.o) || this.P[p.o].embargo.has(s.o))) continue;
      cands.push(p);
    }
    if (!cands.length) return false;
    // préfère les ports étrangers lointains
    let best = null, bs = -1;
    for (let k = 0; k < 3; k++) {
      const p = cands[(this.rnd() * cands.length) | 0];
      const sc = Math.hypot(p.x - s.x, p.y - s.y) * (p.o === s.o ? 0.4 : 1) * (0.7 + this.rnd() * 0.6);
      if (sc > bs) { bs = sc; best = p; }
    }
    const a = this.waterNeighbor(s.i), b = this.waterNeighbor(best.i);
    const key = a + '_' + b;
    let path = this.pathCache.get(key);
    if (path === undefined) {
      path = this.waterPath(a % this.w, (a / this.w) | 0, b % this.w, (b / this.w) | 0);
      this.pathCache.set(key, path);
    }
    if (!path) return false;
    let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    const u = { id: this.nid++, k: 'trade', o: s.o, x: path[0][0] + 0.5, y: path[0][1] + 0.5, path, pi: 1, hp: 40, speed: 0.3, from: s.id, dest: best.id, destO: best.o, len };
    this.units.set(u.id, u);
    return true;
  }
  tradeArrive(u) {
    this.units.delete(u.id);
    const gold = Math.round(20 + 0.9 * u.len);
    const A = this.P[u.o], B = this.P[u.destO];
    if (A && A.alive) { this.giveGold(A, u.destO === u.o ? gold * 0.5 : gold); }
    if (B && B.alive && B !== A) this.giveGold(B, gold);
    this.stats.trades++;
  }
  giveGold(P, g) { P.gold += g; P.gained += g; }
  stepTrain(u) {
    u.prog += 0.9;
    const a = u.from, b = u.to;
    if (!this.structs.has(a.id) || !this.structs.has(b.id)) { this.units.delete(u.id); return; }
    const f = Math.min(1, u.prog / Math.max(1, u.len));
    u.x = a.x + 0.5 + (b.x - a.x) * f; u.y = a.y + 0.5 + (b.y - a.y) * f;
    if (u.prog < u.len) return;
    // arrivée à la gare b
    let near = 0;
    for (const s of this.structs.values()) if (s.type === 'city' && s.o === b.o && Math.hypot(s.x - b.x, s.y - b.y) <= 8) near++;
    const gold = 8 + 0.9 * u.len + 5 * near;
    const O = this.P[b.o];
    if (O) { this.giveGold(O, gold); O.troops += gold * 1.5; }
    if (u.o !== b.o && this.P[u.o]) { const A = this.P[u.o]; this.giveGold(A, gold); A.troops += gold * 1.5; }
    const opts = (b.adj || []).filter(e => e.to !== a);
    if (!opts.length || ++u.hops >= 4) { this.units.delete(u.id); return; }
    const e = opts[(this.rnd() * opts.length) | 0];
    u.from = b; u.to = e.to; u.len = e.len; u.prog = 0;
  }

  // ------------------------------------------------------------ économie (1 fois par seconde)
  econ() {
    // comptage des structures opérationnelles
    for (const P of this.plist) { P.op = {}; P.irr = 0; }
    for (const s of this.structs.values()) {
      if (s.readyAt > this.tick || s.dis > this.tick) continue;
      const P = this.P[s.o]; P.op[s.type] = (P.op[s.type] || 0) + 1;
    }
    // zones de radiation
    this.zones = this.zones.filter(z => z.until > this.tick);
    for (const z of this.zones) {
      if (z.kind === 'dome') continue;
      this.circleTiles(z.x, z.y, z.r, i => {
        const o = this.owner[i];
        if (o && this.ter[i] && this.stamp[i] !== this.stampId + 1) { this.stamp[i] = this.stampId + 1; this.P[o].irr++; }
      });
      this.stampId++;
    }
    for (const P of this.plist) {
      if (!P.alive || !P.spawned) continue;
      if (P.tribe) {
        const max = 250 + 8 * P.tiles, pop = P.troops + P.workers;
        const g = pop < max ? (0.04 * pop + 3) * (1 - pop / max) : -(pop - max) * 0.05;
        P.troops = Math.max(0, P.troops + g * 0.8); P.workers = Math.max(0, P.workers + g * 0.2);
        P.gold = Math.min(1500, P.gold + 0.4 + 0.01 * P.tiles); P.maxPop = max;
        continue;
      }
      const f = P.tiles ? Math.min(1, P.irr / P.tiles) : 0;
      let max = E.BASE_MAXPOP + E.TILE_POP * Math.pow(P.tiles, E.TILE_EXP) + FA.CITY_POP * (P.op.city || 0);
      max *= 1 - 0.35 * f;
      P.maxPop = max;
      const dm = P.bot ? [0.85, 1, 1.07, 1.15][this.diff] : 1;
      let pop = P.troops + P.workers;
      let g;
      if (pop < max) g = (E.GROWTH * pop * (1 - pop / max) + E.GROWTH_FLOOR * (1 - pop / max)) * dm * (1 - 0.7 * f);
      else g = -(pop - max) * 0.03;
      if (g >= 0) {
        const want = P.ratio * (pop + g) - P.troops;
        const toT = clamp(want, 0, g);
        P.troops += toT; P.workers += g - toT;
      } else {
        const lf = pop > 0 ? -g / pop : 0;
        P.troops -= P.troops * lf; P.workers -= P.workers * lf;
      }
      pop = P.troops + P.workers;
      const diff = P.ratio * pop - P.troops;
      const mv = diff > 0 ? Math.min(diff * 0.08, P.workers) : Math.max(diff * 0.08, -P.troops);
      P.troops += mv; P.workers -= mv;
      if (P.workers < 0) { P.troops += P.workers; P.workers = 0; }
      if (P.troops < 0) P.troops = 0;
      const im = P.bot ? [0.9, 1, 1.05, 1.12][this.diff] : 1;
      const inc = (E.INCOME_K * Math.pow(Math.max(0, P.workers), E.INCOME_EXP) + FA.CITY_GOLD * (P.op.city || 0)) * im;
      P.inc = inc;
      P.gold += inc;
      P.incEma = P.incEma * 0.8 + (inc + P.gained) * 0.2;
      P.gained = 0;
    }
    if (this.defDirty) this.rebuildDefense();
    if (this.railsDirty) this.rebuildRails();
  }

  // positions des étiquettes (nom/troupes)
  labelPass() {
    const w = this.w, h = this.h;
    const n = this.plist.length + 1;
    const x0 = new Int32Array(n).fill(1e9), y0 = new Int32Array(n).fill(1e9), x1 = new Int32Array(n).fill(-1), y1 = new Int32Array(n).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = this.owner[y * w + x]; if (!o) continue;
      if (x < x0[o]) x0[o] = x; if (x > x1[o]) x1[o] = x; if (y < y0[o]) y0[o] = y; if (y > y1[o]) y1[o] = y;
    }
    for (const P of this.plist) {
      if (!P.tiles || P.tribe) continue;
      P.bbox = [x0[P.id], y0[P.id], x1[P.id], y1[P.id]];
      const mx = P.sx / P.tiles, my = P.sy / P.tiles;
      // case possédée la plus proche du barycentre, dans la boîte englobante
      let best = -1, bd = 1e9;
      const step = P.tiles > 4000 ? 2 : 1;
      for (let y = y0[P.id]; y <= y1[P.id]; y += step) for (let x = x0[P.id]; x <= x1[P.id]; x += step) {
        if (this.owner[y * w + x] !== P.id) continue;
        const d = (x - mx) * (x - mx) + (y - my) * (y - my);
        if (d < bd) { bd = d; best = y * w + x; }
      }
      if (best >= 0) { P.label.x = best % w; P.label.y = (best / w) | 0; P.label.r = Math.sqrt(P.tiles); }
    }
  }

  randomOwnedTile(P, interior) {
    const b = P.bbox, w = this.w;
    for (let k = 0; k < 60; k++) {
      const x = b[0] + ((this.rnd() * (b[2] - b[0] + 1)) | 0), y = b[1] + ((this.rnd() * (b[3] - b[1] + 1)) | 0);
      const i = y * w + x;
      if (this.owner[i] !== P.id) continue;
      if (interior && this.ownedNeighbors(i, P.id) < 4) continue;
      return i;
    }
    if (P.border.size) { const arr = Array.from(P.border); return arr[(this.rnd() * arr.length) | 0]; }
    return -1;
  }

  eliminate(P, by) {
    if (!P.alive) return;
    if (P.tribe) { P.alive = false; for (const a of [...this.attacks.values()]) if (a.a === P.id) this.endAttack(a, 'dead'); P.troops = P.workers = 0; return; }
    P.alive = false; P.deadAt = this.tick;
    this.elimOrder.push(P.id);
    for (const a of [...this.attacks.values()]) if (a.a === P.id) this.endAttack(a, 'dead');
    for (const u of [...this.units.values()]) {
      if (u.o === P.id && u.k !== 'boat') this.units.delete(u.id);
    }
    for (const s of [...this.structs.values()]) if (s.o === P.id) this.destroyStruct(s, 'elim');
    for (const Q of this.plist) { Q.allies.delete(P.id); Q.reqIn.delete(P.id); }
    P.allies.clear();
    P.troops = P.workers = 0;
    this.emit({ e: 'elim', id: P.id });
    this.log(`${P.name} est éliminé !`, 'war');
    this.emit({ e: 'unally', a: P.id, b: 0 });
  }

  checkVictory() {
    const alive = this.plist.filter(p => p.alive && p.spawned && !p.tribe);
    let winner = null, reason = '';
    if (alive.length <= 1) { winner = alive.slice(); reason = 'Dernier survivant'; }
    else {
      for (const P of alive) if (P.tiles >= 0.7 * this.landMax) { winner = [P]; reason = 'Domination : 70 % des terres'; }
      if (!winner) {
        const all = alive.every(a => alive.every(b => a === b || a.allies.has(b.id)));
        if (all) { if (!this.allyAllSince) this.allyAllSince = this.tick; if (this.tick - this.allyAllSince > 300) { winner = alive.slice(); reason = 'Victoire de l\'alliance'; } }
        else this.allyAllSince = 0;
      }
      if (!winner && this.limitTicks && this.tick >= this.limitTicks) {
        alive.sort((a, b) => b.tiles - a.tiles);
        winner = [alive[0]]; reason = 'Temps écoulé : le plus grand territoire gagne';
      }
    }
    if (winner) {
      const ranking = this.plist.slice().sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (a.alive) return b.tiles - a.tiles;
        return b.deadAt - a.deadAt;
      }).map(p => ({ id: p.id, name: p.name, tiles: p.tiles, alive: p.alive, peak: p.peakTiles }));
      this.over = { winners: winner.map(p => p.id), reason, ranking, tick: this.tick };
      this.phase = 'over';
      this.emit({ e: 'over', over: this.over });
    }
  }

  // ------------------------------------------------------------ pas de simulation
  step() {
    if (this.phase !== 'play') return;
    this.tick++;
    const t = this.tick;
    for (const a of [...this.attacks.values()]) this.stepAttack(a);
    this.stepUnits();
    this.stepMissiles();
    if (this.elimCheck) {
      this.elimCheck = false;
      for (const P of this.plist) if (P.alive && P.spawned && P.tiles === 0) {
        let boat = false;
        for (const u of this.units.values()) if (u.o === P.id && u.k === 'boat') boat = true;
        if (!boat) this.eliminate(P);
      }
    }
    // ticks lents
    if (t % 10 === 0) {
      this.econ();
      for (const P of this.plist) {
        for (const [k, until] of P.reqIn) if (until <= t) P.reqIn.delete(k);
      }
      // structures qui deviennent opérationnelles
      if (this.defDirty) this.rebuildDefense();
      for (const s of this.structs.values()) {
        if (s.type === 'defense' && (s.readyAt === t || s.readyAt === t - 5)) this.defDirty = true;
      }
    }
    if (t % 30 === 0) this.labelPass();
    if (t % 10 === 5) this.checkVictory();
    // railles : les stations qui deviennent prêtes
    if (t % 10 === 3) {
      for (const s of this.structs.values()) if (s.type === 'station' && s.readyAt > t - 10 && s.readyAt <= t) this.railsDirty = true;
      for (const s of this.structs.values()) if (s.type === 'defense' && s.readyAt > t - 10 && s.readyAt <= t) this.defDirty = true;
      if (this.railsDirty) this.rebuildRails();
      if (this.defDirty) this.rebuildDefense();
    }
    for (const P of this.plist) {
      if (P.tribe) { if (P.alive && (t + P.id) % 80 === 0) this.tribeThink(P); }
      else if ((P.bot || P.auto) && P.alive && P.spawned && this.ai) this.ai.think(this, P);
    }
  }

  // ------------------------------------------------------------ sortie réseau
  flushChanges() {
    // regroupe les changements de cases par propriétaire : [o, n, i1..in, ...]
    const ch = this.changes;
    if (!ch.length) return null;
    // dernière valeur par case
    const last = new Map();
    for (let k = 0; k < ch.length; k += 2) last.set(ch[k], ch[k + 1]);
    const by = new Map();
    for (const [i, o] of last) { let l = by.get(o); if (!l) by.set(o, l = []); l.push(i); }
    const out = [];
    for (const [o, l] of by) { out.push(o, l.length); for (const i of l) out.push(i); }
    this.changes = [];
    return out;
  }
  unitSnapshot() {
    const out = [];
    for (const u of this.units.values()) {
      out.push([u.id, u.k === 'boat' ? 0 : u.k === 'war' ? 1 : u.k === 'trade' ? 2 : 3, u.o, Math.round(u.x * 10), Math.round(u.y * 10), u.k === 'boat' ? Math.round(u.troops) : u.k === 'war' ? u.hp : 0]);
    }
    return out;
  }
  publicPlayers() {
    return this.plist.filter(P => !P.tribe).map(P => ({
      id: P.id, name: P.name, color: P.color, bot: !!P.bot, alive: P.alive, spawned: P.spawned,
      tiles: P.tiles, pop: Math.round(P.troops + P.workers), troops: Math.round(P.troops), gold: Math.round(P.gold),
      lx: P.label.x, ly: P.label.y, lr: Math.round(P.label.r * 10) / 10,
      al: [...P.allies], tr: P.traitor > this.tick, bl: P.blitz > this.tick, conn: P.connected,
    }));
  }
  meState(P) {
    const atk = [], inc = [];
    for (const a of this.attacks.values()) {
      if (a.a === P.id) atk.push({ id: a.id, t: a.t, tr: Math.round(a.troops), sea: a.sea });
      else if (a.t === P.id) inc.push({ id: a.id, a: a.a, tr: Math.round(a.troops) });
    }
    const costs = {};
    for (const k of FA.STRUCT_ORDER) costs[k] = this.structCostFor(P, k);
    costs.warship = FA.structCost('warship', P.cnt.warship);
    for (const k of FA.WEAPON_ORDER) costs[k] = this.weaponCostFor(P, k);
    return {
      troops: Math.round(P.troops), workers: Math.round(P.workers), gold: Math.round(P.gold), ratio: P.ratio,
      maxPop: Math.round(P.maxPop), inc: Math.round(P.incEma * 10) / 10, atk, inc2: inc, costs,
      req: [...P.reqIn.keys()], emb: [...P.embargo], cnt: P.cnt, op: P.op, alive: P.alive, irr: P.tiles ? Math.round(P.irr / P.tiles * 100) : 0,
    };
  }
  fullState() {
    // RLE du tableau owner
    const rle = []; const o = this.owner; let cur = o[0], run = 1;
    for (let i = 1; i < o.length; i++) { if (o[i] === cur) run++; else { rle.push(cur, run); cur = o[i]; run = 1; } }
    rle.push(cur, run);
    const structs = [...this.structs.values()].map(s => ({ id: s.id, type: s.type, o: s.o, x: s.x, y: s.y, ready: s.readyAt, dis: s.dis, cd: s.cd }));
    const missiles = [...this.missiles.values()].map(m => ({ id: m.id, k: m.k, o: m.o, x0: r1(m.x0), y0: r1(m.y0), x1: r1(m.x1), y1: r1(m.y1), t0: m.t0, dur: m.dur }));
    const zones = this.zones.map(z => ({ id: z.id, kind: z.kind, x: r1(z.x), y: r1(z.y), r: z.r, until: z.until, o: z.o }));
    return { rle, structs, missiles, zones, rails: this.rails, units: this.unitSnapshot(), players: this.publicPlayers().concat(this.plist.filter(P => P.tribe).map(P => ({ id: P.id, name: 'Tribu', color: P.color, bot: true, tribe: true, alive: P.alive, spawned: true, tiles: 0, pop: 0, troops: 0, gold: 0, lx: 0, ly: 0, lr: 0, al: [], tr: false, bl: false, conn: true }))), tick: this.tick, phase: this.phase, over: this.over };
  }
}

function fmt(n) {
  n = Math.round(n);
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(0) + 'k';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

module.exports = { Game, fmt };
