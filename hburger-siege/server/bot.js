// IA des bots : perception (champ de vision + lignes de vue), navigation A*, combat, plantation / désamorçage
import { DT, PHASE, OPS, WEAPONS } from '../public/shared/defs.js';
import { look } from './game.js';

const DIFF = {
  easy: { react: 0.75, turn: 4.0, aim: 0.09, brave: 0.35 },
  normal: { react: 0.45, turn: 6.5, aim: 0.05, brave: 0.55 },
  hard: { react: 0.25, turn: 10, aim: 0.025, brave: 0.8 },
};
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function botInput(g, p) {
  const b = p.bot, D = DIFF[g.cfg.diff] || DIFF.normal, now = g.time;
  const rec = { s: 0, mx: 0, mz: 0, yaw: p.yaw, pitch: p.pitch, fl: 0, lag: 0 };
  const eyeY = g.eye(p);
  if (b.state === 'init') { b.state = 'go'; b.watchT = 0; b.strafeT = 0; b.strafeDir = 1; b.acq = 0; b.aimErr = [0, 0]; b.errT = 0; b.lastPos = [p.x, p.z]; b.stuckT = 0; b.hold = null; b.prepDone = false; b.reactT = 0; b.lastEnemy = null; }
  const fighting = g.phase === PHASE.ACTION;

  // ---------------------------------------------------------------- perception
  let target = null, bd = 1e9;
  const fwd = look(p.yaw, 0);
  if (g.phase === PHASE.ACTION || g.phase === PHASE.PREP) {
    for (const q of g.players.values()) {
      if (!q.alive || q.team === p.team || q.team === 'spec') continue;
      const dx = q.x - p.x, dz = q.z - p.z, dy = (q.y + 1.3) - eyeY, d = Math.hypot(dx, dz);
      if (d > 60 || Math.abs(dy) > 8) continue;
      const dot = (dx * fwd[0] + dz * fwd[2]) / (d || 1);
      if (d > 4 && dot < 0.35) continue; // champ de vision ~140°
      if (p.blind > 0.5) continue;
      if (g.segBlocked(p.x, eyeY, p.z, q.x, q.y + 1.4, q.z) && g.segBlocked(p.x, eyeY, p.z, q.x, q.y + 0.9, q.z)) continue;
      if (d < bd) { bd = d; target = q; }
    }
  }
  if (target) {
    if (b.lastTargetId !== target.id) { b.acq = 0; b.lastTargetId = target.id; }
    b.acq += DT; b.lastEnemy = { x: target.x, y: target.y, z: target.z, t: now, id: target.id };
  } else { b.acq = Math.max(0, b.acq - DT * 2); }

  // bruits récents (tirs d'ennemis)
  if (!target && b.watchT <= 0 || (b.noiseCd || 0) <= now) {
    for (let i = g.noises.length - 1; i >= 0; i--) {
      const n = g.noises[i];
      if (now - n.t > 1.5) break;
      if (n.team === p.team || n.id === p.id) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < 32) { b.noise = { x: n.x, z: n.z, y: n.y, t: now }; b.noiseCd = now + 1.2; break; }
    }
  }

  // ---------------------------------------------------------------- phase de préparation
  if (g.phase === PHASE.PREP) {
    if (p.team === 'def' && !b.prepDone) {
      b.prepDone = true; botPrep(g, p);
    }
    if (b.lookT === undefined || b.lookT < now) { b.lookT = now + 2 + Math.random() * 2; b.lookYaw = Math.random() * Math.PI * 2; }
    turn(p, rec, b.lookYaw, 0, 2.5);
    return rec;
  }
  if (g.phase !== PHASE.ACTION) return rec;
  const nav = g.nav; if (!nav) return rec;

  // ---------------------------------------------------------------- objectif
  const site = g.sitePick, bomb = g.bomb;
  let goal = null, goalKind = '';
  if (p.team === 'atk') {
    if (bomb.st === 'none') { goal = { x: site.x, y: site.y, z: site.z }; goalKind = 'site'; }
    else { goal = holdPoint(g, p, b, bomb, 4.5); goalKind = 'guard'; }
  } else {
    if (bomb.st === 'planted') {
      const atkAlive = g.alive('atk').length;
      const brave = (D.brave + (atkAlive === 0 ? 1 : 0)) > Math.random() * 1.2 || b.defusing;
      if (brave && !target) { b.defusing = true; goal = { x: bomb.x, y: bomb.y, z: bomb.z }; goalKind = 'defuse'; }
      else goal = holdPoint(g, p, b, site, 5.5);
    } else {
      goal = holdPoint(g, p, b, site, 6.5); goalKind = 'hold';
      if (b.noise && now - b.noise.t < 0.3 && Math.random() < D.brave * 0.01) { b.investigate = { x: b.noise.x, y: p.y, z: b.noise.z, until: now + 8 }; }
      if (b.investigate && b.investigate.until > now) { goal = b.investigate; goalKind = 'inv'; }
    }
  }
  if (goalKind === 'site' || goalKind === 'defuse' || goalKind === 'guard') b.stationary = false;

  // ---------------------------------------------------------------- navigation
  if (goal && (!b.path || now > b.nextPath || b.goalK !== goalKind)) {
    b.goalK = goalKind;
    const path = nav.path(p.x, p.y, p.z, goal.x, goal.y, goal.z);
    b.path = path; b.pi = path && path.length > 1 ? 1 : 0; b.nextPath = now + 2.5 + Math.random();
    b.noPath = !path;
  }
  let moveDir = null;
  const distGoal = goal ? Math.hypot(goal.x - p.x, goal.z - p.z) : 0;
  const atGoal = goal && distGoal < (goalKind === 'defuse' ? 1.2 : goalKind === 'site' ? 0.6 : 1.1) && Math.abs(goal.y - p.y) < 1.2;
  if (goal && !atGoal && b.path) {
    while (b.pi < b.path.length - 1 && Math.hypot(b.path[b.pi].x - p.x, b.path[b.pi].z - p.z) < 0.55) b.pi++;
    const wp = b.path[Math.min(b.pi, b.path.length - 1)];
    const dx = wp.x - p.x, dz = wp.z - p.z, L = Math.hypot(dx, dz);
    if (L > 0.05) moveDir = [dx / L, dz / L];
    if (wp.y - p.y > 0.4 && p.og && L < 1.2) rec.fl |= 1;
  } else if (goal && !atGoal && b.noPath) {
    const dx = goal.x - p.x, dz = goal.z - p.z, L = Math.hypot(dx, dz);
    if (L > 0.1) moveDir = [dx / L, dz / L];
  }
  // blocage : on saute / on change de chemin
  b.stuckT += DT;
  if (b.stuckT > 0.8) {
    const moved = Math.hypot(p.x - b.lastPos[0], p.z - b.lastPos[1]);
    if (moveDir && moved < 0.12) { b.stuck = (b.stuck || 0) + 1; b.nextPath = 0; if (b.stuck > 2) { rec.fl |= 1; b.sidestep = now + 0.6; b.sdir = Math.random() < 0.5 ? 1 : -1; } if (b.stuck > 5) { b.stuck = 0; b.path = null; b.goalK = ''; } }
    else b.stuck = 0;
    b.lastPos = [p.x, p.z]; b.stuckT = 0;
  }

  // ---------------------------------------------------------------- plantation / désamorçage
  if (atGoal && !target) {
    if (goalKind === 'site' && !p.useKind && p.og) g.useDown(p);
    if (goalKind === 'defuse' && !p.useKind) g.useDown(p);
  }
  if (p.useKind && (target && bd < 18 || !atGoal && goalKind !== 'site' && goalKind !== 'defuse')) g.useUp(p);
  if (p.useKind) { // immobile pendant l'action
    const wantYaw = b.lookYaw ?? p.yaw; turn(p, rec, wantYaw, 0, 3); return rec;
  }

  // ---------------------------------------------------------------- combat
  const w = WEAPONS[p.weps[p.slot]];
  const am = p.ammo[p.slot];
  if (target) {
    const q = target;
    const hd = Math.hypot(q.x - p.x, q.z - p.z);
    if (now >= b.errT) { b.errT = now + 0.35; const e = D.aim * (0.5 + hd * 0.04); b.aimErr = [(Math.random() - 0.5) * 2 * e, (Math.random() - 0.5) * 2 * e]; }
    const aimHead = hd < 28 && b.acq > D.react * 1.2 && Math.random() < 0.01 + 0.0 ? 1 : 0;
    const ay = q.y + (q.cr ? 0.85 : 1.38), tyaw = Math.atan2(-(q.x - p.x), -(q.z - p.z)) + b.aimErr[0] * 0.2;
    const tpitch = Math.atan2(ay - eyeY + b.aimErr[1], hd);
    turn(p, rec, tyaw, tpitch, D.turn * 1.4);
    const aerr = Math.abs(angDiff(p.yaw, tyaw)) + Math.abs(tpitch - p.pitch);
    const ready = b.acq > D.react && aerr < 0.05 + 0.5 / (hd + 4) && p.swapT <= 0;
    if (ready && am.mag > 0 && p.reloadT <= 0) {
      if (w.auto) { if (!b.burst || b.burst < now) { rec.fl |= 4; if (Math.random() < 0.02) b.burst = now + 0.25 + Math.random() * 0.4; } }
      else if (g.tick % 3 === 0) rec.fl |= 4;
    }
    if (hd > 14 && w.adsFov < 0.8) rec.fl |= 8;
    // mouvement tactique
    if (now > b.strafeT) { b.strafeT = now + 0.5 + Math.random() * 0.9; b.strafeDir = Math.random() < 0.5 ? 1 : -1; b.advance = Math.random() < D.brave * 0.5; }
    const sx = -fwd[2] * b.strafeDir, sz = fwd[0] * b.strafeDir;
    let mx = sx * 0.8, mz = sz * 0.8;
    if (p.team === 'atk' && b.advance && moveDir && hd > 8) { mx += moveDir[0] * 0.6; mz += moveDir[1] * 0.6; }
    toLocal(p, rec, mx, mz);
    if (hd < 25 && Math.random() < 0.01) rec.fl |= 2;
    if (p.hp < 45 && p.gad > 0 && OPS[p.opChoice].gadget === 'heal' && p.gadCd <= 0 && !b.healed) { b.healed = true; g.useGadget(p); }
  } else {
    // pas de cible : suivre le chemin, regarder la direction de marche / le bruit
    let ty = p.yaw;
    if (b.noise && now - b.noise.t < 2.5) ty = Math.atan2(-(b.noise.x - p.x), -(b.noise.z - p.z));
    else if (moveDir) ty = Math.atan2(-moveDir[0], -moveDir[1]);
    else {
      if (now > b.watchT) { b.watchT = now + 2.5 + Math.random() * 3; b.watchYaw = watchYaw(g, p); }
      ty = b.watchYaw ?? p.yaw;
    }
    if (b.lastEnemy && now - b.lastEnemy.t < 1.2) ty = Math.atan2(-(b.lastEnemy.x - p.x), -(b.lastEnemy.z - p.z));
    turn(p, rec, ty, 0, D.turn);
    if (moveDir) {
      let mx = moveDir[0], mz = moveDir[1];
      if (b.sidestep && b.sidestep > now) { mx += -moveDir[1] * (b.sdir || 1) * 0.8; mz += moveDir[0] * (b.sdir || 1) * 0.8; }
      toLocal(p, rec, mx, mz);
    }
    b.healed = false;
    if (am.mag < w.mag * 0.4 && am.res > 0 && p.reloadT <= 0) g.startReload(p);
    if (p.hp < 60 && p.gad > 0 && OPS[p.opChoice].gadget === 'heal' && p.gadCd <= 0) g.useGadget(p);
    // sonar : à l'approche du bâtiment
    if (OPS[p.opChoice].gadget === 'sonar' && p.gad > 0 && p.gadCd <= 0 && Math.random() < 0.004) g.useGadget(p);
    if (p.team === 'atk' && b.noPath && b.lastBarr !== now) barrierBreak(g, p, rec, b);
  }
  if (am.mag === 0 && p.reloadT <= 0 && am.res > 0) g.startReload(p);
  if (am.mag === 0 && am.res === 0 && p.slot === 0) g.onAct(p, { k: 'slot', v: 1 });
  rec.lag = 0;
  return rec;
}

function turn(p, rec, ty, tp, rate) {
  const dy = angDiff(p.yaw, ty), step = rate * 2 * DT * Math.PI / 2;
  rec.yaw = p.yaw + clamp(dy, -step, step);
  rec.pitch = p.pitch + clamp(tp - p.pitch, -step * 0.8, step * 0.8);
}
function toLocal(p, rec, mx, mz) {
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  rec.mz = clamp(-sy * mx - cy * mz, -1, 1);
  rec.mx = clamp(cy * mx - sy * mz, -1, 1);
}

function holdPoint(g, p, b, center, radius) {
  if (!b.hold || b.holdFor !== center) {
    const n = g.nav.randomNear(center.x, center.y ?? 0, center.z, radius);
    b.hold = n ? { x: n.x, y: n.y, z: n.z } : { x: center.x, y: center.y ?? 0, z: center.z };
    b.holdFor = center;
  }
  return b.hold;
}

// direction de surveillance : une ouverture proche, sinon la plus proche de la plaza
function watchYaw(g, p) {
  const list = g.world.openings.filter(o => Math.abs(o.y0 - p.y) < 1.5 && Math.hypot(o.cx - p.x, o.cz - p.z) < 14);
  if (!list.length) return p.yaw + (Math.random() - 0.5) * 2;
  const o = list[Math.floor(Math.random() * list.length)];
  return Math.atan2(-(o.cx - p.x), -(o.cz - p.z));
}

// les attaquants bloqués par une barricade : on la détruit
function barrierBreak(g, p, rec, b) {
  const o = g.nearestOpening(p, 3.2, (o) => o.bar.alive);
  if (!o) return;
  const ty = Math.atan2(-(o.cx - p.x), -(o.cz - p.z));
  turn(p, rec, ty, 0.0, 8);
  if (Math.abs(angDiff(p.yaw, ty)) < 0.2) { if (Math.hypot(o.cx - p.x, o.cz - p.z) < 1.8) g.melee(p); else rec.fl |= 4; }
}

// préparation côté défense : barricades et gadgets posés directement
function botPrep(g, p) {
  const w = g.world, site = g.sitePick;
  if (!g.prepDoneBy || g.prepDoneBy !== g.round) {
    g.prepDoneBy = g.round;
    for (const o of w.openings) {
      if (!o.name.startsWith('HB-')) continue;
      if (/escalier|cuisine→|passe-plat|porte cuisine|porte réserve|bureau porte|repos→|stock→|bureau→/.test(o.name)) continue;
      const pr = o.type === 'window' ? 0.7 : 0.45;
      if (Math.random() < pr) { o.bar.alive = true; o.bar.hp = o.bar.hp0; if (o.door) o.door.alive = false; g.events.push({ k: 'bar', id: o.id, c: 1, d: 0 }); }
    }
  }
  const gad = OPS[p.opChoice].gadget;
  if (gad === 'reinforce') {
    let n = 0;
    for (const bx of w.boxes) {
      if (n >= 3) break;
      if (bx.kind !== 'wall' || !bx.alive) continue;
      const cx = (bx.x0 + bx.x1) / 2, cz = (bx.z0 + bx.z1) / 2, cy = (bx.y0 + bx.y1) / 2;
      if (Math.abs(cy - (site.y + 1.4)) > 1.6 || Math.hypot(cx - site.x, cz - site.z) > 7 || bx.x1 - bx.x0 > 1.0 && bx.z1 - bx.z0 > 1.0) continue;
      bx.kind = 'reinf'; bx.hp = bx.maxhp = 2000; bx.st = 'made'; g.events.push({ k: 'rf', id: bx.id }); n++; p.gad--;
    }
  } else if (gad === 'mine') {
    const near = w.openings.filter(o => o.name.startsWith('HB-') && Math.abs(o.y0 - site.y) < 1.6 && Math.hypot(o.cx - site.x, o.cz - site.z) < 9 && o.type === 'door');
    for (const o of near.slice(0, p.gad)) {
      const dx = o.ax === 'z' ? 0.9 : 0, dz = o.ax === 'x' ? 0.9 : 0;
      g.ents.push({ id: g.entId++, k: 'mi', x: o.cx + dx, y: o.y0, z: o.cz + dz, team: 'def', owner: p.id }); p.gad--;
    }
  }
}
