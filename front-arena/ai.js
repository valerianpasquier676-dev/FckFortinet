'use strict';
// Front Arena - intelligence des bots (utilise les mêmes commandes que les joueurs humains)
const FA = require('./public/shared.js');

const INTERVAL = [32, 22, 15, 10];       // ticks entre deux réflexions, par niveau de difficulté

function bstate(P) {
  if (!P.aiS) P.aiS = { next: 0, nukeAt: 0, allyAt: 0, boatAt: 0, buildAt: 0, domeAt: 0, blitzAt: 0, siloSeen: 0, tgt: null };
  return P.aiS;
}

const AI = {
  think(g, P) {
    const S = bstate(P);
    if (g.tick < S.next) return;
    const lvl = g.diff;
    S.next = g.tick + INTERVAL[lvl] + ((g.rnd() * 6) | 0) + (P.id % 3);
    if (!P.alive || !P.spawned) return;
    try {
      this.economy(g, P, S, lvl);
      this.diplomacy(g, P, S, lvl);
      this.expand(g, P, S, lvl);
      this.war(g, P, S, lvl);
      this.build(g, P, S, lvl);
      if (lvl >= 1) this.weapons(g, P, S, lvl);
    } catch (e) {
      if (!AI.warned) { AI.warned = true; console.error('IA :', e && e.stack || e); }
    }
  },

  // ----------------------------------------------------------------- curseur attaquants / ouvriers
  economy(g, P, S, lvl) {
    let incoming = 0;
    for (const a of g.attacks.values()) if (a.t === P.id) incoming += a.troops;
    const pop = P.troops + P.workers;
    let r;
    if (incoming > 0 || g.tick - P.lastHitAt < 200) r = 0.85;
    else if (g.tick < 2400) r = 0.62;                       // phase d'expansion
    else if (pop > 0.9 * P.maxPop) r = 0.55;
    else r = lvl >= 2 ? 0.45 : 0.5;
    P.ratio = r;
  },

  // ----------------------------------------------------------------- alliances
  aliveCount(g) { let n = 0; for (const q of g.plist) if (q.alive && q.spawned && !q.tribe) n++; return n; },
  diplomacy(g, P, S, lvl) {
    if (lvl === 0) return;
    const alive = this.aliveCount(g);
    for (const [from] of [...P.reqIn]) {
      const Q = g.P[from];
      if (!Q || !Q.alive) { P.reqIn.delete(from); continue; }
      const strong = Q.tiles >= P.tiles * 0.5;
      const safe = P.allies.size < 1 && Q.allies.size < 1 && alive > 3;
      if (strong && safe && g.rnd() < 0.6) g.cmdAlly(P, from, 'accept'); else if (g.rnd() < 0.5) g.cmdAlly(P, from, 'reject');
    }
    if (g.tick >= S.allyAt && g.tick > 1800 && alive > 4 && P.allies.size < 1) {
      S.allyAt = g.tick + 400 + ((g.rnd() * 400) | 0);
      // propose à un voisin plus fort que nous
      let best = null;
      for (const Q of g.plist) {
        if (Q === P || Q.tribe || !Q.alive || !Q.spawned || P.allies.has(Q.id) || Q.reqIn.has(P.id)) continue;
        if (Q.tiles >= P.tiles * 0.8 && (!best || Q.tiles > best.tiles) && g.rnd() < 0.7) best = Q;
      }
      if (best && P.allies.size < 1) g.cmdAlly(P, best.id, 'request');
    }
    // trahison rare chez les plus durs
    if (P.allies.size) {
      for (const id of [...P.allies]) {
        const Q = g.P[id];
        const stale = alive <= 4 || g.tick > 9000;
        if (Q && ((stale && g.rnd() < 0.02) || (lvl >= 2 && Q.tiles * 1.6 < P.tiles && g.rnd() < 0.01) || g.rnd() < 0.002)) { g.cmdAlly(P, id, 'break'); break; }
      }
    }
  },

  // ----------------------------------------------------------------- expansion
  neutralTarget(g, P) {
    const w = g.w, arr = P.border.size > 0 ? Array.from(P.border) : [];
    if (!arr.length) return -1;
    for (let k = 0; k < 14; k++) {
      const i = arr[(g.rnd() * arr.length) | 0];
      const x = i % w, y = (i / w) | 0;
      const nb = [i - 1, i + 1, i - w, i + w];
      const ok = [x > 0, x < w - 1, y > 0, y < g.h - 1];
      for (let d = 0; d < 4; d++) if (ok[d] && g.ter[nb[d]] && g.owner[nb[d]] === 0) return nb[d];
    }
    return -1;
  },
  expand(g, P, S, lvl) {
    let active = 0, sea = 0;
    for (const a of g.attacks.values()) if (a.a === P.id) { if (a.t === 0 && !a.sea) active++; if (a.sea) sea++; }
    const minT = 300 + P.tiles * 0.4;
    if (active < (lvl >= 2 ? 2 : 1) && P.troops > minT) {
      const t = this.neutralTarget(g, P);
      if (t >= 0) {
        g.cmdAttack(P, t % g.w, (t / g.w) | 0, lvl === 0 ? 25 : 35 + lvl * 8);
        return;
      }
      // plus de terre libre accessible : colonisation par bateau
      if (lvl >= 1 && sea < 2 && g.tick >= S.boatAt && P.troops > 900) {
        S.boatAt = g.tick + 150;
        this.boatTarget(g, P, true);
      }
    }
  },
  boatTarget(g, P, neutralOnly) {
    const w = g.w, coast = g.map.coast;
    let best = -1, bs = 1e9;
    for (let k = 0; k < 120; k++) {
      const i = (g.rnd() * g.owner.length) | 0;
      if (!g.ter[i] || !coast[i]) continue;
      const o = g.owner[i];
      if (o === P.id || (neutralOnly && o !== 0)) continue;
      if (o && (g.allied(P.id, o) || g.P[o].troops > P.troops * 0.6)) continue;
      const d = Math.hypot((i % w) - P.label.x, ((i / w) | 0) - P.label.y) + g.rnd() * 20;
      if (d < bs) { bs = d; best = i; }
    }
    if (best >= 0) {
      const r = g.cmdBoat(P, best % w, (best / w) | 0, 45);
      return r.ok;
    }
    return false;
  },

  // ----------------------------------------------------------------- guerre terrestre
  neighbors(g, P) {
    const w = g.w, arr = Array.from(P.border);
    const m = new Map();
    const n = Math.min(arr.length, 70);
    for (let k = 0; k < n; k++) {
      const i = arr[(g.rnd() * arr.length) | 0];
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < g.h - 1 ? i + w : -1]) {
        if (j < 0 || !g.ter[j]) continue;
        const o = g.owner[j];
        if (o && o !== P.id) { const e = m.get(o); if (e) e.n++; else m.set(o, { n: 1, tile: j }); }
      }
    }
    return m;
  },
  war(g, P, S, lvl) {
    const nb = this.neighbors(g, P);
    // chasse aux tribus voisines : dès le début (proies faciles, butin d'or et de recrues)
    let tribeAtk = 0; const hit = new Set();
    for (const a of g.attacks.values()) if (a.a === P.id && a.t && g.P[a.t].tribe) { tribeAtk++; hit.add(a.t); }
    if (tribeAtk < 2 + (lvl >= 2 ? 1 : 0) && P.troops > 300) {
      for (const [o, info] of nb) {
        const Q = g.P[o];
        if (Q && Q.tribe && Q.alive && !hit.has(o) && P.troops > Q.troops * 3) { g.cmdAttack(P, info.tile % g.w, (info.tile / g.w) | 0, lvl === 0 ? 20 : 30); break; }
      }
    }
    if (g.tick < 900 + (3 - lvl) * 300) return;          // phase de paix initiale
    let incoming = 0;
    for (const a of g.attacks.values()) if (a.t === P.id) incoming += a.troops;
    let outgoing = new Set();
    for (const a of g.attacks.values()) if (a.a === P.id && a.t && !g.P[a.t].tribe) outgoing.add(a.t);
    if (outgoing.size >= (lvl >= 2 ? 2 : 1)) return;
    let best = null, bs = 0;
    for (const [o, info] of nb) {
      const Q = g.P[o];
      if (!Q || Q.tribe || !Q.alive || g.allied(P.id, o) || outgoing.has(o)) continue;
      const ratio = P.troops / Math.max(200, Q.troops);
      let sc = ratio;
      if (Q.id === P.lastHitBy && g.tick - P.lastHitAt < 600) sc *= 1.4;       // vengeance
      if (Q.traitor > g.tick) sc *= 1.3;
      if (Q.tiles < P.tiles * 0.5) sc *= 1.2;
      sc *= 0.8 + g.rnd() * 0.4;
      if (sc > bs) { bs = sc; best = { Q, info }; }
    }
    const need = [2.4, 1.15, 0.9, 0.75][lvl] * Math.max(0.55, 1 - g.tick / 24000);
    if (!best || bs < need) return;
    if (P.troops < 800 + P.tiles * 0.8) return;
    const keep = incoming > 0 ? 0.4 : 0.2;
    const pct = Math.min(100, Math.round((1 - keep) * 100 * (0.7 + 0.3 * Math.min(1, bs / 2))));
    const j = best.info.tile;
    g.cmdAttack(P, j % g.w, (j / g.w) | 0, pct);
    if (lvl >= 2 && P.blitz < g.tick && g.tick >= S.blitzAt && P.gold > g.weaponCostFor(P, 'blitz') + 600 && pct > 50) {
      S.blitzAt = g.tick + 700;
      g.cmdLaunch(P, 'blitz', 0, 0);
    }
    // invasion par la mer de joueurs faibles hors de portée terrestre
    if (lvl >= 2 && g.tick >= S.boatAt && P.troops > 3000) {
      S.boatAt = g.tick + 300; this.boatTarget(g, P, false);
    }
  },

  // ----------------------------------------------------------------- construction
  place(g, P, type, tries) {
    const w = g.w;
    for (let k = 0; k < (tries || 25); k++) {
      let i;
      if (type === 'defense') {
        // case frontalière tournée vers un voisin hostile
        const arr = Array.from(P.border); if (!arr.length) return null;
        i = arr[(g.rnd() * arr.length) | 0];
        const x = i % w, y = (i / w) | 0;
        let hostile = false;
        for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < g.owner.length && g.owner[j] && g.owner[j] !== P.id && g.hostile(P.id, g.owner[j])) hostile = true;
        if (!hostile) continue;
        // recule de 2 cases vers l'intérieur
        const dx = x - P.label.x, dy = y - P.label.y, d = Math.hypot(dx, dy) || 1;
        const nx = Math.round(x - dx / d * 2), ny = Math.round(y - dy / d * 2);
        if (!g.inb(nx, ny)) continue;
        i = ny * w + nx;
      } else if (type === 'port') {
        i = g.randomOwnedTile(P, false);
        if (i < 0 || !g.map.coast[i]) continue;
      } else {
        i = g.randomOwnedTile(P, type !== 'sam' ? true : false);
      }
      if (i < 0) return null;
      const r = g.cmdBuild(P, type, i % w, (i / w) | 0);
      if (r.ok) return r;
      if (r.err && /or/.test(r.err)) return r;
    }
    return null;
  },
  build(g, P, S, lvl) {
    if (g.tick < S.buildAt) return;
    S.buildAt = g.tick + 12;
    const c = P.cnt, gold = P.gold;
    const pop = P.troops + P.workers;
    const cost = t => g.structCostFor(P, t);
    // réserve pour les armes si on a un silo
    const reserve = lvl >= 1 && c.silo && g.tick > 3000 ? Math.min(g.weaponCostFor(P, 'atom') * 0.8, 4000) : 0;
    const can = t => gold - reserve >= cost(t);
    const wantCity = Math.min(16, 1 + Math.floor(P.tiles / 140));
    if (c.city < wantCity && can('city') && (pop > 0.55 * P.maxPop || c.city < 2)) return this.place(g, P, 'city');
    if (lvl >= 1) {
      const wantPort = Math.min(3, 1 + Math.floor(P.tiles / 600));
      if (c.port < wantPort && can('port') && c.city >= 1) { if (this.place(g, P, 'port', 40)) return; }
    }
    const threatened = g.tick - P.lastHitAt < 900;
    if (lvl >= 1 && c.defense < Math.min(10, (threatened ? 3 : 1) + Math.floor(P.tiles / 300)) && can('defense') && c.city >= 1) { if (this.place(g, P, 'defense', 40)) return; }
    if (lvl >= 1 && c.station < Math.min(8, c.city + 1) && c.city >= 2 && can('station')) { if (this.place(g, P, 'station')) return; }
    // anti-missiles dès que quelqu'un possède des silos / a tiré
    let enemySilos = 0;
    for (const s of g.structs.values()) if (s.type === 'silo' && g.hostile(P.id, s.o)) enemySilos++;
    if (lvl >= 1 && (enemySilos || P.nukesIn) && c.sam < Math.min(6, 1 + Math.floor(c.city / 2) + (P.nukesIn ? 1 : 0)) && can('sam')) { if (this.place(g, P, 'sam')) return; }
    if (lvl >= 1 && g.tick > 2400 && c.silo < Math.min(3, 1 + Math.floor(P.tiles / 1200)) && gold > cost('silo') + 1200) { if (this.place(g, P, 'silo')) return; }
    if (lvl >= 2 && c.factory < 2 && c.silo && gold > cost('factory') + 3000) { if (this.place(g, P, 'factory')) return; }
    if (lvl >= 2 && c.port && c.warship < 2 && gold > cost('warship') + 2500) { g.cmdWarship(P); return; }
    if (c.city < wantCity + 3 && gold > cost('city') * 2.2) return this.place(g, P, 'city');
  },

  // ----------------------------------------------------------------- armes
  enemyTargets(g, P) {
    const list = [];
    for (const Q of g.plist) {
      if (Q === P || Q.tribe || !Q.alive || !Q.spawned || g.allied(P.id, Q.id)) continue;
      list.push(Q);
    }
    return list;
  },
  weapons(g, P, S, lvl) {
    // dôme si un missile ennemi vise notre territoire
    if (lvl >= 2 && g.tick >= S.domeAt && P.gold > g.weaponCostFor(P, 'dome')) {
      for (const m of g.missiles.values()) {
        if (!g.hostile(P.id, m.o) || m.k === 'shell') continue;
        const ti = g.idx(Math.max(0, Math.min(g.w - 1, m.x1 | 0)), Math.max(0, Math.min(g.h - 1, m.y1 | 0)));
        if (g.owner[ti] === P.id && m.t0 + m.dur - g.tick > 12) {
          const r = g.cmdLaunch(P, 'dome', m.x1, m.y1);
          S.domeAt = g.tick + 400;
          if (r.ok) break;
        }
      }
    }
    if (g.tick < S.nukeAt || !P.cnt.silo || g.tick < 2800) return;
    const silo = g.opStructs('silo', P.id).find(s => s.cd <= g.tick);
    if (!silo) return;
    const enemies = this.enemyTargets(g, P);
    if (!enemies.length) return;
    // cible : le joueur le plus dangereux (leader, ou qui nous a attaqués)
    let tgt = null, bs = -1;
    for (const Q of enemies) {
      let sc = Q.tiles + (Q.id === P.lastHitBy ? 400 : 0) + (Q.nukesIn ? 0 : 0);
      if (lvl <= 1 && Q.tiles < P.tiles * 0.7) sc *= 0.4;
      if (sc > bs) { bs = sc; tgt = Q; }
    }
    if (!tgt) return;
    // point de visée : structure de valeur, sinon centre
    let aim = null, av = -1, sams = 0;
    for (const s of g.structs.values()) {
      if (s.o !== tgt.id) continue;
      const v = { city: 5, silo: 6, sam: 3, port: 3, factory: 3, station: 1, defense: 1 }[s.type] || 1;
      if (s.type === 'sam') sams++;
      const val = v + g.rnd() * 2;
      if (val > av) { av = val; aim = s; }
    }
    const ax = aim ? aim.x : tgt.label.x, ay = aim ? aim.y : tgt.label.y;
    // choix de l'arme
    const gold = P.gold, cost = t => g.weaponCostFor(P, t);
    let cities = 0, area = 0;
    g.circleTiles(ax, ay, 12, i => { if (g.owner[i] === tgt.id) area++; });
    for (const s of g.structs.values()) if (s.o === tgt.id && s.type === 'city' && Math.hypot(s.x - ax, s.y - ay) < 12) cities++;
    let type = null;
    const diffGate = lvl;
    if (diffGate >= 2 && gold >= cost('mirv') * 1.1 && (sams >= 1 || g.rnd() < 0.35)) type = 'mirv';
    else if (diffGate >= 2 && gold >= cost('hydrogen') * 1.1 && area > 220 && g.rnd() < 0.6) type = 'hydrogen';
    else if (gold >= cost('neutron') * 1.1 && area > 150 && tgt.troops > P.troops * 0.7 && g.rnd() < 0.3 && diffGate >= 2) type = 'neutron';
    else if (gold >= cost('napalm') * 1.1 && cities >= 2 && g.rnd() < 0.4) type = 'napalm';
    else if (diffGate >= 2 && gold >= cost('emp') + cost('atom') && sams >= 2 && g.rnd() < 0.3) type = 'emp';
    else if (gold >= cost('atom') * 1.15 && (area > 40 || g.rnd() < 0.3)) type = 'atom';
    else if (gold >= cost('artillery') * 1.2 && g.rnd() < 0.3 && lvl >= 2) type = 'artillery';
    if (!type) return;
    const r = g.cmdLaunch(P, type, ax, ay);
    S.nukeAt = g.tick + Math.round((520 - lvl * 90) * (0.7 + g.rnd() * 0.8));
    if (r.ok && type === 'emp') S.nukeAt = g.tick + 130;
  },
};

module.exports = AI;
