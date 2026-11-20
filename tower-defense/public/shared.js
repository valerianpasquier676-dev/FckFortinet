'use strict';
// Code partagé serveur + client : constantes, relief déterministe, stats des unités, mouvement des joueurs.
// Le client utilise exactement les mêmes fonctions pour prédire son propre déplacement.
(function (root) {
  const T = {};
  T.PORT = 3939;
  T.TICK = 30;                    // Hz de simulation serveur
  T.MAX_PLAYERS = 8;

  // ------------------------------------------------------------ Forteresse
  T.WALL_R = 34;                  // rayon du rempart (m)
  T.WALL_N = 24;                  // nombre de tronçons
  T.WALL_HALF = 2.3;              // demi-épaisseur
  T.WALL_H = 8;                   // hauteur du chemin de ronde
  T.GATE_EVERY = 6;               // une porte tous les 6 tronçons (4 portes)
  T.GATE_HALF = 2.7;              // demi-largeur de passage d'une porte
  T.KEEP_R = 8.5;                 // rayon du donjon
  T.KEEP_H = 36;
  T.WORLD_R = 195;                // limite jouable
  T.SPAWN_R = 172;                // rayon d'apparition des ennemis
  T.SEG_A = Math.PI * 2 / T.WALL_N;
  T.isGate = i => i % T.GATE_EVERY === 0;
  T.segCenter = i => i * T.SEG_A;
  T.segOf = (x, z) => {
    let a = Math.atan2(z, x); if (a < 0) a += Math.PI * 2;
    return Math.round(a / T.SEG_A) % T.WALL_N;
  };
  // obstacles circulaires dans la cour (bâtiments, puits…) : [x, z, rayon]
  T.COLLIDERS = [
    [-17, -17, 4.6], [17, -17, 4.2], [-16.3, 16.3, 4.4], [16.3, 16.3, 3.8], [0, 20.5, 1.7],
  ];
  // physique verticale
  T.GRAV = 24; T.JUMP_V = 8.4; T.STEP = 0.75;
  // 8 escaliers radiaux qui montent de la cour au chemin de ronde (angles 22,5° + 45°·k)
  T.RAMP_R0 = 15.5; T.RAMP_R1 = T.WALL_R - T.WALL_HALF; T.RAMP_HALF = 1.7; T.RAMP_STEPS = 16;
  T.RAMP_ANGLES = []; for (let k = 0; k < 8; k++) T.RAMP_ANGLES.push((22.5 + 45 * k) * Math.PI / 180);
  // engins de siège sur le rempart : catapultes et balistes que n'importe quel joueur peut servir (touche R)
  T.ENGINES = [];
  for (let k = 0; k < 4; k++) {
    for (const [kind, deg] of [['cata', 52.5], ['balist', 59.5]]) {
      const a = (deg + 90 * k) * Math.PI / 180, r = T.WALL_R - 0.4;
      T.ENGINES.push({ k: kind, x: Math.cos(a) * r, z: Math.sin(a) * r, y: T.WALL_H, a, rot: Math.PI / 2 - a });
    }
  }

  // ------------------------------------------------------------ Maths
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  const approach = (v, t, s) => (v < t ? Math.min(t, v + s) : Math.max(t, v - s));
  T.clamp = clamp; T.smooth = smooth; T.angDiff = angDiff; T.approach = approach;

  // ------------------------------------------------------------ Relief
  function hash(ix, iz) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1013) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function vnoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, z, o) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < o; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
    return s;
  }
  T.hash = hash; T.vnoise = vnoise; T.fbm = fbm;
  T.terrainHeight = function (x, z) {
    const r = Math.hypot(x, z);
    if (r < 46) return 0;
    const flat = smooth(46, 120, r);
    const hills = (fbm(x * 0.011 + 7, z * 0.011 - 3, 4) - 0.45) * 34 + (fbm(x * 0.05, z * 0.05, 2) - 0.5) * 3.2;
    const mount = smooth(215, 330, r) * (26 + fbm(x * 0.02 + 40, z * 0.02, 4) * 70);
    // légère cuvette autour des portes pour les "chemins"
    return hills * flat + mount + Math.sin(r * 0.05) * 0.0;
  };

  // ------------------------------------------------------------ Unités (stats serveur + info affichage client)
  // team 0 = ennemi, 1 = allié
  T.UNITS = {
    gob:    { i: 0,  n: 'Squelette',        team: 0, hp: 45,   spd: 6.0,  dmg: 7,   rng: 1.7, cd: 0.9,  r: 0.45, h: 1.3, gold: 6,   cost: 1,   sm: 0.2,  agg: 13 },
    orc:    { i: 1,  n: 'Squelette guerrier',          team: 0, hp: 170,  spd: 4.2,  dmg: 20,  rng: 2.1, cd: 1.25, r: 0.75, h: 2.0, gold: 14,  cost: 3,   sm: 0.3,  agg: 13 },
    oarch:  { i: 2,  n: 'Squelette archer',   team: 0, hp: 60,   spd: 4.4,  dmg: 11,  rng: 26,  cd: 1.9,  r: 0.55, h: 1.7, gold: 12,  cost: 3,   sm: 0.12, agg: 28, ranged: 1 },
    cav:    { i: 3,  n: 'Cavalier squelette', team: 0, hp: 260,  spd: 10.5, dmg: 30,  rng: 2.6, cd: 1.1,  r: 1.0,  h: 2.5, gold: 30,  cost: 6,   sm: 0.25, agg: 26 },
    ram:    { i: 4,  n: 'Bélier',         team: 0, hp: 800,  spd: 2.5,  dmg: 150, rng: 3.4, cd: 2.2,  r: 2.0,  h: 3.0, gold: 70,  cost: 12,  sm: 1.0,  agg: 0, siege: 1 },
    chief:  { i: 5,  n: 'Seigneur squelette', team: 0, hp: 2400, spd: 3.8,  dmg: 60,  rng: 3.6, cd: 1.6,  r: 1.5,  h: 4.2, gold: 260, cost: 40,  sm: 0.6,  agg: 22, aoe: 4.5, boss: 1 },
    giant:  { i: 6,  n: "Colosse d'os",          team: 0, hp: 8000, spd: 2.7,  dmg: 140, rng: 5.2, cd: 3.0,  r: 3.0,  h: 9.0, gold: 650, cost: 100, sm: 0.7,  agg: 22, aoe: 8, boss: 1 },
    sold:   { i: 7,  n: 'Soldat',         team: 1, hp: 150,  spd: 5.6,  dmg: 17,  rng: 2.1, cd: 0.8,  r: 0.6,  h: 1.9, gold: 0, cost: 30,  pop: 1, scd: 2.5, agg: 34 },
    sarch:  { i: 8,  n: 'Archer allié',   team: 1, hp: 70,   spd: 0,    dmg: 13,  rng: 44,  cd: 1.1,  r: 0.5,  h: 1.8, gold: 0, cost: 45,  pop: 1, scd: 3, agg: 44, ranged: 1 },
    knight: { i: 9,  n: 'Chevalier',      team: 1, hp: 520,  spd: 9.0,  dmg: 44,  rng: 2.9, cd: 1.0,  r: 1.0,  h: 2.6, gold: 0, cost: 110, pop: 2, scd: 7, agg: 48 },
  };
  T.UNIT_LIST = Object.keys(T.UNITS);
  T.SUMMONS = ['sold', 'sarch', 'knight'];

  // ------------------------------------------------------------ Rôles / armes (touches 1-5)
  T.ROLES = [
    { k: 'archer', n: 'Archer',     ic: '🏹', spd: 6.5,  cd: 0.62, dmg: 34,  desc: 'Arbalète : monte sur les remparts (escaliers) pour tirer de haut' },
    { k: 'sword',  n: 'Escrimeur',  ic: '⚔️', spd: 7.6,  cd: 0.5,  dmg: 40,  desc: 'Corps à corps dans la cour et dehors' },
    { k: 'horse',  n: 'Cavalier',   ic: '🐎', spd: 16.5, cd: 0.6,  dmg: 55,  desc: 'Charge au galop, piétine les ennemis' },
    { k: 'cata',   n: 'Artilleur',  ic: '💣', spd: 4.2,  cd: 3.2,  dmg: 170, desc: 'Catapulte : tir parabolique en zone' },
    { k: 'balist', n: 'Baliste',    ic: '🎯', spd: 5.5,  cd: 1.7, dmg: 115, desc: 'Carreau perforant (à débloquer en boutique)' },
  ];
  T.SPECIALS = ['Volée', 'Tourbillon', 'Galop', 'Boulet infernal', 'Salve'];
  T.SPECIAL_CD = [9, 7, 11, 14, 10];

  T.UPGRADES = [
    { k: 'dmg',    n: 'Dégâts',               d: '+15 % de dégâts à toutes tes armes', max: 8, base: 70,  mul: 1.42 },
    { k: 'rate',   n: 'Cadence',              d: '+10 % de cadence de tir/frappe',    max: 6, base: 90,  mul: 1.5 },
    { k: 'hp',     n: 'Armure',               d: '+25 PV max pour toi',               max: 6, base: 60,  mul: 1.4 },
    { k: 'fire',   n: 'Flèches enflammées',   d: 'Tes flèches explosent (zone)',      max: 1, base: 300, mul: 1 },
    { k: 'balist', n: 'Baliste (arme 5)',     d: 'Débloque la baliste perforante',    max: 1, base: 350, mul: 1 },
    { k: 'cata',   n: 'Catapulte lourde',     d: '+0,8 m de zone, +12 % dégâts',      max: 5, base: 140, mul: 1.5 },
    { k: 'horse',  n: 'Étalon de guerre',     d: 'Plus rapide, piétinement renforcé', max: 5, base: 100, mul: 1.45 },
    { k: 'walls',  team: 1, n: 'Murailles',    d: '+25 % PV des remparts (équipe)',    max: 6, base: 200, mul: 1.5 },
    { k: 'keep',   team: 1, n: 'Donjon',       d: '+20 % PV du donjon (équipe)',       max: 5, base: 250, mul: 1.5 },
    { k: 'pop',    team: 1, n: 'Casernes',     d: '+4 population max (équipe)',        max: 5, base: 160, mul: 1.45 },
    { k: 'rep',    n: 'Réparer les murs',     d: 'Remparts remis à 60 % minimum',     max: 99, base: 120, mul: 1, once: 1 },
    { k: 'kheal',  n: 'Soigner le donjon',    d: '+1500 PV au donjon',                max: 99, base: 220, mul: 1, once: 1 },
  ];
  T.upCost = (u, lvl) => Math.round(u.base * Math.pow(u.mul, lvl));

  T.DIFFS = {
    easy:      { n: 'Facile',     hp: 0.75, cnt: 0.75, dmg: 0.7,  gold: 1.25 },
    normal:    { n: 'Normal',     hp: 1,    cnt: 1,    dmg: 1,    gold: 1 },
    hard:      { n: 'Difficile',  hp: 1.3,  cnt: 1.3,  dmg: 1.25, gold: 0.9 },
    nightmare: { n: 'Cauchemar',  hp: 1.7,  cnt: 1.7,  dmg: 1.6,  gold: 0.8 },
  };

  // Projectiles : g = gravité, r = rayon de collision
  T.PROJ = [
    { n: 'arrow',  g: 12, r: 0.35 },   // 0 flèche joueur / allié
    { n: 'farrow', g: 12, r: 0.35 },   // 1 flèche enflammée
    { n: 'bolt',   g: 4,  r: 0.5 },    // 2 carreau de baliste
    { n: 'boulder', g: 24, r: 1 },     // 3 boulet de catapulte
    { n: 'earrow', g: 12, r: 0.35 },   // 4 flèche ennemie
    { n: 'meteor', g: 0,  r: 1 },      // 5 météore (ultime)
  ];

  // Vitesse initiale d'un tir en cloche qui atteint la cible en un temps fixé selon la distance
  T.lob = function (fx, fy, fz, tx, ty, tz, g) {
    const dx = tx - fx, dz = tz - fz, d = Math.hypot(dx, dz);
    const t = clamp(0.9 + d / 55, 1.0, 3.0);
    return { vx: dx / t, vz: dz / t, vy: (ty - fy) / t + 0.5 * g * t, t };
  };
  // Direction d'un tir tendu (flèche) avec compensation de la chute
  T.aimShot = function (fx, fy, fz, tx, ty, tz, speed, g) {
    const dx = tx - fx, dy = ty - fy, dz = tz - fz, d = Math.hypot(dx, dy, dz) || 1;
    const t = d / speed;
    let vx = dx / t, vy = dy / t + 0.5 * g * t, vz = dz / t;
    const l = Math.hypot(vx, vy, vz) || 1, k = speed / l;
    return { vx: vx * k, vy: vy * k, vz: vz * k };
  };

  // ------------------------------------------------------------ Sol, escaliers, collisions (partagés client/serveur)
  // hauteur de la marche de l'escalier en (x,z), ou -1 si hors escalier
  T.rampHeight = function (x, z) {
    const r2 = x * x + z * z;
    if (r2 < 15 * 15 || r2 > (T.WALL_R) * (T.WALL_R)) return -1;
    for (const a of T.RAMP_ANGLES) {
      const u = x * Math.cos(a) + z * Math.sin(a), v = -x * Math.sin(a) + z * Math.cos(a);
      if (Math.abs(v) < T.RAMP_HALF && u >= T.RAMP_R0 && u <= T.RAMP_R1 + 0.01) {
        const d = (T.RAMP_R1 - T.RAMP_R0) / T.RAMP_STEPS, k = Math.min(T.RAMP_STEPS - 1, Math.floor((u - T.RAMP_R0) / d));
        return (k + 1) * (T.WALL_H / T.RAMP_STEPS);
      }
    }
    return -1;
  };
  // plus haute surface praticable sous (y + STEP) : relief, escalier, chemin de ronde
  T.floorAt = function (x, z, y, ctx) {
    const lim = y + T.STEP;
    let f = T.terrainHeight(x, z);
    const rh = T.rampHeight(x, z);
    if (rh >= 0 && rh <= lim && rh > f) f = rh;
    const r = Math.hypot(x, z);
    if (r > T.WALL_R - T.WALL_HALF && r < T.WALL_R + T.WALL_HALF - 0.55 && T.WALL_H <= lim && ctx.alive(T.segOf(x, z))) f = Math.max(f, T.WALL_H);
    return f;
  };
  // les escaliers sont des blocs pleins : on les contourne par les côtés (on n'y entre que par le bas)
  T.rampPush = function (p, rad, y) {
    const r2 = p.x * p.x + p.z * p.z;
    if (r2 < 14 * 14 || r2 > T.WALL_R * T.WALL_R) return;
    for (const a of T.RAMP_ANGLES) {
      const ca = Math.cos(a), sa = Math.sin(a), u = p.x * ca + p.z * sa, v = -p.x * sa + p.z * ca;
      if (Math.abs(v) < T.RAMP_HALF + rad && u > T.RAMP_R0 - rad && u < T.RAMP_R1 + 0.01) {
        const d = (T.RAMP_R1 - T.RAMP_R0) / T.RAMP_STEPS, k = Math.max(0, Math.min(T.RAMP_STEPS - 1, Math.floor((u - T.RAMP_R0) / d)));
        const h = (k + 1) * (T.WALL_H / T.RAMP_STEPS);
        if (u < T.RAMP_R0 || h > y + T.STEP + 0.05) {
          if (u >= T.RAMP_R0) { const vv = (v >= 0 ? 1 : -1) * (T.RAMP_HALF + rad + 0.02); p.x = u * ca - vv * sa; p.z = u * sa + vv * ca; }
        }
      }
    }
  };
  // collisions horizontales tenant compte de la hauteur du joueur
  T.collide = function (p, px, pz, ctx, rad) {
    const y = p.y || 0;
    let r = Math.hypot(p.x, p.z);
    const lo = T.WALL_R - T.WALL_HALF - rad, hi = T.WALL_R + T.WALL_HALF + rad;
    if (r > lo && r < hi) {
      const seg = T.segOf(p.x, p.z);
      let open = !ctx.alive(seg);
      if (!open && T.isGate(seg) && ctx.gate(seg)) {
        const a = T.segCenter(seg), lat = Math.abs(-Math.sin(a) * p.x + Math.cos(a) * p.z);
        open = lat < T.GATE_HALF - rad * 0.5;
      }
      if (!open) {
        if (y >= T.WALL_H - 0.45) {                      // sur le chemin de ronde : le parapet extérieur arrête, sauf si on saute par-dessus
          const outer = T.WALL_R + T.WALL_HALF - 0.62 + (y >= T.WALL_H + 0.9 ? rad + 1.2 : 0);
          if (r > outer) { p.x *= outer / r; p.z *= outer / r; r = outer; }
        } else {
          const pr = Math.hypot(px, pz), rr = pr < T.WALL_R ? lo : hi;
          if (r > 0.001) { p.x *= rr / r; p.z *= rr / r; }
          r = rr;
        }
      }
    }
    if (y < 14) {
      const kr = T.KEEP_R + rad;
      if (r < kr) { if (r > 0.001) { p.x *= kr / r; p.z *= kr / r; } else p.x = kr; }
    }
    if (y < 5) for (const c of T.COLLIDERS) {
      const dx = p.x - c[0], dz = p.z - c[1], d = Math.hypot(dx, dz), m = c[2] + rad;
      if (d < m) { if (d > 0.001) { p.x = c[0] + dx / d * m; p.z = c[1] + dz / d * m; } else p.x += m; }
    }
    if (!p.noRamp) T.rampPush(p, rad, y);
    r = Math.hypot(p.x, p.z);
    if (r > T.WORLD_R) { p.x *= T.WORLD_R / r; p.z *= T.WORLD_R / r; }
  };

  // ------------------------------------------------------------ Déplacement des joueurs (partagé client/serveur)
  // p : {x,y,z,rot,hs,vy,grounded,role}   inp : {mx,mz,jmp}   ctx : {alive(i), gate(i)}   mods : {spd}
  T.stepPlayer = function (p, inp, dt, ctx, mods) {
    const role = T.ROLES[p.role] || T.ROLES[0];
    let mx = inp.mx || 0, mz = inp.mz || 0;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const px = p.x, pz = p.z;
    const maxSpd = role.spd * (mods && mods.spd || 1) * (p.grounded === false ? 1.0 : 1);
    let vx, vz;
    if (role.k === 'horse') {
      if (ml > 0.1) {
        const want = Math.atan2(mx, mz), d = angDiff(want, p.rot);
        const turn = (2.6 + 1.6 * (1 - Math.min(1, (p.hs || 0) / maxSpd))) * dt;
        p.rot += clamp(d, -turn, turn);
        const align = Math.max(0.25, Math.cos(d));
        p.hs = approach(p.hs || 0, maxSpd * ml * align, 15 * dt);
      } else p.hs = approach(p.hs || 0, 0, 22 * dt);
      vx = Math.sin(p.rot) * p.hs; vz = Math.cos(p.rot) * p.hs;
    } else {
      const k = p.grounded === false ? 18 : 60;
      p.vx = approach(p.vx || 0, mx * maxSpd, k * dt); p.vz = approach(p.vz || 0, mz * maxSpd, k * dt);
      vx = p.vx; vz = p.vz;
      p.hs = Math.hypot(vx, vz);
    }
    p.x += vx * dt; p.z += vz * dt;
    // vertical
    const yPrev = p.y || 0, wasGrounded = p.grounded !== false;
    if (p.vy === undefined) p.vy = 0;
    if (inp.jmp && wasGrounded) { p.vy = T.JUMP_V * (role.k === 'horse' ? 1.1 : 1); p.grounded = false; }
    p.vy -= T.GRAV * dt;
    p.y = yPrev + p.vy * dt;
    T.collide(p, px, pz, ctx, 0.7);
    const f = T.floorAt(p.x, p.z, yPrev, ctx);
    p.landV = 0;
    if (p.y <= f) { if (!wasGrounded || p.vy < -4) p.landV = p.vy; p.y = f; p.vy = 0; p.grounded = true; }
    else if (wasGrounded && p.vy <= 0 && p.y - f <= 0.6 && yPrev - f <= 0.6) { p.y = f; p.vy = 0; p.grounded = true; }   // descente d'escalier
    else p.grounded = false;
  };

  // Vol (mode triche) : déplacement libre dans les airs, sans collision (sauf le sol)
  T.stepFly = function (p, inp, dt, mods) {
    const sp = 30 * (mods && mods.spd || 1);
    let mx = inp.mx || 0, mz = inp.mz || 0; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    p.vx = approach(p.vx || 0, mx * sp, 90 * dt); p.vz = approach(p.vz || 0, mz * sp, 90 * dt);
    p.x += p.vx * dt; p.z += p.vz * dt;
    p.y += (inp.fy || 0) * sp * 0.8 * dt;
    const r = Math.hypot(p.x, p.z); if (r > T.WORLD_R) { p.x *= T.WORLD_R / r; p.z *= T.WORLD_R / r; }
    p.y = clamp(p.y, T.terrainHeight(p.x, p.z) + 0.3, 160);
    p.vy = 0; p.grounded = false; p.hs = Math.hypot(p.vx, p.vz); p.landV = 0;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = T; else root.TD = T;
})(typeof self !== 'undefined' ? self : globalThis);
