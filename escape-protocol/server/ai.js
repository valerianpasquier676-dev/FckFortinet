// IA des ennemis (v2 — "meute intelligente"). États envoyés au client :
// 0 dormant · 1 patrouille · 2 enquête · 3 chasse · 4 fouille · 5 récupère · 6 préparation de charge · 7 charge · 8 fatigué · 9 pistage · 10 KO
//
// Ce qui rend les ennemis malins :
//  - PERCEPTION : cône de vision (on peut les contourner par derrière), vue circulaire à courte portée, ouïe, lampe visible de loin.
//  - RADIO / MEUTE : dès qu'un ennemi te voit, les autres reçoivent un ORDRE selon leur rôle (couper la route, prendre à revers,
//    se placer en ligne droite pour charger, suivre les traces…) et prennent des ITINÉRAIRES DIFFÉRENTS (flanquement).
//  - PRÉDICTION : l'intercepteur suit ton couloir pour se placer devant toi ; la recherche part dans la direction où tu fuyais.
//  - MÉMOIRE : fouille des culs-de-sac et des zones pas encore visitées, rancune envers qui les a étourdis / tirés dessus.
//  - CHOIX DE CIBLE : ils préfèrent le joueur qui porte du butin, le blessé, l'isolé, le bruyant.
//  - PRESSION : plus la partie dure, plus ils sont rapides et voient loin ; à l'ouverture de la sortie, les chasseurs s'y postent ;
//    quand quelqu'un porte du butin, ils rôdent autour du camion.
import { ENEMIES, ECONOMY, TILE as T } from './../public/js/shared.js';

export const S = { DORMANT: 0, PATROL: 1, INVEST: 2, CHASE: 3, SEARCH: 4, RECOVER: 5, WINDUP: 6, CHARGE: 7, TIRED: 8, TRACK: 9, KO: 10 };

export const tileOf = (v) => Math.floor((v + T / 2) / T);
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const blocksSight = (L, tx, tz) => { if (tx < 0 || tz < 0 || tx >= L.w || tz >= L.h) return true; const v = L.grid[tz][tx]; return v === 1 || v === 3; };
export function hasLOS(L, ax, az, bx, bz) {
  const d = dist(ax, az, bx, bz), steps = Math.ceil(d / 0.8);
  for (let i = 1; i < steps; i++) if (blocksSight(L, tileOf(ax + (bx - ax) * i / steps), tileOf(az + (bz - az) * i / steps))) return false;
  return true;
}
const isFloor = (L, x, z) => x >= 0 && z >= 0 && x < L.w && z < L.h && L.grid[z][x] === 0;

// ------------------------------------------------------------------------------------------------ chemins (A* avec coûts)
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; }
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < k.length && k[l] < k[m]) m = l; if (r < k.length && k[r] < k[m]) m = r; if (m === i) break; [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m; }
    }
    return top;
  }
}

/** A* sur les cases de sol (ni trous ni porte fermée). `avoid` : Map(index de case -> surcoût) pour faire prendre d'autres routes. */
export function findPath(L, sx, sz, gx, gz, avoid = null) {
  const w = L.w, h = L.h; if (sx < 0 || sz < 0 || sx >= w || sz >= h || gx < 0 || gz < 0 || gx >= w || gz >= h) return [];
  if (L.grid[gz][gx] !== 0) return [];
  const n = w * h, g = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-2), closed = new Uint8Array(n);
  const s = sz * w + sx, goal = gz * w + gx; g[s] = 0; prev[s] = -1;
  const heap = new Heap(); heap.push(Math.abs(sx - gx) + Math.abs(sz - gz), s);
  while (heap.size) {
    const c = heap.pop(); if (closed[c]) continue; closed[c] = 1; if (c === goal) break;
    const cx = c % w, cz = (c / w) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= w || nz >= h || L.grid[nz][nx] !== 0) continue;
      const ni = nz * w + nx; if (closed[ni]) continue;
      const ng = g[c] + 1 + (avoid ? avoid.get(ni) || 0 : 0);
      if (ng < g[ni]) { g[ni] = ng; prev[ni] = c; heap.push(ng + Math.abs(nx - gx) + Math.abs(nz - gz), ni); }
    }
  }
  if (prev[goal] === -2) return [];
  const out = []; for (let c = goal; c !== -1; c = prev[c]) out.push({ x: c % w, z: (c / w) | 0 });
  return out.reverse();
}

function nearestFloor(L, tx, tz) {
  if (isFloor(L, tx, tz)) return { x: tx, z: tz };
  for (let r = 1; r <= 3; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (isFloor(L, tx + dx, tz + dz)) return { x: tx + dx, z: tz + dz };
  return null;
}

function randomFloorNear(L, tx, tz, r) {
  for (let i = 0; i < 30; i++) {
    const c = L.floorTiles[Math.floor(Math.random() * L.floorTiles.length)];
    if (Math.hypot(c.x - tx, c.z - tz) <= r) return c;
  }
  return L.floorTiles[Math.floor(Math.random() * L.floorTiles.length)];
}

/** Suit le couloir à partir de (tx,tz) dans la direction (vx,vz) pendant n cases : "où va-t-il passer ?" */
function corridorAhead(L, tx, tz, vx, vz, n) {
  let x = tx, z = tz, px = -1, pz = -1; const len = Math.hypot(vx, vz);
  let dx = len > 0.5 ? vx / len : 0, dz = len > 0.5 ? vz / len : 0;
  for (let i = 0; i < n; i++) {
    let best = null, bs = -9;
    for (const [ddx, ddz] of DIRS) {
      const nx = x + ddx, nz = z + ddz; if (!isFloor(L, nx, nz) || (nx === px && nz === pz)) continue;
      const sc = dx * ddx + dz * ddz + Math.random() * 0.2; if (sc > bs) { bs = sc; best = { x: nx, z: nz, dx: ddx, dz: ddz }; }
    }
    if (!best) break;
    px = x; pz = z; x = best.x; z = best.z;
    const mx = 0.5 * dx + 0.5 * best.dx, mz = 0.5 * dz + 0.5 * best.dz, ml = Math.hypot(mx, mz) || 1; dx = mx / ml; dz = mz / ml;
  }
  return { x, z };
}

/** case située derrière le joueur (par rapport à sa direction de regard) */
function behindTile(L, p) {
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  for (const k of [3, 2, 4, 1]) { const t = nearestFloor(L, tileOf(p.x - fx * k * T), tileOf(p.z - fz * k * T)); if (t) return t; }
  return { x: tileOf(p.x), z: tileOf(p.z) };
}

/** case alignée en ligne droite avec le joueur (pour que le sprinteur ait un long couloir pour charger) */
function lineTile(L, p) {
  const tx = tileOf(p.x), tz = tileOf(p.z); let best = null, bl = 0;
  for (const [dx, dz] of DIRS) { let k = 0; while (k < 9 && isFloor(L, tx + dx * (k + 1), tz + dz * (k + 1))) k++; if (k > bl) { bl = k; best = { x: tx + dx * Math.min(k, 7), z: tz + dz * Math.min(k, 7) }; } }
  return best && bl >= 3 ? best : { x: tx, z: tz };
}

/** surcoût sur les routes déjà empruntées par les autres ennemis => chacun prend un chemin différent (flanquement) */
function routeAvoid(L, me) {
  const m = new Map();
  for (const o of L.bots) {
    if (o === me || o.state === S.KO || o.state === S.DORMANT || !o.path || o.pi >= o.path.length) continue;
    for (let i = o.pi; i < Math.min(o.path.length, o.pi + 14); i++) { const c = o.path[i], k = c.z * L.w + c.x; m.set(k, (m.get(k) || 0) + 4); }
  }
  return m;
}

// ------------------------------------------------------------------------------------------------ création
export function makeBots(G, keys, spawns) {
  return keys.map((key, i) => {
    const sp = spawns[i % spawns.length], def = ENEMIES[key];
    return {
      id: i, key, def, role: def.role, x: sp.x * T, z: sp.z * T, state: S.DORMANT, frozen: 0, speed: 0, heading: 0, blind: 0,
      path: [], pi: 0, pathT: 0, goal: null, target: null, targetPid: null, stateT: 0, stunT: 0, stunImmune: 0, koHp: Math.round(def.size * 3) + 1, koT: 0,
      hitCd: 0, lastSeen: null, lostT: 0, hearCd: 0, radioCd: 0, chaseCd: 0, crumbT: -999, dirx: 0, dirz: 0, spawn: sp, firstWake: rand(2, 12) + i * 2.5,
      orderCd: 0, chaseT: 0, reactT: 0, flank: false, searched: new Map(), extrap: false, grudge: null, stuckT: 0, px: 0, pz: 0, pTime: 0, patrolN: 0,
    };
  });
}

function setState(b, st, t = 0) { b.state = st; b.stateT = t; }

function goTo(L, b, tx, tz, flank = false) {  // (re)calcule le chemin vers la case (tx,tz)
  b.goal = { x: tx, z: tz };
  b.path = findPath(L, tileOf(b.x), tileOf(b.z), tx, tz, flank ? routeAvoid(L, b) : null);
  b.pi = b.path.length > 1 ? 1 : b.path.length; b.pathT = 0.45;
}

function follow(L, b, speed, dt) {  // avance le long du chemin ; retourne true si arrivé
  let left = speed * dt, moved = 0;
  while (left > 1e-4 && b.pi < b.path.length) {
    const p = b.path[b.pi], px = p.x * T, pz = p.z * T, d = dist(b.x, b.z, px, pz);
    if (d <= left) { b.x = px; b.z = pz; left -= d; moved += d; b.pi++; }
    else { const k = left / d; b.heading = Math.atan2(pz - b.z, px - b.x); b.x += (px - b.x) * k; b.z += (pz - b.z) * k; moved += left; left = 0; }
  }
  b.speed = moved / Math.max(dt, 1e-3);
  return b.pi >= b.path.length;
}

// ------------------------------------------------------------------------------------------------ actions publiques
export function stunBot(G, b, kind, by, dur) {
  if (b.state === S.KO || b.state === S.DORMANT) { if (b.state === S.DORMANT) wake(G, b); else return; }
  if (b.stunImmune > 0 && kind === 'flash') return;
  if (by != null) dur += G.stunBonus || 0;                      // amélioration « Kit anti-monstres »
  b.stunT = Math.max(b.stunT, dur); b.stunImmune = dur + 1.5; b.blind = 0; b.speed = 0;
  G.ev({ e: 'stun', id: b.id, kind, by: by ?? null });
  if (by != null) { b.targetPid = by; b.grudge = { pid: by, until: G.L.t + 30 }; const p = G.players.get(by); if (p) b.lastSeen = { x: p.x, z: p.z }; }
  G.onStun && G.onStun(b, kind, by);
}

export function koBot(G, b, by) {
  b.state = S.KO; b.koT = 14; b.stunT = 0; b.frozen = 0; b.speed = 0; b.blind = 0; b.path = [];
  if (by != null) b.grudge = { pid: by, until: G.L.t + 60 };
  const bounty = ECONOMY.koBounty(G.levelNo); G.ev({ e: 'ko', id: b.id, by, bounty });
  G.onKo && G.onKo(b, by, bounty);
}

export function wake(G, b) {
  if (b.state !== S.DORMANT) return;
  b.x = b.spawn.x * T; b.z = b.spawn.z * T; setState(b, S.PATROL); b.pathT = 0;
}

/** un bruit à (x,z) : les ennemis qui n'ont pas déjà une cible viennent voir */
export function alertAt(G, x, z, byBot = null, strong = false) {
  for (const b of G.L.bots) {
    if (b === byBot || b.state === S.KO || b.state === S.DORMANT) { if (b.state === S.DORMANT && strong) wake(G, b); else continue; }
    if (b.state === S.CHASE || b.state === S.WINDUP || b.state === S.CHARGE || b.stunT > 0) continue;
    b.target = { x, z }; setState(b, S.INVEST, 12); b.path = []; b.pathT = 0; b.flank = true;
  }
}

/** ordre radio : chaque rôle reçoit une mission différente à partir du dernier contact avec un joueur */
function assignOrder(G, b, ct) {
  const L = G.L, ctx = tileOf(ct.x), ctz = tileOf(ct.z), p = G.players.get(ct.pid); let g = null;
  switch (b.role) {
    case 'interceptor': g = corridorAhead(L, ctx, ctz, ct.vx, ct.vz, Math.round(rand(5, 8))); break;      // se place devant toi
    case 'stalker': g = p ? behindTile(L, p) : null; break;                                                // arrive par derrière
    case 'sprinter': g = p ? lineTile(L, p) : null; break;                                                 // cherche un long couloir droit
    case 'tracker': b.crumbT = L.t - 20; setState(b, S.TRACK, 30); b.orderCd = 6; return;
    case 'guardian': g = nearestFloor(L, ctx, ctz); break;
    default: g = nearestFloor(L, ctx, ctz);
  }
  g = g || nearestFloor(L, ctx, ctz); if (!g) return;
  b.target = { x: g.x * T, z: g.z * T }; b.targetPid = ct.pid; b.flank = true; setState(b, S.INVEST, 16); b.pathT = 0; b.orderCd = 6;
}

function chooseSearchGoal(L, b) {
  const ref = b.lastSeen || { x: b.x, z: b.z }, rx = tileOf(ref.x), rz = tileOf(ref.z);
  if (!b.extrap && b.lastSeenV) { b.extrap = true; const t = corridorAhead(L, rx, rz, b.lastSeenV.x, b.lastSeenV.z, 5); if (t) return t; }   // d'abord : là où il fuyait
  let best = null, bs = -1e9;
  for (let i = 0; i < 14; i++) {
    const c = L.floorTiles[Math.floor(Math.random() * L.floorTiles.length)], d = Math.hypot(c.x - rx, c.z - rz); if (d > 10) continue;
    const seenAt = b.searched.get(c.z * L.w + c.x) ?? -999, fresh = Math.min(30, L.t - seenAt);
    const walls = DIRS.filter(([dx, dz]) => !isFloor(L, c.x + dx, c.z + dz)).length;
    const sc = fresh * 0.5 + (walls >= 3 ? 6 : 0) - d * 0.4 + Math.random() * 2;           // culs-de-sac et zones pas visitées d'abord
    if (sc > bs) { bs = sc; best = c; }
  }
  return best || randomFloorNear(L, rx, rz, 8);
}

// ------------------------------------------------------------------------------------------------ mise à jour
export function updateBots(G, dt) {
  const L = G.L, diff = G.diff, alive = [...G.players.values()].filter(p => p.inLevel && p.alive);
  const press = Math.min(1, L.t / 480); L.pressure = press;                                   // la tension monte avec le temps
  const spd = diff.botSpeed * (1 + 0.025 * (G.levelNo - 1)) * (G.settings.mode === 'chaos' ? 1.05 : 1) * (1 + 0.10 * press) * (L.exitOpen ? 1.06 : 1);
  const carriers = alive.filter(p => p.carry >= 0);

  for (const b of L.bots) {
    b.hitCd = Math.max(0, b.hitCd - dt); b.hearCd = Math.max(0, b.hearCd - dt); b.radioCd = Math.max(0, b.radioCd - dt); b.chaseCd = Math.max(0, b.chaseCd - dt); b.stunImmune = Math.max(0, b.stunImmune - dt);
    b.orderCd = Math.max(0, b.orderCd - dt); b.pathT -= dt;
    if (b.grudge && b.grudge.until < L.t) b.grudge = null;

    if (b.state === S.DORMANT) { if (L.alarm || L.t > b.firstWake + 22) wake(G, b); else continue; }
    if (b.state === S.KO) { b.koT -= dt; b.speed = 0; if (b.koT <= 0) { b.koHp = Math.round(b.def.size * 3) + 1; setState(b, S.SEARCH, 6); b.lastSeen = b.lastSeen || { x: b.x, z: b.z }; } continue; }
    if (!alive.length) { b.speed = 0; continue; }

    // ----- perception : cône de vision (vue circulaire à courte portée), lampe allumée = visible de plus loin
    const omni = b.state === S.CHASE || b.state === S.WINDUP || b.state === S.CHARGE || b.state === S.TIRED || b.state === S.RECOVER;
    const sightR = (b.role === 'guardian' ? 20 : 17) * (1 + 0.15 * press), hx = Math.cos(b.heading), hz = Math.sin(b.heading);
    let seen = null, sbest = -1e9;
    for (const p of alive) {
      const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), r = (p.f ? sightR + 6 : sightR) * (p.c ? 0.7 : 1);
      if (d >= r) continue;
      if (d > 6 && !omni && (hx * dx + hz * dz) / d < 0.25) continue;                          // dans son dos : il ne te voit pas
      if (!hasLOS(L, b.x, b.z, p.x, p.z)) continue;
      // choix de cible : le plus proche, mais on préfère le porteur de butin, le blessé, l'isolé, celui qui nous a fait mal
      let sc = -d;
      if (p.carry >= 0) sc += 6; if (p.hp < 40) sc += 4;
      if (b.grudge && b.grudge.pid === p.id) sc += 8; if (b.targetPid === p.id) sc += 3;
      if (alive.length > 1 && !alive.some(o => o !== p && dist(o.x, o.z, p.x, p.z) < 14)) sc += 3;
      if (sc > sbest) { sbest = sc; seen = p; }
    }
    const sd = seen ? dist(b.x, b.z, seen.x, seen.z) : 1e9;

    // lampe braquée sur l'ennemi => aveuglement puis étourdissement
    let lit = false;
    for (const p of alive) {
      if (!p.f) continue; const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (d < 14 && (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d > 0.94 && hasLOS(L, p.x, p.z, b.x, b.z)) { lit = true; b.blind = Math.min(1, b.blind + dt * 0.75); b.flashBy = p.id; break; }
    }
    if (!lit) b.blind = Math.max(0, b.blind - dt * 0.9);
    if (b.blind >= 1 && b.stunT <= 0) stunBot(G, b, 'flash', b.flashBy, 2.4);

    // ----- étourdi / figé
    if (b.stunT > 0) { b.stunT -= dt; b.frozen = 1; b.speed = 0; if (b.stunT <= 0) { b.frozen = 0; if (b.state !== S.TIRED) setState(b, S.RECOVER, 0.6); } continue; }
    b.frozen = 0;

    // ----- rôdeur : ne bouge que si personne ne le regarde
    if (b.role === 'stalker') {
      const watched = alive.some(p => { const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1; return d < 26 && (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d > 0.5 && hasLOS(L, p.x, p.z, b.x, b.z); });
      if (watched && b.state !== S.PATROL) { b.frozen = 1; b.speed = 0; continue; }
    }

    // ----- ouïe
    if (b.hearCd <= 0 && b.state !== S.CHASE && b.state !== S.WINDUP && b.state !== S.CHARGE && b.state !== S.TIRED) {
      const hear = (b.role === 'guardian' ? 1.6 : b.role === 'stalker' ? 0.8 : 1) * diff.alarm * (1 + 0.2 * press);
      for (const n of G.noises) {
        const d = dist(b.x, b.z, n.x, n.z), r = n.r * hear * (hasLOS(L, b.x, b.z, n.x, n.z) ? 1 : 0.65);
        if (d <= r) { b.target = { x: n.x, z: n.z }; b.targetPid = n.pid; b.hearCd = 1.2; b.pathT = 0; b.flank = false; if (b.role === 'tracker') { b.crumbT = L.t - 25; setState(b, S.TRACK, 30); } else setState(b, S.INVEST, 10); break; }
      }
    }
    // enceintes leurres : les malins (chasseur, pisteur) ne se laissent pas toujours avoir
    if ([S.PATROL, S.INVEST, S.SEARCH].includes(b.state)) for (const d of L.decoys) if (d.until > L.t && dist(b.x, b.z, d.x, d.z) < 50 && !(b.target && b.target.decoy === d.id)) { if ((b.role === 'hunter' || b.role === 'tracker') && Math.random() < 0.35) continue; b.target = { x: d.x, z: d.z, decoy: d.id }; b.flank = false; setState(b, S.INVEST, 14); b.pathT = 0; break; }

    // ----- repérage d'un joueur
    if (seen) {
      b.lastSeenV = { x: seen.vx || 0, z: seen.vz || 0 };
      if (![S.CHASE, S.WINDUP, S.CHARGE, S.TIRED, S.RECOVER].includes(b.state)) {
        b.targetPid = seen.id; b.lastSeen = { x: seen.x, z: seen.z }; b.lostT = 0; b.extrap = false;
        if (b.role === 'sprinter' && sd < 20 && sd > 4.5) { setState(b, S.WINDUP, 1.0); G.ev({ e: 'bot', id: b.id, kind: 'windup', pid: seen.id }); b.dirx = seen.x; b.dirz = seen.z; b.speed = 0; continue; }
        setState(b, S.CHASE, 0); b.flank = false; b.chaseT = 0; b.reactT = 0.55;      // il te repère : un instant de grognement (temps de réaction du joueur)
        if (b.chaseCd <= 0) { G.ev({ e: 'bot', id: b.id, kind: 'chase', pid: seen.id }); b.chaseCd = 8; }
        if (b.role === 'guardian' && b.radioCd <= 0) { b.radioCd = 18; G.ev({ e: 'bot', id: b.id, kind: 'radio', pid: seen.id }); alertAt(G, seen.x, seen.z, b, true); }
      }
      L.contact = { x: seen.x, z: seen.z, vx: seen.vx || 0, vz: seen.vz || 0, t: L.t, pid: seen.id, by: b.id };   // tout le monde est au courant
    }
    // ----- ordres de la meute : les autres ennemis proches se déploient selon leur rôle
    const ct = L.contact;
    if (ct && L.t - ct.t < 1.5 && ct.by !== b.id && b.orderCd <= 0 && [S.PATROL, S.INVEST, S.SEARCH, S.TRACK].includes(b.state)) {
      const d = dist(b.x, b.z, ct.x, ct.z), reach = b.role === 'guardian' ? 30 : 58;
      if (d < reach) assignOrder(G, b, ct);
    }

    const mult = spd, base = b.def.speed * mult;
    switch (b.state) {
      case S.PATROL: {
        if (b.pi >= b.path.length || b.pathT <= -6) {
          let c; b.patrolN++;
          const nearP = 0.45 + 0.35 * press;
          if (L.exitOpen && ['guardian', 'interceptor', 'hunter'].includes(b.role)) c = randomFloorNear(L, L.exitApproach.x, L.exitApproach.z, 6);                 // ils se postent près de la sortie
          else if (b.role === 'guardian') { const idle = L.levers.filter(l => !l.active); const lv = idle.length ? idle[Math.floor(Math.random() * idle.length)] : null; c = lv ? randomFloorNear(L, lv.x, lv.z, 5) : (b.patrolN % 2 ? randomFloorNear(L, L.start.x, L.start.z, 9) : randomFloorNear(L, tileOf(b.x), tileOf(b.z), 24)); }
          else if (carriers.length && (b.role === 'hunter' || b.role === 'interceptor') && Math.random() < 0.55) c = randomFloorNear(L, L.start.x, L.start.z, 10);       // quelqu'un porte du butin : on rôde autour du camion
          else if (Math.random() < nearP) { const pl = alive[Math.floor(Math.random() * alive.length)]; c = randomFloorNear(L, tileOf(pl.x), tileOf(pl.z), 9); }   // la pression monte : on rôde près des joueurs
          else c = randomFloorNear(L, tileOf(b.x), tileOf(b.z), 26);
          goTo(L, b, c.x, c.z);
        }
        follow(L, b, base * 0.5, dt); break;
      }
      case S.INVEST: {
        b.stateT -= dt;
        if (b.pathT <= 0 && b.target) { const tt = nearestFloor(L, tileOf(b.target.x), tileOf(b.target.z)); if (tt) goTo(L, b, tt.x, tt.z, b.flank); }
        const arrived = follow(L, b, base * (b.flank ? 0.85 : 0.72), dt);
        if (arrived || b.stateT <= 0) { b.lastSeen = b.target || { x: b.x, z: b.z }; b.extrap = !b.flank; setState(b, S.SEARCH, 5); b.path = []; b.flank = false; }
        break;
      }
      case S.TRACK: {   // le pisteur suit les pas laissés par les joueurs
        b.stateT -= dt;
        const crumb = L.crumbs.find(c => c.t > b.crumbT && L.t - c.t < 50);
        if (!crumb) { setState(b, S.PATROL); break; }
        if (b.pathT <= 0) { const tt = nearestFloor(L, tileOf(crumb.x), tileOf(crumb.z)); if (tt) goTo(L, b, tt.x, tt.z); }
        follow(L, b, base * 0.95, dt);
        if (dist(b.x, b.z, crumb.x, crumb.z) < 1.8) b.crumbT = crumb.t;
        if (b.stateT <= 0) setState(b, S.PATROL);
        break;
      }
      case S.CHASE: {
        let tgt = b.targetPid != null ? G.players.get(b.targetPid) : null; if (!tgt || !tgt.alive || !tgt.inLevel) tgt = seen || alive[0];
        if (seen) { b.lostT = 0; tgt = seen; b.targetPid = seen.id; b.lastSeen = { x: seen.x, z: seen.z }; b.extrap = false; } else b.lostT += dt;
        const patience = 6 + (tgt && tgt.carry >= 0 ? 3 : 0) + 2 * press;
        if (b.role !== 'tracker' && b.lostT > patience) { setState(b, S.SEARCH, 8); b.path = []; break; }
        if (b.role === 'tracker' && b.lostT > 3) { b.crumbT = L.t - 20; setState(b, S.TRACK, 40); break; }
        let gx = tgt.x, gz = tgt.z;
        if (seen && (b.role === 'interceptor' || (b.role === 'hunter' && sd > 9))) {   // anticipe : se place sur la route du joueur, pas derrière lui
          const spdP = Math.hypot(tgt.vx || 0, tgt.vz || 0);
          if (spdP > 2.5) { const k = Math.max(1, Math.min(b.role === 'interceptor' ? 6 : 3, Math.round(sd / T * 0.6))); const a = corridorAhead(L, tileOf(tgt.x), tileOf(tgt.z), tgt.vx, tgt.vz, k); gx = a.x * T; gz = a.z * T; }
        }
        if (!seen && b.lastSeen) { gx = b.lastSeen.x; gz = b.lastSeen.z; }
        if (b.pathT <= 0) { const tt = nearestFloor(L, tileOf(gx), tileOf(gz)); if (tt) goTo(L, b, tt.x, tt.z, L.bots.some(o => o !== b && o.state === S.CHASE)); }     // plusieurs chasseurs : routes différentes
        b.chaseT += dt;
        if (b.reactT > 0) { b.reactT -= dt; b.speed = 0; b.heading = Math.atan2(tgt.z - b.z, tgt.x - b.x); break; }      // grognement : il ne bouge pas encore
        const arrived = follow(L, b, base * (0.65 + 0.35 * Math.min(1, b.chaseT / 1.4)), dt);                              // puis accélère progressivement
        if (!seen && arrived) { b.extrap = false; setState(b, S.SEARCH, 8); b.path = []; break; }       // piste perdue : on fouille dans la direction de fuite
        // contact
        for (const p of alive) if (b.hitCd <= 0 && dist(b.x, b.z, p.x, p.z) < 1.25) { G.hurt(p, b); b.hitCd = 1.5; setState(b, S.RECOVER, 0.9); b.path = []; break; }
        break;
      }
      case S.SEARCH: {
        b.stateT -= dt;
        b.searched.set(tileOf(b.z) * L.w + tileOf(b.x), L.t);
        if (b.pi >= b.path.length || b.pathT <= -4) { const c = chooseSearchGoal(L, b); goTo(L, b, c.x, c.z); }
        follow(L, b, base * 0.66, dt);
        if (b.stateT <= 0) { setState(b, S.PATROL); b.path = []; }
        break;
      }
      case S.RECOVER: {
        b.stateT -= dt; b.speed = 0;
        if (b.stateT <= 0) { if (seen) { b.targetPid = seen.id; setState(b, S.CHASE); } else setState(b, S.SEARCH, 6); }
        break;
      }
      case S.WINDUP: {
        b.stateT -= dt; b.speed = 0; b.heading = Math.atan2(b.dirz - b.z, b.dirx - b.x);
        if (seen) { b.dirx = seen.x; b.dirz = seen.z; }
        if (b.stateT <= 0) { const dx = b.dirx - b.x, dz = b.dirz - b.z, d = Math.hypot(dx, dz) || 1; b.dirx = dx / d; b.dirz = dz / d; setState(b, S.CHARGE, 2.0); b.missPid = null; G.ev({ e: 'bot', id: b.id, kind: 'charge' }); }
        break;
      }
      case S.CHARGE: {
        b.stateT -= dt; const sp = base * 1.9, nx = b.x + b.dirx * sp * dt, nz = b.z + b.dirz * sp * dt;
        b.heading = Math.atan2(b.dirz, b.dirx); b.speed = sp;
        const missed = () => { if (b.missPid != null && G.onChargeMiss) G.onChargeMiss(b, b.missPid); b.missPid = null; };   // « Toréador » : il t'a frôlé sans te toucher
        if (blocksSight(L, tileOf(nx + b.dirx * 0.9), tileOf(nz + b.dirz * 0.9))) { G.ev({ e: 'bonk', id: b.id }); setState(b, S.TIRED, 4); b.speed = 0; missed(); break; }
        if (L.grid[tileOf(nz)] && L.grid[tileOf(nz)][tileOf(nx)] === 2) { G.ev({ e: 'bonk', id: b.id }); setState(b, S.TIRED, 4); b.speed = 0; missed(); break; }
        b.x = nx; b.z = nz;
        for (const p of alive) { const dd = dist(b.x, b.z, p.x, p.z); if (dd >= 1.35 && dd < 2.6) b.missPid = p.id; }
        for (const p of alive) if (b.hitCd <= 0 && dist(b.x, b.z, p.x, p.z) < 1.35) { G.hurt(p, b); b.hitCd = 1.5; setState(b, S.TIRED, 3.5); b.speed = 0; b.missPid = null; break; }
        if (b.stateT <= 0 && b.state === S.CHARGE) { setState(b, S.TIRED, 3.5); b.speed = 0; missed(); }
        break;
      }
      case S.TIRED: {
        b.stateT -= dt; b.speed = 0;
        if (b.stateT <= 0) { if (seen) { b.targetPid = seen.id; setState(b, S.CHASE); } else setState(b, S.SEARCH, 6); }
        break;
      }
    }

    // ----- anti-blocage : si l'ennemi n'avance plus alors qu'il devrait, on recalcule une route
    if ([S.PATROL, S.INVEST, S.TRACK, S.CHASE, S.SEARCH].includes(b.state)) {
      b.pTime += dt;
      if (b.pTime >= 1.2) { if (dist(b.x, b.z, b.px, b.pz) < 0.5 && b.pi < b.path.length) { b.path = []; b.pi = 0; b.pathT = 0; b.stuckT++; } b.px = b.x; b.pz = b.z; b.pTime = 0; }
    }
  }

  // ----- séparation : les ennemis ne se superposent pas (sinon la meute n'a aucun sens)
  const act = L.bots.filter(b => b.state !== S.KO && b.state !== S.DORMANT);
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
    const a = act[i], c = act[j], dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 1.7) {
      const push = (1.7 - d) * 0.25, ux = dx / d * push, uz = dz / d * push;
      if (isFloor(L, tileOf(a.x - ux), tileOf(a.z - uz)) && a.state !== S.CHARGE) { a.x -= ux; a.z -= uz; }
      if (isFloor(L, tileOf(c.x + ux), tileOf(c.z + uz)) && c.state !== S.CHARGE) { c.x += ux; c.z += uz; }
    }
  }
}
