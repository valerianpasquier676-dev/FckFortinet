// Logique de jeu autoritative : manches, bombe, armes, gadgets, destruction, joueurs & bots
import { DT, TICK, SNAP_RATE, PLAYER, PHASE, RULES, WEAPONS, GADGETS, OPS, OP_LIST, BOT_NAMES, dmgFalloff } from '../public/shared/defs.js';
import { stepPlayer, rayBox, FH } from '../public/shared/world.js';
import { Nav } from './nav.js';
import { botInput } from './bot.js';

const r2 = (v) => Math.round(v * 100) / 100;
const MODES = { '1v1': 1, '3v3': 3 };

export class Game {
  constructor(world, sendFn) {
    this.world = world;
    this.send = sendFn; // (player, obj)
    this.players = new Map();
    this.nextId = 1;
    this.tick = 0;
    this.time = 0;
    this.phase = PHASE.LOBBY;
    this.cfg = { mode: '1v1', bots: true, rounds: 5, diff: 'normal' };
    this.hostId = null;
    this.round = 0; this.score = { atk: 0, def: 0 }; // par escouade (camp de départ)
    this.swapped = false;
    this.pt = 0;           // chronomètre de phase
    this.ents = []; this.entId = 1;
    this.bomb = { st: 'none', site: null, t: 0, x: 0, y: 0, z: 0 };
    this.events = [];
    this.noises = [];
    this.smokes = [];
    this.nav = null;
    this.lastWinner = null; this.lastReason = '';
    this.sitePick = null;
    this.acc = 0; this.snapN = 0;
    this.history = [];
    this.stats = { shots: 0, kills: 0 };
  }

  // ---------------------------------------------------------------- joueurs
  addPlayer(conn, name) {
    const id = this.nextId++;
    const p = this.mkPlayer(id, name, false);
    p.conn = conn;
    this.players.set(id, p);
    if (this.hostId === null || !this.players.get(this.hostId) || this.players.get(this.hostId).isBot) this.hostId = id;
    // équipe par défaut : la moins remplie (lobby) ou spectateur (match en cours)
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.MATCH) { p.team = this.leastTeam(); p.squad = p.team; }
    else p.team = 'spec';
    return p;
  }
  mkPlayer(id, name, bot) {
    return {
      id, name: String(name || 'Joueur').slice(0, 16), isBot: bot, conn: null, team: 'spec', squad: 'spec',
      op: null, primary: null, alive: false, hp: 100, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, og: true, cr: 0, yaw: 0, pitch: 0,
      slot: 0, weps: ['ar4', 'px9'], ammo: [{ mag: 0, res: 0 }, { mag: 0, res: 0 }], reloadT: 0, fireCd: 0, swapT: 0, prevFire: false, ads: false, firing: 0,
      gad: 0, flash: 0, smoke: 0, gadCd: 0, meleeCd: 0, blind: 0, slow: 0, spot: 0, hitFlash: 0,
      q: [], lastSeq: 0, lastIn: { mx: 0, mz: 0, yaw: 0, pitch: 0, j: 0, c: 0, f: 0, a: 0, lag: 0 }, lag: 0,
      hist: [], useHold: 0, useKind: null, drone: null, droneOn: false,
      kills: 0, deaths: 0, score: 0, rk: 0, bot: null, ready: false, lastSeen: new Map(), visUntil: new Map(), lastShot: -9,
    };
  }
  removePlayer(id) {
    const p = this.players.get(id); if (!p) return;
    if (this.phase !== PHASE.LOBBY && p.team !== 'spec' && this.phase !== PHASE.MATCH) {
      // reste en jeu sous contrôle d'un bot jusqu'à la fin de la partie
      p.isBot = true; p.conn = null; p.name = p.name + ' (bot)'; p.disc = true; p.bot = null;
    } else this.players.delete(id);
    if (this.hostId === id) { const h = [...this.players.values()].find(q => !q.isBot && q.conn); this.hostId = h ? h.id : null; }
    this.cleanupIfEmpty();
    this.broadcastLobby();
  }
  humans() { return [...this.players.values()].filter(p => !p.isBot && p.conn); }
  cleanupIfEmpty() {
    if (this.humans().length === 0) { this.players.clear(); this.toLobby(); this.hostId = null; }
  }
  leastTeam() {
    let a = 0, d = 0;
    for (const p of this.players.values()) { if (p.isBot) continue; if (p.team === 'atk') a++; else if (p.team === 'def') d++; }
    return a <= d ? 'atk' : 'def';
  }
  teamPlayers(team) { return [...this.players.values()].filter(p => p.team === team); }
  alive(team) { return [...this.players.values()].filter(p => p.team === team && p.alive); }
  sideOfSquad(sq) { return this.swapped ? (sq === 'atk' ? 'def' : 'atk') : sq; }

  // ---------------------------------------------------------------- messages entrants
  handle(p, m) {
    switch (m.t) {
      case 'in': this.onInput(p, m); break;
      case 'act': this.onAct(p, m); break;
      case 'ping': this.send(p, { t: 'pong', ts: m.ts, st: r2(this.time) }); break;
      case 'name': p.name = String(m.name || p.name).slice(0, 16); this.broadcastLobby(); break;
      case 'team':
        if (this.phase === PHASE.LOBBY && (m.team === 'atk' || m.team === 'def')) { p.team = m.team; p.squad = m.team; this.fixLoadout(p); this.broadcastLobby(); }
        break;
      case 'load':
        if (OPS[m.op]) { p.opChoice = m.op; }
        if (WEAPONS[m.wep]) p.primaryChoice = m.wep;
        if (this.phase === PHASE.LOBBY || this.phase === PHASE.PREP) { this.fixLoadout(p); if (this.phase === PHASE.PREP && p.alive) this.giveLoadout(p, false); }
        this.broadcastLobby();
        break;
      case 'cfg':
        if (p.id === this.hostId && this.phase === PHASE.LOBBY) {
          if (MODES[m.mode]) this.cfg.mode = m.mode;
          if (typeof m.bots === 'boolean') this.cfg.bots = m.bots;
          if ([3, 5, 7].includes(m.rounds)) this.cfg.rounds = m.rounds;
          if (['easy', 'normal', 'hard'].includes(m.diff)) this.cfg.diff = m.diff;
          this.broadcastLobby();
        }
        break;
      case 'start': if (p.id === this.hostId && this.phase === PHASE.LOBBY) this.startMatch(p); break;
      case 'stop': if (p.id === this.hostId && this.phase !== PHASE.LOBBY) this.toLobby(); break;
      case 'chat': { const t = String(m.text || '').slice(0, 120); if (t) this.events.push({ k: 'chat', n: p.name, tm: p.team, text: t }); break; }
    }
  }
  fixLoadout(p) {
    const side = p.team === 'spec' ? 'atk' : p.team;
    let op = OPS[p.opChoice]; if (!op || op.side !== side) op = OPS[OP_LIST.find(k => OPS[k].side === side)];
    p.opChoice = op.id;
    p.primaryChoice = op.primaries.includes(p.primaryChoice) ? p.primaryChoice : op.primaries[0];
  }
  onInput(p, m) {
    if (!Array.isArray(m.r)) return;
    for (const r of m.r) {
      if (p.q.length > 12) p.q.shift();
      p.q.push({ s: r[0], mx: r[1], mz: r[2], yaw: r[3], pitch: r[4], fl: r[5] | 0, lag: r[6] | 0 });
    }
  }
  onAct(p, m) {
    if (!p.alive || (this.phase !== PHASE.ACTION && this.phase !== PHASE.PREP)) return;
    switch (m.k) {
      case 'reload': this.startReload(p); break;
      case 'slot': if (p.slot !== m.v && (m.v === 0 || m.v === 1) && p.swapT <= 0) { p.slot = m.v; p.swapT = 0.45; p.reloadT = 0; p.reloadShell = false; } break;
      case 'gad': this.useGadget(p); break;
      case 'flash': this.throwNade(p, 'flash'); break;
      case 'smoke': this.throwNade(p, 'smoke'); break;
      case 'use': this.useDown(p); break;
      case 'useUp': this.useUp(p); break;
      case 'bar': this.toggleBarricade(p); break;
      case 'melee': this.melee(p); break;
      case 'drone': if (this.phase === PHASE.PREP && p.team === 'atk') { p.droneOn = !p.droneOn; } break;
      case 'tag': if (p.droneOn) this.droneTag(p); break;
    }
  }

  // ---------------------------------------------------------------- lobby / match
  broadcastLobby() {
    const list = [...this.players.values()].filter(p => !p.disc || this.phase === PHASE.LOBBY).map(p => ({ id: p.id, n: p.name, b: p.isBot ? 1 : 0, tm: p.team, op: p.opChoice || null, w: p.primaryChoice || null, k: p.kills, d: p.deaths }));
    const m = { t: 'lobby', ph: this.phase, host: this.hostId, cfg: this.cfg, pl: list, score: this.score, round: this.round };
    for (const p of this.humans()) this.send(p, { ...m, you: p.id });
  }

  startMatch(host) {
    const size = MODES[this.cfg.mode];
    // retirer les bots restants, ranger les humains
    for (const p of [...this.players.values()]) { if (p.isBot) this.players.delete(p.id); }
    const hum = this.humans();
    for (const p of hum) { if (p.team === 'spec') p.team = this.leastTeam(); }
    const cnt = { atk: hum.filter(p => p.team === 'atk'), def: hum.filter(p => p.team === 'def') };
    for (const t of ['atk', 'def']) {
      while (cnt[t].length > size) { const x = cnt[t].pop(); x.team = 'spec'; }
    }
    if (!this.cfg.bots && (cnt.atk.length === 0 || cnt.def.length === 0)) {
      this.send(host, { t: 'msg', text: "Il faut au moins un joueur dans chaque camp (ou activer les bots)." }); return;
    }
    if (cnt.atk.length + cnt.def.length === 0) return;
    if (this.cfg.bots) {
      let bn = 0;
      for (const t of ['atk', 'def']) for (let i = cnt[t].length; i < size; i++) {
        const b = this.mkPlayer(this.nextId++, BOT_NAMES[(bn++ + this.nextId) % BOT_NAMES.length], true);
        b.team = t; b.opChoice = null; this.players.set(b.id, b);
      }
    }
    for (const p of this.players.values()) {
      p.squad = p.team === 'spec' ? 'spec' : p.team; p.kills = p.deaths = p.score = 0;
      if (p.isBot) { const side = p.team; const ops = OP_LIST.filter(k => OPS[k].side === side); p.opChoice = ops[Math.floor(Math.random() * ops.length)]; p.primaryChoice = OPS[p.opChoice].primaries[Math.floor(Math.random() * OPS[p.opChoice].primaries.length)]; }
      else this.fixLoadout(p);
    }
    this.round = 0; this.score = { atk: 0, def: 0 }; this.swapped = false;
    this.phase = PHASE.MATCH;
    this.startRound();
  }

  toLobby() {
    this.phase = PHASE.LOBBY; this.ents.length = 0; this.smokes.length = 0;
    this.world.resetRound(); this.world.prepBoxes.forEach(b => b.alive = false);
    for (const p of [...this.players.values()]) { if (p.isBot) this.players.delete(p.id); else { p.alive = false; p.team = p.squad === 'def' || p.squad === 'atk' ? p.squad : 'atk'; p.kills = p.deaths = 0; } }
    this.bomb = { st: 'none', site: null, t: 0, x: 0, y: 0, z: 0 };
    this.sendWorldState();
    this.broadcastLobby();
  }

  startRound() {
    this.round++;
    this.swapped = this.round > RULES.swapAfter && this.round <= this.cfg.rounds * 2; // changement de camp après la mi-temps
    const half = Math.floor(this.cfg.rounds / 2);
    this.swapped = this.round > half;
    this.world.resetRound();
    this.ents.length = 0; this.smokes.length = 0; this.noises.length = 0; this.events.length = 0;
    this.bomb = { st: 'none', site: null, t: 0, x: 0, y: 0, z: 0 };
    this.sitePick = this.world.sites[Math.floor(Math.random() * this.world.sites.length)];
    this.bomb.site = this.sitePick.id;
    // affectation des camps
    for (const p of this.players.values()) {
      if (p.squad === 'spec') { // spectateur : peut remplacer un bot
        const bot = [...this.players.values()].find(q => q.isBot && !q.disc && q.squad !== 'spec' && !q.taken);
        if (bot && !p.isBot) { p.squad = bot.squad; p.team = bot.squad; p.opChoice = null; this.players.delete(bot.id); this.fixLoadout(p); }
        else continue;
      }
      p.team = this.sideOfSquad(p.squad);
      if (!p.isBot || p.disc) this.fixLoadout(p);
      else { // bots : rôle selon le camp
        const ops = OP_LIST.filter(k => OPS[k].side === p.team);
        if (!p.opChoice || OPS[p.opChoice].side !== p.team) { p.opChoice = ops[Math.floor(Math.random() * ops.length)]; p.primaryChoice = OPS[p.opChoice].primaries[0]; }
      }
    }
    // placement
    const spawnsUsed = { atk: 0, def: 0 };
    const defSpawns = shuffle(this.world.spawns.def.filter(s => s.y === (this.sitePick.y > 1 ? s.y : s.y)));
    // les défenseurs apparaissent près de leur objectif
    const sorted = this.world.spawns.def.slice().sort((a, b) => Math.hypot(a.x - this.sitePick.x, a.z - this.sitePick.z) - Math.hypot(b.x - this.sitePick.x, b.z - this.sitePick.z));
    const defPool = shuffle(sorted.slice(0, 6));
    for (const p of this.players.values()) {
      if (p.team === 'spec') continue;
      const sp = p.team === 'atk' ? this.world.spawns.atk[(spawnsUsed.atk++) % this.world.spawns.atk.length] : defPool[(spawnsUsed.def++) % defPool.length];
      Object.assign(p, { x: sp.x, y: sp.y, z: sp.z, vx: 0, vz: 0, vy: 0, og: true, cr: 0, yaw: sp.yaw, pitch: 0, alive: true, hp: PLAYER.hp, q: [], hist: [], useHold: 0, useKind: null, drone: null, droneOn: false, blind: 0, slow: 0, spot: 0, lastSeen: new Map(), visUntil: new Map(), bot: null, taken: false });
      p.hp = OPS[p.opChoice].hp;
      this.giveLoadout(p, true);
      if (p.team === 'atk' && !p.isBot) { p.droneOn = true; p.drone = { x: sp.x, y: 1.2, z: sp.z, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 }; }
    }
    this.phase = PHASE.PREP; this.pt = RULES.prepTime;
    this.world.prepBoxes.forEach(b => b.alive = true);
    this.sendWorldState();
    const info = { t: 'round', n: this.round, total: this.cfg.rounds, site: this.sitePick.id, siteName: this.sitePick.name, siteSub: this.sitePick.sub, swapped: this.swapped, score: this.score, ph: this.phase, pt: this.pt };
    for (const p of this.humans()) this.send(p, { ...info, team: p.team, id: p.id });
    this.broadcastLobby();
  }

  giveLoadout(p, full) {
    const op = OPS[p.opChoice] || OPS[OP_LIST[0]];
    p.weps = [p.primaryChoice && op.primaries.includes(p.primaryChoice) ? p.primaryChoice : op.primaries[0], 'px9'];
    p.ammo = p.weps.map(w => ({ mag: WEAPONS[w].mag, res: WEAPONS[w].reserve }));
    p.slot = 0; p.reloadT = 0; p.reloadShell = false; p.fireCd = 0; p.swapT = 0.3;
    p.gad = GADGETS[op.gadget].n; p.flash = 1; p.smoke = 1; p.gadCd = 0;
  }

  sendWorldState() {
    const m = { t: 'wstate', dead: this.world.deadBoxes(), reinf: this.world.reinfBoxes(), op: this.world.openingState() };
    for (const p of this.humans()) this.send(p, m);
  }

  endRound(winner, reason) {
    if (this.phase !== PHASE.ACTION && this.phase !== PHASE.PREP) return;
    this.phase = PHASE.END; this.pt = RULES.endTime;
    this.lastWinner = winner; this.lastReason = reason;
    const wsq = [...this.players.values()].find(p => p.team === winner)?.squad;
    // score par escouade (camp de départ)
    let sq = winner;
    if (this.swapped) sq = winner === 'atk' ? 'def' : 'atk';
    this.score[sq]++;
    this.world.prepBoxes.forEach(b => b.alive = false);
    this.events.push({ k: 'end', w: winner, why: reason, score: this.score, n: this.round });
    const need = Math.floor(this.cfg.rounds / 2) + 1;
    this.matchOver = this.score.atk >= need || this.score.def >= need || this.round >= this.cfg.rounds;
    this.broadcastLobby();
  }

  matchEnd() {
    const w = this.score.atk === this.score.def ? 'draw' : (this.score.atk > this.score.def ? 'atk' : 'def');
    this.phase = PHASE.MATCH; this.pt = RULES.matchEndTime; this.matchOverShown = true;
    for (const p of this.humans()) this.send(p, { t: 'match', winner: w, score: this.score, pl: [...this.players.values()].filter(q => q.squad !== 'spec').map(q => ({ n: q.name, sq: q.squad, k: q.kills, d: q.deaths, b: q.isBot ? 1 : 0 })) });
  }

  // ---------------------------------------------------------------- boucle principale
  update(dtReal) {
    this.acc += dtReal;
    let steps = 0;
    while (this.acc >= DT && steps < 6) { this.acc -= DT; this.step(); steps++; }
    if (steps === 6) this.acc = 0;
  }

  step() {
    this.tick++; this.time += DT;
    const live = this.phase === PHASE.ACTION || this.phase === PHASE.PREP;
    if (live) {
      for (const p of this.players.values()) {
        if (p.team === 'spec') continue;
        if (!p.alive) { p.q.length = 0; continue; }
        p.hist.push({ x: p.x, y: p.y, z: p.z, cr: p.cr });
        if (p.hist.length > 40) p.hist.shift();
        if (p.isBot) {
          if (!p.bot) p.bot = { state: 'init', path: null, pi: 0, nextPath: 0, goal: null };
          const rec = botInput(this, p);
          this.applyBotInput(p, rec);
        } else this.consumeInput(p);
        this.updateTimers(p);
      }
      this.updateEnts();
      this.updatePhase();
    } else if (this.phase === PHASE.END) {
      this.updateEnts();
      this.pt -= DT;
      if (this.pt <= 0) { if (this.matchOver) { this.matchOver = false; this.matchEnd(); } else this.startRound(); }
    } else if (this.phase === PHASE.MATCH) {
      this.pt -= DT; if (this.pt <= 0) this.toLobby();
    }
    if (this.tick % Math.round(TICK / SNAP_RATE) === 0) this.sendSnapshots();
    else if (this.events.length) this.flushEvents();
  }

  updatePhase() {
    const w = this.world;
    this.pt -= DT;
    if (this.phase === PHASE.PREP) {
      if (this.pt <= 0) {
        this.phase = PHASE.ACTION; this.pt = RULES.actionTime;
        w.prepBoxes.forEach(b => b.alive = false);
        for (const p of this.players.values()) if (p.droneOn) { p.droneOn = false; p.drone = null; }
        this.nav = new Nav(w);
        this.events.push({ k: 'go' });
      }
      return;
    }
    const aa = this.alive('atk').length, da = this.alive('def').length;
    const b = this.bomb;
    if (b.st === 'planted') {
      b.t -= DT;
      if (b.t <= 0) { b.st = 'exploded'; this.explode(b.x, b.y + 0.2, b.z, 7, { hard: true, big: true }); this.events.push({ k: 'boom', x: b.x, y: b.y, z: b.z }); this.endRound('atk', 'bombe'); return; }
      if (da === 0) { this.endRound('atk', 'élimination'); return; }
    } else {
      if (da === 0 && aa === 0) { this.endRound('def', 'égalité'); return; }
      if (da === 0) { this.endRound('atk', 'élimination'); return; }
      if (aa === 0) { this.endRound('def', 'élimination'); return; }
      if (this.pt <= 0) { this.endRound('def', 'temps écoulé'); return; }
    }
    // plantation / désamorçage progressifs
    for (const p of this.players.values()) {
      if (!p.alive || !p.useKind) continue;
      if (p.useKind === 'plant') {
        const s = this.sitePick;
        if (b.st !== 'none' || !this.inSite(p, s) || !p.og) { this.useUp(p); continue; }
        p.useHold += DT;
        if (p.useHold >= RULES.plantTime) {
          b.st = 'planted'; b.t = RULES.fuseTime; b.x = p.x; b.y = p.y; b.z = p.z; p.useKind = null; p.useHold = 0;
          this.events.push({ k: 'planted', by: p.id, x: b.x, y: b.y, z: b.z });
        }
      } else if (p.useKind === 'defuse') {
        if (b.st !== 'planted' || Math.hypot(p.x - b.x, p.z - b.z) > 1.9 || Math.abs(p.y - b.y) > 1.6) { this.useUp(p); continue; }
        p.useHold += DT;
        if (p.useHold >= RULES.defuseTime) {
          b.st = 'defused'; p.useKind = null; this.events.push({ k: 'defused', by: p.id }); this.endRound('def', 'désamorçage'); return;
        }
      }
    }
  }

  inSite(p, s) { return p.x > s.x0 && p.x < s.x1 && p.z > s.z0 && p.z < s.z1 && p.y >= s.y0 - 0.3 && p.y < s.y1; }

  updateTimers(p) {
    if (p.fireCd > 0) p.fireCd -= DT;
    if (p.swapT > 0) p.swapT -= DT;
    if (p.gadCd > 0) p.gadCd -= DT;
    if (p.meleeCd > 0) p.meleeCd -= DT;
    if (p.blind > 0) p.blind -= DT;
    if (p.slow > 0) p.slow -= DT;
    if (p.firing > 0) p.firing -= DT;
    if (p.reloadT > 0) {
      p.reloadT -= DT;
      if (p.reloadT <= 0) this.finishReload(p);
    }
  }

  // ---------------------------------------------------------------- entrées
  consumeInput(p) {
    let n = p.q.length > 6 ? 2 : 1;
    while (n-- > 0 && p.q.length) {
      const r = p.q.shift();
      p.lastSeq = r.s;
      this.applyRec(p, r);
    }
  }
  applyBotInput(p, r) { this.applyRec(p, r); }

  applyRec(p, r) {
    p.yaw = r.yaw; p.pitch = Math.max(-1.5, Math.min(1.5, r.pitch));
    const fl = r.fl | 0;
    const inp = { mx: r.mx, mz: r.mz, yaw: p.yaw, j: fl & 1, c: fl & 2, a: fl & 8 };
    p.ads = !!(fl & 8);
    if (p.droneOn && p.drone) { this.moveDrone(p, inp, fl); return; }
    if (p.useKind) { inp.mx *= 0.5; inp.mz *= 0.5; }
    const op = OPS[p.opChoice];
    let sm = (op ? op.speed : 1) * (p.slow > 0 ? 0.5 : 1) * (p.swapT > 0.2 ? 1 : 1);
    stepPlayer(this.world, p, inp, DT, sm);
    // sortie de la zone
    // tir
    const fire = !!(fl & 4);
    p.lag = Math.max(0, Math.min(250, r.lag || 0));
    this.handleFire(p, fire);
  }

  moveDrone(p, inp, fl) {
    const d = p.drone; const sp = 5.2;
    const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp2 = Math.sin(p.pitch);
    let wx = (-sy * inp.mz + cy * inp.mx) , wz = (-cy * inp.mz - sy * inp.mx), wy = ((fl & 1) ? 1 : 0) - ((fl & 2) ? 1 : 0);
    d.vx += (wx * sp - d.vx) * 0.2; d.vz += (wz * sp - d.vz) * 0.2; d.vy += (wy * 3 - d.vy) * 0.2;
    const w = this.world, R = 0.22;
    const tryMove = (nx, ny, nz) => !w.collide(nx, ny - 0.12, nz, 0.24, R);
    if (tryMove(d.x + d.vx * DT, d.y, d.z)) d.x += d.vx * DT; else d.vx = 0;
    if (tryMove(d.x, d.y, d.z + d.vz * DT)) d.z += d.vz * DT; else d.vz = 0;
    const ny = Math.max(0.2, Math.min(9, d.y + d.vy * DT));
    if (tryMove(d.x, ny, d.z)) d.y = ny; else d.vy = 0;
    d.yaw = p.yaw; d.pitch = p.pitch;
    if ((fl & 4) && !p.prevFire) this.droneTag(p);
    p.prevFire = !!(fl & 4);
  }

  droneTag(p) {
    const d = p.drone; if (!d) return;
    const dir = look(p.yaw, p.pitch);
    const hit = this.world.raycast(d.x, d.y, d.z, dir[0], dir[1], dir[2], 45, (b) => b.bullet);
    const tmax = hit ? hit.t : 45;
    let best = null, bt = tmax;
    for (const q of this.players.values()) {
      if (!q.alive || q.team === p.team) continue;
      for (const part of parts(q.x, q.y, q.z, q.cr)) {
        const r = rayBox(d.x, d.y, d.z, dir[0], dir[1], dir[2], part.b);
        if (r && r.t < bt) { bt = r.t; best = q; }
      }
    }
    // repérage "intelligent" : cible la plus proche du réticule (cône 4°)
    if (!best) {
      let bd = 0.07;
      for (const q of this.players.values()) {
        if (!q.alive || q.team === p.team) continue;
        const dx = q.x - d.x, dy = q.y + 1.1 - d.y, dz = q.z - d.z, L = Math.hypot(dx, dy, dz);
        if (L > 40) continue;
        const dot = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / L;
        const ang = Math.acos(Math.min(1, dot));
        if (ang < bd && !this.segBlocked(d.x, d.y, d.z, q.x, q.y + 1.1, q.z)) { bd = ang; best = q; }
      }
    }
    if (best) { best.spot = this.time + 9; this.events.push({ k: 'tag', by: p.id, id: best.id, tm: p.team }); }
  }

  // ---------------------------------------------------------------- armes
  weapon(p) { return WEAPONS[p.weps[p.slot]]; }
  startReload(p) {
    const w = this.weapon(p), a = p.ammo[p.slot];
    if (p.reloadT > 0 || a.mag >= w.mag || a.res <= 0 || p.swapT > 0) return;
    p.reloadT = w.reload; p.reloadShell = !!w.shellReload;
    this.events.push({ k: 'rl', id: p.id });
  }
  finishReload(p) {
    const w = this.weapon(p), a = p.ammo[p.slot];
    if (w.shellReload) {
      a.mag++; a.res--;
      if (a.mag < w.mag && a.res > 0) { p.reloadT = w.reload; return; }
      p.reloadShell = false; return;
    }
    const need = w.mag - a.mag, take = Math.min(need, a.res);
    a.mag += take; a.res -= take;
  }

  handleFire(p, fire) {
    const w = this.weapon(p), a = p.ammo[p.slot];
    const press = fire && !p.prevFire;
    p.prevFire = fire;
    if (!fire) return;
    if (p.swapT > 0 || p.useKind || this.phase !== PHASE.ACTION && this.phase !== PHASE.PREP) return;
    if (p.reloadT > 0) { if (p.reloadShell && a.mag > 0) { p.reloadT = 0; p.reloadShell = false; } else return; }
    if (p.fireCd > 0) return;
    if (!w.auto && !press) return;
    if (a.mag <= 0) { if (press || w.auto) this.startReload(p); return; }
    a.mag--; p.fireCd = 60 / w.rpm; p.firing = 0.15;
    this.shoot(p, w);
    if (a.mag <= 0 && a.res > 0) { p.fireCd = Math.max(p.fireCd, 0.2); }
  }

  eye(p) { return p.y + (p.cr ? PLAYER.eyec : PLAYER.eye); }

  shoot(p, w) {
    this.stats.shots++;
    const ex = p.x, ey = this.eye(p), ez = p.z;
    const moving = Math.hypot(p.vx, p.vz) > 1;
    let spread = (p.ads ? w.adsSpread : w.spread) * (moving ? 1.6 : 1) * (p.cr ? 0.75 : 1) * (p.og ? 1 : 2.2);
    if (p.blind > 0.5) spread *= 3;
    const tr = [];
    const hitsDone = new Map();
    for (let n = 0; n < w.pellets; n++) {
      const dir = look(p.yaw, p.pitch, spread);
      const res = this.traceBullet(p, w, ex, ey, ez, dir, hitsDone);
      tr.push(res);
    }
    // dégâts cumulés (fusil à pompe : un seul message par cible)
    for (const [q, info] of hitsDone) this.damage(p, q, info.dmg, info.head, w, info.dist);
    // événement visuel : une trace par projectile (max 4 envoyées pour le fusil)
    const out = tr.slice(0, w.pellets > 1 ? 3 : 1).map(t => [r2(t.x), r2(t.y), r2(t.z), t.k, t.nx ? r2(t.nx) : 0, t.ny ? r2(t.ny) : 0, t.nz ? r2(t.nz) : 0, t.m || 0]);
    this.events.push({ k: 'sh', id: p.id, w: w.id, o: [r2(ex), r2(ey), r2(ez)], t: out });
    this.noises.push({ x: p.x, z: p.z, y: p.y, t: this.time, team: p.team, id: p.id });
    p.lastShot = this.time;
    // le tireur est révélé un court instant s'il tire (bruit)
    this.markWindowsOnSegment(ex, ey, ez, tr[0].x, tr[0].y, tr[0].z);
  }

  traceBullet(p, w, ox, oy, oz, dir, hitsDone) {
    const world = this.world;
    const wallHit = world.raycast(ox, oy, oz, dir[0], dir[1], dir[2], w.range[1] + 30, (b) => b.bullet);
    let tWall = wallHit ? wallHit.t : w.range[1] + 30;
    let best = null, bt = tWall;
    for (const q of this.players.values()) {
      if (!q.alive || q === p || q.team === p.team || q.team === 'spec') continue;
      const pos = this.rewound(q, p.lag);
      for (const part of parts(pos.x, pos.y, pos.z, pos.cr)) {
        const r = rayBox(ox, oy, oz, dir[0], dir[1], dir[2], part.b);
        if (r && r.t < bt) { bt = r.t; best = { q, part, t: r.t }; }
      }
    }
    if (best) {
      const mult = best.part.n === 'head' ? (w.headMult || RULES.headMult) : best.part.n === 'torso' ? 1 : (best.part.n === 'leg' ? RULES.legMult : RULES.limbMult);
      const dmg = w.dmg * dmgFalloff(w, best.t) * mult;
      const cur = hitsDone.get(best.q) || { dmg: 0, head: false, dist: best.t };
      cur.dmg += dmg; cur.head = cur.head || best.part.n === 'head';
      hitsDone.set(best.q, cur);
      return { x: ox + dir[0] * bt, y: oy + dir[1] * bt, z: oz + dir[2] * bt, k: 2, m: 0, nx: -dir[0], ny: -dir[1], nz: -dir[2] };
    }
    if (wallHit && wallHit.box) {
      const b = wallHit.box;
      const d = w.dmg * (w.pellets > 1 ? 1 : 1) * w.wallDmg;
      const pen = this.hurtBox(b, d, false, p);
      return { x: ox + dir[0] * tWall, y: oy + dir[1] * tWall, z: oz + dir[2] * tWall, k: 1, m: matCode(b.mat), nx: wallHit.nx, ny: wallHit.ny, nz: wallHit.nz };
    }
    return { x: ox + dir[0] * tWall, y: oy + dir[1] * tWall, z: oz + dir[2] * tWall, k: wallHit ? 1 : 0, m: 0, nx: wallHit?.nx || 0, ny: wallHit?.ny || 0, nz: wallHit?.nz || 0 };
  }

  rewound(q, lagMs) {
    const n = Math.round(lagMs / (1000 / TICK));
    if (n <= 0 || q.hist.length === 0) return q;
    const i = Math.max(0, q.hist.length - 1 - n);
    return q.hist[i];
  }

  // dégâts sur une boîte destructible ; hard = explosif de brèche
  hurtBox(b, dmg, hard, by) {
    if (!b.alive) return false;
    if (b.kind === 'reinf') { if (!hard) return false; this.destroyBox(b); return true; }
    if (b.kind === 'wall' || b.kind === 'hatch' || b.kind === 'barricade' || b.kind === 'door' || b.kind === 'shield') {
      if (b.hp <= 0) return false;
      b.hp -= dmg;
      if (b.hp <= 0) { this.destroyBox(b); return true; }
      if (b.kind === 'wall' || b.kind === 'hatch') this.events.push({ k: 'bh', id: b.id, hp: Math.max(0, b.hp / b.maxhp) });
    }
    return false;
  }
  destroyBox(b) {
    b.alive = false; b.hp = 0;
    if (b.dyn) { this.events.push({ k: 'bdd', id: b.id }); this.world.removeDyn(b); this.ents = this.ents.filter(e => e.box !== b); }
    else {
      this.events.push({ k: 'bd', id: b.id });
      if (b.kind === 'barricade' || b.kind === 'door') { /* état d'ouverture synchronisé par snapshot */ }
    }
  }

  damage(by, q, dmg, head, w, dist) {
    if (!q.alive) return;
    dmg = Math.round(dmg);
    q.hp -= dmg; q.hitFlash = this.time;
    this.events.push({ k: 'hit', by: by.id, id: q.id, d: dmg, h: head ? 1 : 0 });
    if (q.hp <= 0) this.kill(q, by, w ? w.id : 'x', head);
  }
  kill(q, by, wid, head) {
    q.alive = false; q.hp = 0; q.deaths++; q.useKind = null; q.useHold = 0;
    if (by && by !== q && by.team !== q.team) { by.kills++; by.score += 100; }
    this.events.push({ k: 'kill', by: by ? by.id : 0, id: q.id, w: wid, h: head ? 1 : 0, byN: by ? by.name : '', n: q.name, bt: by ? by.team : '', t: q.team, x: r2(q.x), y: r2(q.y), z: r2(q.z) });
  }

  melee(p) {
    if (p.meleeCd > 0 || p.useKind) return; p.meleeCd = 0.8;
    const ex = p.x, ey = this.eye(p), ez = p.z, dir = look(p.yaw, p.pitch);
    const wall = this.world.raycast(ex, ey, ez, dir[0], dir[1], dir[2], 2.0, (b) => b.bullet);
    let best = null, bt = wall ? wall.t : 2.0;
    for (const q of this.players.values()) {
      if (!q.alive || q.team === p.team || q.team === 'spec') continue;
      for (const part of parts(q.x, q.y, q.z, q.cr)) { const r = rayBox(ex, ey, ez, dir[0], dir[1], dir[2], part.b); if (r && r.t < bt) { bt = r.t; best = q; } }
    }
    this.events.push({ k: 'mel', id: p.id });
    if (best) this.damage(p, best, 45, false, null, bt);
    else if (wall && wall.box) { if (wall.box.kind === 'barricade' || wall.box.kind === 'door' || wall.box.kind === 'wall') this.hurtBox(wall.box, wall.box.kind === 'barricade' ? 50 : 18, false, p); }
  }

  // ---------------------------------------------------------------- interactions
  aimRay(p, dist) {
    const dir = look(p.yaw, p.pitch);
    const eyeY = this.eye(p);
    return { dir, hit: this.world.raycast(p.x, eyeY, p.z, dir[0], dir[1], dir[2], dist, (b) => b.bullet), ey: eyeY };
  }

  nearestOpening(p, maxD = 2.6, need) {
    let best = null, bd = maxD;
    const dir = look(p.yaw, 0);
    for (const o of this.world.openings) {
      if (Math.abs(o.y0 - p.y) > 1.6) continue;
      if (need && !need(o)) continue;
      const dx = o.cx - p.x, dz = o.cz - p.z, d = Math.hypot(dx, dz);
      if (d > bd) continue;
      if (d > 0.9 && (dx * dir[0] + dz * dir[2]) / d < 0.25) continue;
      bd = d; best = o;
    }
    return best;
  }

  useDown(p) {
    if (p.useKind) return;
    const b = this.bomb;
    if (this.phase === PHASE.ACTION) {
      if (p.team === 'atk' && b.st === 'none' && this.inSite(p, this.sitePick) && p.og) { p.useKind = 'plant'; p.useHold = 0; this.events.push({ k: 'plantstart', id: p.id }); return; }
      if (p.team === 'def' && b.st === 'planted' && Math.hypot(p.x - b.x, p.z - b.z) < 1.8 && Math.abs(p.y - b.y) < 1.6) { p.useKind = 'defuse'; p.useHold = 0; this.events.push({ k: 'defusestart', id: p.id }); return; }
    }
    // porte
    const o = this.nearestOpening(p, 2.3, (o) => o.door);
    if (o && !o.bar.alive) {
      o.door.alive = !o.door.alive; o.door.hp = o.door.maxhp || 90;
      this.events.push({ k: 'door', id: o.id, c: o.door.alive ? 1 : 0 });
    }
  }
  useUp(p) { if (p.useKind) { this.events.push({ k: 'useend', id: p.id }); } p.useKind = null; p.useHold = 0; }

  toggleBarricade(p) {
    if (this.phase !== PHASE.PREP || p.team !== 'def') return;
    const o = this.nearestOpening(p, 2.8, (o) => o.type !== 'gap');
    if (!o) return;
    if (o.bar.alive) { o.bar.alive = false; }
    else { o.bar.alive = true; o.bar.hp = o.bar.hp0; if (o.door && o.door.alive) o.door.alive = false; }
    this.events.push({ k: 'bar', id: o.id, c: o.bar.alive ? 1 : 0, d: o.door && o.door.alive ? 1 : 0 });
  }

  markWindowsOnSegment(ax, ay, az, bx, by, bz) {
    for (const o of this.world.openings) {
      if (o.broken || o.type !== 'window' || o.bar.alive) continue;
      // plan du mur
      if (o.ax === 'x') { // mur le long de x à z=c
        if ((az - o.c) * (bz - o.c) > 0) continue;
        const t = (o.c - az) / (bz - az || 1e-9); const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        if (x > o.a && x < o.b && y > o.y0 + 0.8 && y < o.y0 + 2.65) { o.broken = true; this.events.push({ k: 'glass', id: o.id }); }
      } else {
        if ((ax - o.c) * (bx - o.c) > 0) continue;
        const t = (o.c - ax) / (bx - ax || 1e-9); const z = az + (bz - az) * t, y = ay + (by - ay) * t;
        if (z > o.a && z < o.b && y > o.y0 + 0.8 && y < o.y0 + 2.65) { o.broken = true; this.events.push({ k: 'glass', id: o.id }); }
      }
    }
  }

  // ---------------------------------------------------------------- gadgets
  useGadget(p) {
    if (p.gadCd > 0 || p.gad <= 0 || p.swapT > 0.3) return;
    const op = OPS[p.opChoice]; const g = op.gadget;
    const eyeY = this.eye(p), dir = look(p.yaw, p.pitch);
    const w = this.world;
    if (g === 'breach') {
      if (p.team !== 'atk') return;
      const h = w.raycast(p.x, eyeY, p.z, dir[0], dir[1], dir[2], 3.2, (b) => b.bullet && b.kind !== 'prop');
      if (!h || !h.box || !['wall', 'reinf', 'hatch'].includes(h.box.kind)) { this.send(p, { t: 'msg', text: 'Vise un mur ou une trappe (3 m max).' }); return; }
      const x = p.x + dir[0] * h.t + h.nx * 0.12, y = eyeY + dir[1] * h.t + h.ny * 0.12, z = p.z + dir[2] * h.t + h.nz * 0.12;
      this.ents.push({ id: this.entId++, k: 'ch', x, y, z, nx: h.nx, ny: h.ny, nz: h.nz, t: 1.8, team: p.team, owner: p.id, hard: true });
      p.gad--; p.gadCd = 0.8;
    } else if (g === 'sonar') {
      p.gad--; p.gadCd = 1.0;
      let n = 0;
      for (const q of this.players.values()) if (q.alive && q.team !== p.team && Math.hypot(q.x - p.x, q.z - p.z) < 15 && Math.abs(q.y - p.y) < 6) { q.spot = Math.max(q.spot, this.time + 4); n++; }
      this.events.push({ k: 'sonar', id: p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z) });
    } else if (g === 'shield') {
      const horiz = Math.abs(dir[0]) > Math.abs(dir[2]); // face vers x → plaque dans le plan z
      const cx = p.x + Math.sign(dir[0] || 1) * (horiz ? 1.25 : 0) + (horiz ? 0 : Math.sign(dir[0]) * 0), cz = p.z + (horiz ? 0 : Math.sign(dir[2] || 1) * 1.25);
      const hw = 0.7, th = 0.06;
      const b = horiz ? [cx - th, p.y, cz - hw, cx + th, p.y + 1.7, cz + hw] : [cx - hw, p.y, cz - th, cx + hw, p.y + 1.7, cz + th];
      if (w.collide((b[0] + b[3]) / 2, p.y + 0.05, (b[2] + b[5]) / 2, 1.5, Math.max(b[3] - b[0], b[5] - b[2]) / 2)) { this.send(p, { t: 'msg', text: 'Pas la place ici.' }); return; }
      const box = w.addDyn(...b, { kind: 'shield', mat: 'metal', hp: 600 });
      this.ents.push({ id: this.entId++, k: 'sh', box, team: p.team, owner: p.id });
      this.events.push({ k: 'bx', id: box.id, b: b.map(r2), kd: 'shield' });
      p.gad--; p.gadCd = 1;
    } else if (g === 'reinforce') {
      if (p.team !== 'def') return;
      const h = w.raycast(p.x, eyeY, p.z, dir[0], dir[1], dir[2], 3.6, (b) => b.bullet && b.kind !== 'prop');
      if (!h || !h.box || h.box.kind !== 'wall') { this.send(p, { t: 'msg', text: 'Vise un mur ordinaire (3,5 m max).' }); return; }
      const b = h.box; b.kind = 'reinf'; b.hp = b.maxhp = 2000; b.st = 'made';
      this.events.push({ k: 'rf', id: b.id });
      p.gad--; p.gadCd = 1;
    } else if (g === 'mine') {
      const fx = p.x + dir[0] * 1.0, fz = p.z + dir[2] * 1.0;
      if (w.collide(fx, p.y + 0.05, fz, 0.3, 0.2)) { this.send(p, { t: 'msg', text: 'Emplacement bloqué.' }); return; }
      this.ents.push({ id: this.entId++, k: 'mi', x: fx, y: p.y, z: fz, team: p.team, owner: p.id });
      p.gad--; p.gadCd = 1;
    } else if (g === 'heal') {
      let tgt = p;
      let bd = 0.45;
      for (const q of this.players.values()) {
        if (!q.alive || q === p || q.team !== p.team) continue;
        const dx = q.x - p.x, dy = q.y + 1 - eyeY, dz = q.z - p.z, L = Math.hypot(dx, dy, dz);
        if (L > 3.5) continue;
        const ang = 1 - (dx * dir[0] + dy * dir[1] + dz * dir[2]) / L;
        if (ang < bd) { bd = ang; tgt = q; }
      }
      const max = OPS[tgt.opChoice].hp;
      if (tgt.hp >= max) { this.send(p, { t: 'msg', text: 'PV déjà au maximum.' }); return; }
      tgt.hp = Math.min(max, tgt.hp + 40);
      this.events.push({ k: 'heal', id: tgt.id, by: p.id });
      p.gad--; p.gadCd = 1.5;
    }
  }

  throwNade(p, kind) {
    if (p.gadCd > 0 || p.swapT > 0.3) return;
    if (kind === 'flash') { if (p.flash <= 0) return; p.flash--; } else { if (p.smoke <= 0) return; p.smoke--; }
    p.gadCd = 0.6;
    const dir = look(p.yaw, p.pitch), ey = this.eye(p);
    this.ents.push({ id: this.entId++, k: 'gr', ty: kind, x: p.x + dir[0] * 0.5, y: ey - 0.1 + dir[1] * 0.5, z: p.z + dir[2] * 0.5, vx: dir[0] * 13, vy: dir[1] * 13 + 2.2, vz: dir[2] * 13, t: kind === 'flash' ? 1.6 : 1.3, team: p.team, owner: p.id });
    this.events.push({ k: 'throw', id: p.id, ty: kind });
  }

  explode(x, y, z, r, o = {}) {
    const w = this.world;
    for (const b of w.boxes) {
      if (!b.alive || b.kind === 'floor' || b.kind === 'solid' || b.kind === 'prop' || b.kind === 'prep') continue;
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      if (b.kind === 'reinf' && !o.hard) continue;
      this.destroyBox(b);
    }
    for (const b of [...w.dynMap.values()]) {
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dy * dy + dz * dz <= r * r) this.destroyBox(b);
    }
    this.events.push({ k: 'ex', x: r2(x), y: r2(y), z: r2(z), r, big: o.big ? 1 : 0 });
    this.noises.push({ x, z, y, t: this.time, team: 'all' });
    if (o.dmg) {
      for (const q of this.players.values()) {
        if (!q.alive || q.team === o.team) continue;
        const d = Math.hypot(q.x - x, q.y + 0.9 - y, q.z - z);
        if (d < o.dmgR) this.damage(o.by || q, q, o.dmg * (1 - d / o.dmgR) + 5, false, null, d);
      }
    }
  }

  updateEnts() {
    const w = this.world;
    for (const e of [...this.ents]) {
      if (e.k === 'ch') {
        e.t -= DT;
        if (e.t <= 0) {
          this.ents.splice(this.ents.indexOf(e), 1);
          const by = this.players.get(e.owner);
          this.explode(e.x - e.nx * 0.35, e.y - e.ny * 0.35, e.z - e.nz * 0.35, 1.9, { hard: e.hard, dmg: 70, dmgR: 2.8, team: e.team, by });
        }
      } else if (e.k === 'mi') {
        for (const q of this.players.values()) {
          if (!q.alive || q.team === e.team) continue;
          if (Math.hypot(q.x - e.x, q.z - e.z) < 0.85 && Math.abs(q.y - e.y) < 0.8) {
            this.ents.splice(this.ents.indexOf(e), 1);
            const by = this.players.get(e.owner);
            this.events.push({ k: 'mine', x: e.x, y: e.y, z: e.z });
            this.damage(by || q, q, 38, false, null, 0);
            q.slow = 4; q.spot = Math.max(q.spot, this.time + 6);
            break;
          }
        }
      } else if (e.k === 'gr') {
        e.vy -= 15 * DT;
        for (const ax of ['x', 'y', 'z']) {
          const v = ax === 'x' ? e.vx : ax === 'y' ? e.vy : e.vz;
          const nx = e.x + (ax === 'x' ? v * DT : 0), ny = e.y + (ax === 'y' ? v * DT : 0), nz = e.z + (ax === 'z' ? v * DT : 0);
          if (w.collide(nx, ny - 0.1, nz, 0.2, 0.1)) {
            if (ax === 'x') e.vx *= -0.35; else if (ax === 'y') { e.vy *= -0.3; e.vx *= 0.8; e.vz *= 0.8; } else e.vz *= -0.35;
          } else { e.x = nx; e.y = ny; e.z = nz; }
        }
        e.t -= DT;
        if (e.t <= 0) {
          this.ents.splice(this.ents.indexOf(e), 1);
          if (e.ty === 'flash') this.popFlash(e); else { this.smokes.push({ x: e.x, y: e.y + 0.3, z: e.z, r: 4.2, t: 12 }); this.events.push({ k: 'smoke', x: r2(e.x), y: r2(e.y + 0.3), z: r2(e.z) }); }
        }
      }
    }
    for (const s of [...this.smokes]) { s.t -= DT; if (s.t <= 0) this.smokes.splice(this.smokes.indexOf(s), 1); }
  }

  popFlash(e) {
    this.events.push({ k: 'fl', x: r2(e.x), y: r2(e.y), z: r2(e.z) });
    for (const q of this.players.values()) {
      if (!q.alive) continue;
      const ey = this.eye(q);
      const dx = e.x - q.x, dy = e.y - ey, dz = e.z - q.z, L = Math.hypot(dx, dy, dz);
      if (L > 15 || L < 0.01) continue;
      if (this.segBlocked(q.x, ey, q.z, e.x, e.y, e.z)) continue;
      const f = look(q.yaw, q.pitch);
      const dot = (dx * f[0] + dy * f[1] + dz * f[2]) / L;
      const t = (0.6 + 3.8 * Math.max(0, (dot + 0.2) / 1.2)) * (1 - L / 18);
      q.blind = Math.max(q.blind, t);
    }
  }

  segBlocked(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return false;
    const h = this.world.raycast(ax, ay, az, dx / L, dy / L, dz / L, L - 0.05, (b) => b.bullet && b.kind !== 'barricade' || b.kind === 'barricade');
    if (h) return true;
    return this.smokeBlocks(ax, ay, az, bx, by, bz);
  }
  smokeBlocks(ax, ay, az, bx, by, bz) {
    for (const s of this.smokes) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz;
      let t = ((s.x - ax) * dx + (s.y - ay) * dy + (s.z - az) * dz) / (L2 || 1); t = Math.max(0, Math.min(1, t));
      const px = ax + dx * t - s.x, py = ay + dy * t - s.y, pz = az + dz * t - s.z;
      if (px * px + py * py + pz * pz < s.r * s.r * 0.8) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- réseau sortant
  flushEvents() {
    if (!this.events.length) return;
    const m = { t: 'ev', e: this.events };
    for (const p of this.humans()) this.send(p, m);
    this.events = [];
  }

  visibleEnemies(team) {
    // renvoie un Set d'ids d'ennemis visibles par l'équipe (LOS partagée + repérage + proximité)
    const vis = new Set();
    const mates = this.alive(team);
    for (const q of this.players.values()) {
      if (!q.alive || q.team === team || q.team === 'spec') continue;
      if (q.spot > this.time) { vis.add(q.id); continue; }
      let seen = false;
      for (const m of mates) {
        const d = Math.hypot(m.x - q.x, m.z - q.z);
        if (d < 4 && Math.abs(m.y - q.y) < 3) { seen = true; break; }
        if (d > 90) continue;
        const ey = this.eye(m);
        for (const dy of [1.55, 1.0, 0.3]) { if (!this.segBlocked(m.x, ey, m.z, q.x, q.y + dy, q.z)) { seen = true; break; } }
        if (seen) break;
      }
      const key = team + q.id;
      if (seen) { q.visUntil.set(team, this.time + 0.5); vis.add(q.id); }
      else if ((q.visUntil.get(team) || 0) > this.time) vis.add(q.id);
    }
    return vis;
  }

  sendSnapshots() {
    const humans = this.humans();
    const common = { t: 's', k: this.tick, st: r2(this.time), ph: this.phase, pt: r2(Math.max(0, this.pt)), rd: this.round };
    const visA = this.phase === PHASE.ACTION || this.phase === PHASE.PREP ? { atk: this.visibleEnemies('atk'), def: this.visibleEnemies('def') } : null;
    const ev = this.events; this.events = [];
    const bomb = { st: this.bomb.st, x: r2(this.bomb.x), y: r2(this.bomb.y), z: r2(this.bomb.z), t: r2(Math.max(0, this.bomb.t)), site: this.bomb.site };
    // plantation en cours
    let prog = null;
    for (const p of this.players.values()) if (p.alive && p.useKind) prog = { k: p.useKind, id: p.id, v: r2(p.useHold / (p.useKind === 'plant' ? RULES.plantTime : RULES.defuseTime)) };
    for (const v of humans) {
      const team = v.team;
      const pl = [];
      for (const p of this.players.values()) {
        if (p.team === 'spec') continue;
        const mate = p.team === team || team === 'spec';
        if (!mate && (!visA || !visA[team].has(p.id) || !p.alive)) { pl.push({ id: p.id, a: p.alive ? 1 : 0, hid: 1 }); continue; }
        pl.push({ id: p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z), yw: r2(p.yaw), pt: r2(p.pitch), a: p.alive ? 1 : 0, cr: p.cr, hp: mate ? Math.round(p.hp) : undefined, w: p.weps[p.slot], rl: p.reloadT > 0 ? 1 : 0, fr: p.firing > 0 ? 1 : 0, ad: p.ads ? 1 : 0, mv: r2(Math.hypot(p.vx, p.vz)), sp: p.spot > this.time ? 1 : 0, dr: p.droneOn ? 1 : 0, u: p.useKind ? 1 : 0 });
      }
      const ents = [];
      for (const e of this.ents) {
        if (e.k === 'mi' && e.team !== team) continue;
        if (e.k === 'sh') continue;
        ents.push({ id: e.id, k: e.k, ty: e.ty, x: r2(e.x), y: r2(e.y), z: r2(e.z), t: e.t !== undefined ? r2(e.t) : undefined, nx: e.nx, ny: e.ny, nz: e.nz });
      }
      const me = {
        seq: v.lastSeq, x: r2(v.x), y: r2(v.y), z: r2(v.z), vx: r2(v.vx), vz: r2(v.vz), vy: r2(v.vy), og: v.og ? 1 : 0, cr: v.cr,
        hp: Math.round(v.hp), maxhp: v.opChoice ? OPS[v.opChoice].hp : 100, al: v.alive ? 1 : 0, sl: v.slot, w: v.weps, am: v.ammo.map(a => [a.mag, a.res]), rl: v.reloadT > 0 ? r2(v.reloadT) : 0, rls: v.reloadShell ? 1 : 0,
        gad: v.gad, fl: v.flash, sm: v.smoke, bl: r2(Math.max(0, v.blind)), slow: v.slow > 0 ? 1 : 0, sw: r2(Math.max(0, v.swapT)),
        use: v.useKind ? { k: v.useKind, v: r2(v.useHold / (v.useKind === 'plant' ? RULES.plantTime : RULES.defuseTime)) } : null, tm: v.team, op: v.opChoice, dr: v.droneOn && v.drone ? { x: r2(v.drone.x), y: r2(v.drone.y), z: r2(v.drone.z), yw: r2(v.drone.yaw), pt: r2(v.drone.pitch) } : null,
      };
      // état des ouvertures (portes/barricades) : envoyé à faible cadence pour resynchroniser
      const msg = { ...common, pl, ents, bomb, prog, me, sm: this.smokes.map(s => [r2(s.x), r2(s.y), r2(s.z), s.r, r2(s.t)]), sc: this.score, dc: this.deadDyn };
      if (this.snapN % 10 === 0) msg.op = this.world.openingState();
      if (ev.length) msg.ev = ev;
      this.send(v, msg);
    }
    this.snapN++;
  }
}

// ---------------------------------------------------------------- utilitaires
export function look(yaw, pitch, spread = 0) {
  if (spread) {
    // bruit approx. gaussien
    const g = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    yaw += g() * spread; pitch += g() * spread;
  }
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

export function parts(x, y, z, cr) {
  const H = cr ? PLAYER.hc : PLAYER.h;
  return [
    { n: 'head', b: { x0: x - 0.16, x1: x + 0.16, y0: y + H - 0.26, y1: y + H, z0: z - 0.16, z1: z + 0.16 } },
    { n: 'torso', b: { x0: x - 0.27, x1: x + 0.27, y0: y + H - 0.95, y1: y + H - 0.26, z0: z - 0.22, z1: z + 0.22 } },
    { n: 'leg', b: { x0: x - 0.24, x1: x + 0.24, y0: y, y1: y + H - 0.95, z0: z - 0.2, z1: z + 0.2 } },
  ];
}

function matCode(m) { return { concrete: 1, brick: 2, plaster: 3, wood: 4, metal: 5, tile: 6, plaster2: 3, stair: 1 }[m] || 1; }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
