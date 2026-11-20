'use strict';
// Moteur des MISSIONS 3D : cartes avec PNJ à manipuler, disparitions, enquêtes, accusations, score de noirceur.
const Maps = require('./public/maps.js');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const cleanText = (s, n = 200) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, n);
const r1 = v => Math.round(v * 10) / 10;
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

const COLOR_NAMES = {
  '#0b0b12': 'noir de jais', '#17151c': 'noir', '#3b2a20': 'brun', '#dfe3ee': 'argenté', '#c2255c': 'rose sombre', '#e8590c': 'orange', '#1c7ed6': 'bleu', '#2f9e44': 'vert', '#862e9c': 'violet', '#f1c40f': 'blond',
  '#c1121f': 'rouge', '#3b5bdb': 'bleu roi', '#7048e8': 'violet', '#74c0fc': 'bleu glacier', '#f08c00': 'ambre', '#e64980': 'rose', '#e8c15a': 'doré',
};
const ARCH_COL = {
  stratege: { hair: '#17151c', accent: '#c1121f' }, vengeur: { hair: '#0b0b12', accent: '#3b5bdb' }, sourire: { hair: '#dfe3ee', accent: '#7048e8' },
  reine: { hair: '#161a2e', accent: '#74c0fc' }, ombre: { hair: '#201a30', accent: '#7048e8' }, prodige: { hair: '#c2255c', accent: '#f08c00' },
};
COLOR_NAMES['#161a2e'] = 'noir bleuté'; COLOR_NAMES['#201a30'] = 'noir violacé';
const lookColors = look => Object.assign({}, ARCH_COL[(look || {}).arch] || ARCH_COL.stratege, look || {});
const cname = hex => COLOR_NAMES[String(hex || '').toLowerCase()] || 'indéfinissable';
const SCENTS = ['jasmin', 'santal', 'menthe', 'cuir', 'vanille', 'agrumes', 'fumée', 'lavande'];

const ACT = {
  charm: { dur: 2.5, cost: 1, kind: 'npc' },
  probe: { dur: 3, cost: 1, kind: 'npc' },
  rumor: { dur: 3, cost: 2, kind: 'npc', dark: true },
  intimidate: { dur: 3, cost: 2, kind: 'npc', dark: true },
  blackmail: { dur: 4, cost: 2, kind: 'npc', dark: true },
  disappear: { dur: 7, cost: 4, kind: 'npc', dark: true },
  clean: { dur: 4, cost: 1, kind: 'scene', dark: true },
  plant: { dur: 3, cost: 2, kind: 'scene', dark: true },
  investigate: { dur: 3, cost: 0, kind: 'scene' },
  smell: { dur: 2, cost: 1, kind: 'player' },
};
const CHARM_GAIN = { trusting: 22, loyal: 18, ambitious: 12, paranoid: 8, cowardly: 16, authority: 6 };
const NOIR = { rumor: 2, intimidate: 2, blackmail: 4, disappear: 8, clean: 1, plant: 4, spy: 0 };
const REACH = { npc: 2.8, scene: 3.6, player: 2.9 };
const MAX_ENERGY = 10, ENERGY_REGEN = 4.5, SPEED = 5.2, SPRINT = 7.4;
const DISCOVER_DELAY = process.env.CN_DEBUG ? 6000 : 30000, INVESTIGATE_TIME = process.env.CN_DEBUG ? 3000 : 12000;
const DEBUG = !!process.env.CN_DEBUG;

module.exports = function createMission(host) {
  const M = { phase: 'off', mapId: 'lycee', duration: 600, t0: 0, endAt: 0, players: new Map(), npcs: [], scenes: [], nextScene: 1, evIdx: 0, blackoutUntil: 0, lunchUntil: 0, log: [], final: null, briefEnd: 0 };
  let iv = null, lastTick = 0, regenAcc = 0, spreadAcc = 0, decayAcc = 0, snapAcc = 0, meAcc = 0, stateDirty = true;
  const map = () => Maps.get(M.mapId);
  const send = (id, obj) => host.sendUser(id, obj);
  const sendAll = obj => { for (const mp of M.players.values()) send(mp.id, obj); };
  const npcById = id => M.npcs.find(n => n.id === id);
  const now = () => Date.now();
  const sys = (id, text) => send(id, { t: 'm_chat', kind: 'sys', text });
  const sysAll = text => sendAll({ t: 'm_chat', kind: 'sys', text });
  const banner = (text, kind = 'event') => { sendAll({ t: 'm_event', text, kind }); M.log.push({ t: M.phase === 'play' ? Math.round((now() - M.t0) / 1000) : 0, text }); };

  // ------------------------------------------------------------ cycle de vie
  function newMP(u) {
    const look = u.look || {};
    return {
      id: u.id, name: u.name, user: u, look, connected: u.connected,
      x: 0, z: 0, ry: 0, mv: false, lastPos: now(), energy: 6, noir: 0, expo: 0, lucid: 0, falseAcc: 0, correct: 0, heat: 0, custodyUntil: 0,
      missions: [], intel: [], clues: [], known: {}, busy: null, alibi: 0, servants: new Set(), lookouts: [], scent: pick(SCENTS), investigatedScenes: new Set(),
      stats: { disappear: 0, charm: 0, probe: 0, rumor: 0, intimidate: 0, blackmail: 0, plant: 0, clean: 0, investigate: 0, accusedRight: 0, accusedWrong: 0, framed: 0 },
      deeds: [], lastMe: '',
    };
  }

  function buildNpcs() {
    M.npcs = map().npcs.map(d => {
      const [x, z] = map().nodes[d.start];
      return { id: d.id, name: d.name, role: d.role, pers: d.pers, secret: d.secret, authority: !!d.authority, look: d.look, haunts: d.haunts, x, z, ry: 0, node: d.start, path: [], wait: rnd(1, 6), moving: false,
        gone: false, trust: {}, susp: {}, fear: {}, opinion: {}, servantOf: 0, obey: {}, task: null, busyUntil: 0, scaredUntil: 0, knows: [], investigating: null, forceDest: null };
    });
  }

  function genMissions(mp) {
    const npcs = M.npcs.filter(n => !n.authority);
    const others = [...M.players.values()].filter(p => p.id !== mp.id);
    const used = new Set(); const out = [];
    const free = () => { const c = npcs.filter(n => !used.has(n.id)); const n = pick(c.length ? c : npcs); used.add(n.id); return n; };
    const v = free(); out.push({ id: 'm1', type: 'vanish', npc: v.id, reward: 12, text: `Fais disparaître ${v.name} (${v.role}).` });
    const t2 = pick(['secret', 'loyal', 'servants', 'rumor'].filter(x => x !== 'rumor' || others.length));
    if (t2 === 'secret') { const n = free(); out.push({ id: 'm2', type: 'secret', npc: n.id, reward: 8, text: `Découvre le secret de ${n.name}.` }); }
    else if (t2 === 'loyal') out.push({ id: 'm2', type: 'loyal', n: 3, reward: 10, text: 'Rends 3 personnes fidèles (confiance ≥ 70).' });
    else if (t2 === 'servants') out.push({ id: 'm2', type: 'servants', n: 2, reward: 10, text: 'Asservis 2 PNJ en même temps par le chantage.' });
    else { const o = pick(others); out.push({ id: 'm2', type: 'rumor', pid: o.id, reward: 8, text: `Fais circuler une rumeur sur ${o.name}.` }); }
    if (others.length && Math.random() < 0.6) { const o = pick(others); out.push({ id: 'm3', type: 'frame', pid: o.id, reward: 12, text: `Fais accuser à tort ${o.name} grâce à une fausse preuve.` }); }
    else out.push({ id: 'm3', type: 'ghost', reward: 10, text: 'Finis la partie sans jamais être démasqué(e) et sans convocation.' });
    for (const m of out) m.done = false;
    mp.missions = out;
  }

  function open(users) {
    stop(); M.phase = 'lobby'; M.players.clear(); M.final = null;
    for (const u of users) if (u.connected) M.players.set(u.id, newMP(u));
    broadcastState(); startTicker();
  }
  function stop() { if (iv) clearInterval(iv); iv = null; M.phase = 'off'; M.players.clear(); host.setInGame(false); }
  function close() { stop(); }
  function startTicker() { if (iv) return; lastTick = now(); iv = setInterval(tick, 100); }

  function startMatch() {
    if (M.phase !== 'lobby' && M.phase !== 'results') return;
    const users = host.getUsers().filter(u => u.connected);
    M.players.clear(); for (const u of users) M.players.set(u.id, newMP(u));
    buildNpcs(); M.scenes = []; M.nextScene = 1; M.evIdx = 0; M.blackoutUntil = 0; M.lunchUntil = 0; M.log = []; M.final = null;
    let i = 0;
    for (const mp of M.players.values()) { const [x, z] = map().spawns[i++ % map().spawns.length]; mp.x = x; mp.z = z; genMissions(mp); }
    for (const n of M.npcs) for (const mp of M.players.values()) { n.trust[mp.id] = 15 + (n.pers === 'trusting' ? 10 : 0); n.susp[mp.id] = 0; n.fear[mp.id] = 0; }
    M.phase = 'brief'; M.briefEnd = now() + 9000; host.setInGame(true);
    sendAll({ t: 'm_brief', map: M.mapId, secs: 9 });
    broadcastState(); pushMe(true);
  }

  function beginPlay() {
    M.phase = 'play'; M.t0 = now(); M.endAt = M.t0 + M.duration * 1000;
    banner(`🕶 L'événement commence : ${map().name}. Vous avez ${Math.round(M.duration / 60)} minutes.`);
    broadcastState();
  }

  // ------------------------------------------------------------ état public
  function areaName(x, z) { const a = Maps.areaAt(map(), x, z); return a ? a.name : 'Extérieur'; }
  function publicState() {
    return {
      t: 'm_state', phase: M.phase, map: M.mapId, mapName: map().name, duration: M.duration, host: host.hostId(),
      endsIn: M.phase === 'play' ? Math.max(0, M.endAt - now()) : 0, blackout: M.blackoutUntil > now(), maps: Maps.list(),
      players: [...M.players.values()].map(mp => ({ id: mp.id, name: mp.name, look: mp.look, on: mp.connected, custody: mp.custodyUntil > now() })),
      scenes: M.scenes.filter(s => s.discovered).map(s => ({ id: s.id, x: r1(s.x), z: r1(s.z), name: s.name, role: s.role, area: s.area, solved: !!s.solved })),
    };
  }
  function broadcastState() { sendAll(publicState()); }

  function npcPrivate(mp) {
    const o = {};
    for (const n of M.npcs) {
      if (n.gone) continue;
      const knownSecret = mp.intel.some(i => i.npc === n.id && i.kind === 'secret');
      o[n.id] = { trust: Math.round(n.trust[mp.id] || 0), susp: Math.round(n.susp[mp.id] || 0), fear: Math.round(n.fear[mp.id] || 0), servant: n.servantOf === mp.id, otherServant: n.servantOf && n.servantOf !== mp.id, secret: knownSecret ? n.secret : null, obey: (n.obey[mp.id] || 0) > now() };
    }
    return o;
  }
  function pushMe(force) {
    for (const mp of M.players.values()) {
      const me = {
        t: 'm_me', energy: r1(mp.energy), noir: mp.noir, heat: Math.round(mp.heat), expo: mp.expo, lucid: mp.lucid, scent: mp.scent, alibi: mp.alibi, custody: mp.custodyUntil > now(),
        missions: mp.missions.map(m => ({ id: m.id, type: m.type, npc: m.npc, pid: m.pid, text: m.text, done: m.done, reward: m.reward })), intel: mp.intel.slice(-40), clues: mp.clues.slice(-40), known: mp.known,
        servants: [...mp.servants], npcs: npcPrivate(mp),
      };
      const s = JSON.stringify(me);
      if (force || s !== mp.lastMe) { mp.lastMe = s; send(mp.id, me); }
    }
  }
  function snapshot() {
    const t = now();
    sendAll({
      t: 'm_snap',
      p: [...M.players.values()].map(mp => [mp.id, r1(mp.x), r1(mp.z), Math.round(mp.ry * 100) / 100, (mp.mv ? 1 : 0) | (mp.busy ? 2 : 0) | (mp.custodyUntil > t ? 4 : 0)]),
      n: M.npcs.map(n => [n.id, r1(n.x), r1(n.z), Math.round(n.ry * 100) / 100, (n.gone ? 1 : 0) | (n.moving ? 2 : 0) | (n.scaredUntil > t ? 4 : 0) | (n.busyUntil > t ? 8 : 0) | (n.investigating ? 16 : 0)]),
    });
  }

  // ------------------------------------------------------------ boucle
  function tick() {
    const t = now(), dt = Math.min(0.25, (t - lastTick) / 1000); lastTick = t;
    if (M.phase === 'brief') { if (t >= M.briefEnd) beginPlay(); return; }
    if (M.phase !== 'play') return;
    for (const mp of M.players.values()) {
      if (mp.busy && t >= mp.busy.until) finishAction(mp);
      mp.lookouts = mp.lookouts.filter(x => x.until > t);
    }
    updateNpcs(dt, t);
    for (const sc of M.scenes) {
      if (!sc.discovered && t >= sc.discoverAt) discoverScene(sc);
    }
    regenAcc += dt; if (regenAcc >= ENERGY_REGEN) { regenAcc = 0; for (const mp of M.players.values()) mp.energy = Math.min(MAX_ENERGY, mp.energy + 1); }
    decayAcc += dt; if (decayAcc >= 2.5) { decayAcc = 0; for (const mp of M.players.values()) mp.heat = Math.max(0, mp.heat - 1); }
    spreadAcc += dt; if (spreadAcc >= 5) { spreadAcc = 0; spreadRumors(); reportWitnesses(); }
    // événements programmés
    const evs = map().events;
    while (M.evIdx < evs.length && (t - M.t0) / 1000 >= evs[M.evIdx].at * M.duration) fireEvent(evs[M.evIdx++]);
    if (M.blackoutUntil && t >= M.blackoutUntil) { M.blackoutUntil = 0; banner('💡 Le courant est rétabli.'); broadcastState(); }
    // état des joueurs
    for (const mp of M.players.values()) {
      if (mp.heat >= 100 && mp.custodyUntil < t) custody(mp);
    }
    snapAcc += dt; if (snapAcc >= 0.1) { snapAcc = 0; snapshot(); }
    meAcc += dt; if (meAcc >= 0.5) { meAcc = 0; pushMe(false); }
    if (t >= M.endAt) endMatch();
  }

  function fireEvent(ev) {
    banner(ev.text);
    const t = now();
    if (ev.id === 'blackout') { M.blackoutUntil = t + (ev.dur || 40) * 1000; broadcastState(); }
    else if (ev.id === 'lunch') M.lunchUntil = t + (ev.dur || 60) * 1000;
    else if (ev.id === 'locker') { for (const mp of M.players.values()) if (mp.heat > 20) { mp.heat += 8; sys(mp.id, '🔦 Le contrôle t\'a mis sous pression (+8 chaleur).'); } }
    else if (ev.id === 'inspection') {
      for (const mp of M.players.values()) if (mp.heat >= 30) { mp.heat += 10; sys(mp.id, '🕴 L\'inspection t\'a repéré(e) (+10 chaleur).'); }
      for (const sc of M.scenes) if (sc.discovered && !sc.investigated) concludeInvestigation(sc, true);
    }
  }

  // ------------------------------------------------------------ PNJ
  function updateNpcs(dt, t) {
    const m = map();
    for (const n of M.npcs) {
      if (n.gone) continue;
      if (n.busyUntil > t) { n.moving = false; continue; }
      let dest = null;
      // autorité : enquête sur les scènes découvertes
      if (n.authority) {
        if (n.investigating) {
          n.moving = false;
          if (t >= n.investigating.until) { const sc = n.investigating.scene; n.investigating = null; concludeInvestigation(sc, false); }
          continue;
        }
        const sc = M.scenes.find(s => s.discovered && !s.investigated && !s.solved);
        if (sc) {
          dest = sc.node;
          if (dist(n.x, n.z, sc.x, sc.z) < 3.2) { n.investigating = { scene: sc, until: t + INVESTIGATE_TIME }; sysAll(`🕵 ${n.name} commence à enquêter près de ${sc.area}…`); continue; }
        }
      }
      if (n.task && n.task.until < t) n.task = null;
      if (!dest && n.task) dest = n.task.node;
      if (!dest && n.forceDest && n.forceDest.until > t) dest = n.forceDest.node;
      if (!n.path.length) {
        if (dest && n.node !== dest) n.path = Maps.path(m, n.node, dest).slice(1);
        else if (n.wait > 0 && !dest) { n.wait -= dt; n.moving = false; continue; }
        else if (!dest) {
          let d;
          if (M.lunchUntil > t && !n.authority && !n.task) d = pick(m.gather.lunch);
          else d = pick(n.haunts);
          n.wait = rnd(3, 9); if (d !== n.node) n.path = Maps.path(m, n.node, d).slice(1);
        } else { n.moving = false; continue; }
      }
      if (!n.path.length) { n.moving = false; continue; }
      const [tx, tz] = m.nodes[n.path[0]], sp = (n.authority ? 1.7 : 1.35) * dt, d = dist(n.x, n.z, tx, tz);
      if (d <= sp) { n.x = tx; n.z = tz; n.node = n.path.shift(); n.moving = n.path.length > 0; }
      else { n.ry = Math.atan2(tx - n.x, tz - n.z); n.x += ((tx - n.x) / d) * sp; n.z += ((tz - n.z) / d) * sp; n.moving = true; }
    }
  }

  // rumeurs : les PNJ proches partagent leurs soupçons ; un PNJ très méfiant dénonce
  function spreadRumors() {
    for (const a of M.npcs) {
      if (a.gone) continue;
      for (const b of M.npcs) {
        if (b === a || b.gone || dist(a.x, a.z, b.x, b.z) > 6) continue;
        for (const pid of Object.keys(a.susp)) { const d = (a.susp[pid] - (b.susp[pid] || 0)) * 0.1; if (d > 0.5) b.susp[pid] = (b.susp[pid] || 0) + d; }
      }
    }
    for (const n of M.npcs) {
      if (n.gone || n.servantOf) continue;
      for (const [pid, v] of Object.entries(n.susp)) {
        if (v >= 70 && !(n.denounced && n.denounced[pid])) {
          n.denounced = n.denounced || {}; n.denounced[pid] = true;
          const mp = M.players.get(Number(pid)); if (!mp) continue;
          mp.heat += 12; sys(mp.id, `🗣 ${n.name} se méfie ouvertement de toi et t'a dénoncé(e) (+12 chaleur).`);
        }
      }
    }
  }
  function reportWitnesses() {
    const t = now();
    for (const n of M.npcs) {
      if (n.gone) continue;
      for (const k of n.knows) {
        if (k.reported || t - k.when < 20000) continue;
        k.reported = true;
        const mp = M.players.get(k.pid); if (!mp) continue;
        const p = clamp(0.9 - (n.trust[mp.id] || 0) / 130, 0.1, 0.9);
        if (n.servantOf === mp.id || Math.random() > p) continue;
        mp.heat += 18; sys(mp.id, `📢 Un témoin (${n.name}) a parlé de ce que tu as fait (+18 chaleur).`);
        if (k.sceneId) { const sc = M.scenes.find(s => s.id === k.sceneId); if (sc) sc.clues.push({ id: 'c' + (sc.clues.length + 1) + sc.id, attr: 'witness', real: true, by: mp.id, ptsTo: mp.id, removed: false, text: `Un témoin affirme avoir vu quelqu'un sortir de la zone` }); }
      }
    }
  }

  // ------------------------------------------------------------ témoins & chaleur
  function witnessesOf(actor, x, z, exclude = []) {
    const r = M.blackoutUntil > now() ? 4.5 : 9;
    const npcs = M.npcs.filter(n => !n.gone && !exclude.includes(n.id) && n.servantOf !== actor.id && dist(n.x, n.z, x, z) <= r);
    const players = [...M.players.values()].filter(p => p.id !== actor.id && p.connected && !exclude.includes('p' + p.id) && dist(p.x, p.z, x, z) <= r);
    return { npcs, players };
  }
  function darkWitness(actor, x, z, exclude, heatGain, what) {
    const w = witnessesOf(actor, x, z, exclude);
    for (const n of w.npcs) { n.knows.push({ pid: actor.id, kind: what, when: now(), reported: false }); n.susp[actor.id] = (n.susp[actor.id] || 0) + 12; }
    for (const p of w.players) { sys(p.id, `👁 Tu as vu ${actor.name} faire quelque chose de louche.`); p.intel.push({ id: 'w' + now(), kind: 'witness', text: `Tu as vu ${actor.name} ${what} près de ${areaName(x, z)}.` }); }
    if (w.npcs.length || w.players.length) actor.heat += heatGain;
    return w;
  }
  function custody(mp) {
    mp.custodyUntil = now() + 25000; mp.heat = 50; mp.noir = Math.max(0, mp.noir - 15); mp.expo++;
    for (const nid of mp.servants) { const n = npcById(nid); if (n) { n.servantOf = 0; n.obey[mp.id] = 0; } }
    mp.servants.clear();
    sys(mp.id, '🚨 CONVOCATION : trop de soupçons ! Tu es sous surveillance (lent 25 s), −15 noirceur, tes serviteurs t\'abandonnent.');
    banner(`🚨 ${mp.name} est convoqué(e) par la direction !`);
    mp.deeds.push('Convoqué(e) par la direction (trop de chaleur)'); broadcastState();
  }

  // ------------------------------------------------------------ actions
  function startAction(mp, m) {
    if (M.phase !== 'play') return;
    const def = ACT[m.a]; if (!def) return;
    const t = now();
    if (mp.busy) return sys(mp.id, 'Tu es déjà occupé(e).');
    if (mp.energy < def.cost) return sys(mp.id, '⚡ Pas assez d\'énergie d\'influence.');
    const b = { a: m.a, until: t + def.dur * 1000, sx: mp.x, sz: mp.z, p: {} };
    if (def.kind === 'npc') {
      const n = npcById(m.npc); if (!n || n.gone) return;
      if (dist(mp.x, mp.z, n.x, n.z) > REACH.npc) return sys(mp.id, 'Trop loin de lui/elle.');
      if (n.busyUntil > t) return sys(mp.id, `${n.name} est occupé(e) avec quelqu'un.`);
      if (n.authority && ['intimidate', 'blackmail', 'disappear'].includes(m.a)) return sys(mp.id, `${n.name} est intouchable.`);
      b.npc = n.id;
      if (m.a === 'rumor') {
        const tp = m.target || {};
        if (tp.type === 'player') { if (!M.players.has(tp.id) || tp.id === mp.id) return sys(mp.id, 'Cible de rumeur invalide.'); }
        else if (tp.type === 'npc') { if (!npcById(tp.id) || tp.id === n.id) return sys(mp.id, 'Cible de rumeur invalide.'); }
        else return sys(mp.id, 'Choisis la cible de la rumeur.');
        b.p.target = { type: tp.type, id: tp.id }; b.p.claim = ['tricheur', 'voleur', 'violent', 'espion'].includes(m.claim) ? m.claim : 'tricheur';
        if ((n.trust[mp.id] || 0) < 10) return sys(mp.id, `${n.name} ne te fait pas assez confiance pour t'écouter (confiance < 10).`);
      }
      if (m.a === 'blackmail' && !mp.intel.some(i => i.npc === n.id && i.kind === 'secret')) return sys(mp.id, 'Il te faut d\'abord découvrir son secret (Sonder).');
      if (m.a === 'disappear') {
        const w = witnessesOf(mp, n.x, n.z, [n.id]);
        const lookout = mp.lookouts.some(l => dist(l.x, l.z, n.x, n.z) < 16);
        if ((w.npcs.length || w.players.length) && !lookout) return sys(mp.id, '👀 Trop de monde autour : il faut isoler la cible (ou poster un guetteur).');
      }
      n.busyUntil = b.until; n.moving = false; n.ry = Math.atan2(mp.x - n.x, mp.z - n.z);
    } else if (def.kind === 'scene') {
      const sc = M.scenes.find(s => s.id === m.scene); if (!sc) return;
      if (dist(mp.x, mp.z, sc.x, sc.z) > REACH.scene) return sys(mp.id, 'Trop loin de la scène.');
      b.scene = sc.id;
      if (m.a === 'plant') {
        const tp = M.players.get(m.target); if (!tp || tp.id === mp.id) return sys(mp.id, 'Choisis un joueur à incriminer.');
        const attr = ['hair', 'fibre', 'scent'].includes(m.attr) ? m.attr : 'hair';
        if (attr === 'scent' && !(mp.known[tp.id] && mp.known[tp.id].scent)) return sys(mp.id, 'Tu ne connais pas son parfum (utilise Sentir).');
        b.p.target = tp.id; b.p.attr = attr;
      }
    } else if (def.kind === 'player') {
      const p = M.players.get(m.player); if (!p || p.id === mp.id) return;
      if (dist(mp.x, mp.z, p.x, p.z) > REACH.player) return sys(mp.id, 'Trop loin.');
      b.player = p.id;
    }
    mp.energy -= def.cost; mp.busy = b;
    send(mp.id, { t: 'm_busy', a: m.a, dur: def.dur, npc: b.npc || null });
    pushMe(true);
  }
  function cancelAction(mp, why, refund = true) {
    if (!mp.busy) return;
    const n = mp.busy.npc ? npcById(mp.busy.npc) : null; if (n) n.busyUntil = 0;
    if (refund) mp.energy = Math.min(MAX_ENERGY, mp.energy + (ACT[mp.busy.a] || { cost: 0 }).cost);
    mp.busy = null; send(mp.id, { t: 'm_busy', a: null }); if (why) sys(mp.id, why);
  }
  function result(mp, text, good = true) { send(mp.id, { t: 'm_result', text, good }); }
  const trustOf = (n, mp) => n.trust[mp.id] || 0;
  const addTrust = (n, mp, v) => { n.trust[mp.id] = clamp((n.trust[mp.id] || 0) + v, 0, 100); };
  function deed(mp, text) { mp.deeds.push(`${fmtT()} — ${text}`); }
  const fmtT = () => { const s = Math.round((now() - M.t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  function finishAction(mp) {
    const b = mp.busy; mp.busy = null;
    const n = b.npc ? npcById(b.npc) : null; if (n) n.busyUntil = 0;
    send(mp.id, { t: 'm_busy', a: null });
    if (n && n.gone) return;
    if (n && dist(mp.x, mp.z, n.x, n.z) > REACH.npc + 1.5) return result(mp, 'Tu t\'es éloigné(e) : action interrompue.', false);
    switch (b.a) {
      case 'charm': {
        const g = (CHARM_GAIN[n.pers] || 12) * rnd(0.85, 1.15); addTrust(n, mp, g); n.susp[mp.id] = Math.max(0, (n.susp[mp.id] || 0) - 5); mp.stats.charm++;
        result(mp, `💬 ${n.name} s'ouvre à toi. Confiance +${Math.round(g)} (→ ${Math.round(trustOf(n, mp))}).`);
        if (n.pers === 'paranoid' && trustOf(n, mp) < 30) result(mp, `${n.name} reste sur ses gardes…`, false);
        break;
      }
      case 'probe': {
        mp.stats.probe++;
        const ch = 0.3 + trustOf(n, mp) / 140 + (n.fear[mp.id] || 0) / 220 - (n.susp[mp.id] || 0) / 220;
        if (Math.random() > ch) { n.susp[mp.id] = (n.susp[mp.id] || 0) + 8; addTrust(n, mp, -3); return result(mp, `${n.name} se méfie de tes questions (suspicion +8).`, false); }
        const hasSecret = mp.intel.some(i => i.npc === n.id && i.kind === 'secret');
        const witnessed = n.knows.find(k => k.pid !== mp.id);
        if (!hasSecret && (trustOf(n, mp) >= 35 || Math.random() < 0.35)) {
          mp.intel.push({ id: 'i' + now(), kind: 'secret', npc: n.id, text: `${n.name} ${n.secret}.` });
          result(mp, `🔎 Secret découvert : ${n.name} ${n.secret}.`); deed(mp, `a découvert le secret de ${n.name}`);
        } else if (witnessed && Math.random() < 0.6) {
          const who = M.players.get(witnessed.pid);
          mp.intel.push({ id: 'i' + now(), kind: 'witness', npc: n.id, text: `${n.name} a vu ${who ? who.name : 'quelqu\'un'} faire quelque chose de suspect.` });
          result(mp, `🔎 ${n.name} a vu ${who ? who.name : 'quelqu\'un'} faire quelque chose de suspect…`);
        } else {
          const rel = Object.entries(n.opinion).sort((a, c) => a[1] - c[1])[0];
          const other = pick(M.npcs.filter(o => o !== n && !o.gone && !o.authority));
          const txt = rel && rel[1] < -10 ? `${n.name} se méfie de ${(npcById(rel[0]) || other).name}.` : `${n.name} apprécie ${other.name}.`;
          mp.intel.push({ id: 'i' + now(), kind: 'relation', npc: n.id, text: txt }); result(mp, '🔎 ' + txt);
        }
        break;
      }
      case 'rumor': {
        mp.stats.rumor++; const tg = b.p.target; let name;
        if (tg.type === 'player') { const tp = M.players.get(tg.id); name = tp.name; n.susp[tp.id] = (n.susp[tp.id] || 0) + 28; }
        else { const tn = npcById(tg.id); name = tn.name; n.opinion[tn.id] = (n.opinion[tn.id] || 0) - 28; }
        mp.noir += NOIR.rumor; deed(mp, `a répandu une rumeur (« ${b.p.claim} ») sur ${name} auprès de ${n.name}`);
        darkWitness(mp, n.x, n.z, [n.id], 3, 'chuchoter à quelqu\'un');
        result(mp, `📢 ${n.name} est convaincu(e) : ${name} serait un ${b.p.claim}. (+${NOIR.rumor} noirceur)`);
        checkMissions(mp, { type: 'rumor', target: tg });
        break;
      }
      case 'intimidate': {
        mp.stats.intimidate++; n.fear[mp.id] = clamp((n.fear[mp.id] || 0) + 40, 0, 100); n.susp[mp.id] = (n.susp[mp.id] || 0) + 20; n.obey[mp.id] = now() + 90000; n.scaredUntil = now() + 8000;
        mp.noir += NOIR.intimidate; deed(mp, `a intimidé ${n.name}`);
        darkWitness(mp, n.x, n.z, [n.id], 8, 'menacer quelqu\'un');
        result(mp, `😨 ${n.name} tremble et t'obéira pendant 90 s. (+${NOIR.intimidate} noirceur)`);
        break;
      }
      case 'blackmail': {
        mp.stats.blackmail++;
        const ch = 0.2 + (trustOf(n, mp) + (n.fear[mp.id] || 0) * 1.2) / 100;
        if (Math.random() > ch) { n.susp[mp.id] = (n.susp[mp.id] || 0) + 25; addTrust(n, mp, -10); mp.heat += 4; return result(mp, `${n.name} refuse et te regarde avec haine (suspicion +25).`, false); }
        if (n.servantOf && n.servantOf !== mp.id) { const old = M.players.get(n.servantOf); if (old) { old.servants.delete(n.id); sys(old.id, `${n.name} a été retourné(e) par un rival : tu perds un serviteur !`); } }
        n.servantOf = mp.id; n.obey[mp.id] = Infinity; mp.servants.add(n.id); n.susp[mp.id] = (n.susp[mp.id] || 0) + 15;
        mp.noir += NOIR.blackmail; deed(mp, `a fait chanter ${n.name}`);
        darkWitness(mp, n.x, n.z, [n.id], 8, 'faire chanter quelqu\'un');
        result(mp, `⛓ ${n.name} est désormais à ton service. (+${NOIR.blackmail} noirceur)`);
        checkMissions(mp, { type: 'servants' });
        break;
      }
      case 'disappear': return doDisappear(mp, n);
      case 'clean': {
        const sc = M.scenes.find(s => s.id === b.scene); if (!sc) return;
        const clue = sc.clues.find(c => !c.removed && c.ptsTo === mp.id);
        if (!clue) return result(mp, 'Il n\'y a rien d\'accablant à effacer ici.', false);
        clue.removed = true; mp.noir += NOIR.clean; mp.stats.clean++; deed(mp, `a effacé une trace sur la scène de ${sc.name}`);
        darkWitness(mp, sc.x, sc.z, [], 3, 'effacer des traces');
        result(mp, `🧽 Trace effacée : « ${clue.text} ». (+${NOIR.clean} noirceur)`); break;
      }
      case 'plant': {
        const sc = M.scenes.find(s => s.id === b.scene); if (!sc) return;
        const tp = M.players.get(b.p.target), clue = clueFor(tp, b.p.attr, false, mp.id, sc);
        sc.clues.push(clue); sc.planted = sc.planted || {}; sc.planted[tp.id] = mp.id;
        mp.noir += NOIR.plant; mp.stats.plant++; deed(mp, `a planté une fausse preuve contre ${tp.name} sur la scène de ${sc.name}`);
        darkWitness(mp, sc.x, sc.z, [], 4, 'déposer quelque chose');
        result(mp, `🎭 Fausse preuve déposée : « ${clue.text} » → ${tp.name}. (+${NOIR.plant} noirceur)`); break;
      }
      case 'investigate': {
        const sc = M.scenes.find(s => s.id === b.scene); if (!sc) return;
        mp.stats.investigate++;
        if (!sc.discovered) discoverScene(sc);
        const live = sc.clues.filter(c => !c.removed);
        if (!mp.investigatedScenes.has(sc.id)) { mp.investigatedScenes.add(sc.id); mp.lucid++; }
        for (const c of live) if (!mp.clues.some(x => x.id === c.id)) mp.clues.push({ id: c.id, scene: sc.id, sceneName: sc.name, text: c.text, attr: c.attr });
        result(mp, live.length ? `🔍 ${live.length} indice(s) relevé(s) sur la scène de ${sc.name} (voir ton journal).` : '🔍 La scène a été nettoyée : plus aucun indice.', live.length > 0);
        break;
      }
      case 'smell': {
        const p = M.players.get(b.player); if (!p) return;
        mp.known[p.id] = Object.assign(mp.known[p.id] || {}, { scent: p.scent });
        result(mp, `👃 ${p.name} sent le ${p.scent}.`); break;
      }
    }
    checkMissions(mp, {});
    pushMe(true);
  }

  function clueFor(target, attr, real, by, sc) {
    const id = 'c' + (sc.clues.length + 1) + sc.id + (real ? 'r' : 'f');
    const look = lookColors(target.look);
    let text;
    if (attr === 'hair') text = `Un cheveu ${cname(look.hair)}`;
    else if (attr === 'fibre') text = `Une fibre de tissu ${cname(look.accent)}`;
    else text = `Une odeur de ${target.scent}`;
    return { id, attr, real, by, ptsTo: target.id, removed: false, text };
  }

  function doDisappear(mp, n) {
    const t = now();
    // vérification d'isolement finale
    const lookout = mp.lookouts.some(l => dist(l.x, l.z, n.x, n.z) < 16);
    const w = witnessesOf(mp, n.x, n.z, [n.id]);
    if ((w.npcs.length || w.players.length) && !lookout) {
      mp.heat += 10; for (const x of w.npcs) x.knows.push({ pid: mp.id, kind: 'tentative', when: t, reported: false });
      return result(mp, '💥 Quelqu\'un est arrivé pendant l\'opération : tu dois renoncer ! (+10 chaleur)', false);
    }
    n.gone = true; if (n.servantOf) { const o = M.players.get(n.servantOf); if (o) o.servants.delete(n.id); n.servantOf = 0; }
    const sc = { id: 's' + M.nextScene++, npcId: n.id, name: n.name, role: n.role, x: n.x, z: n.z, node: Maps.nearestNode(map(), n.x, n.z), area: areaName(n.x, n.z), culprit: mp.id, t, discoverAt: t + DISCOVER_DELAY, discovered: false, investigated: false, solved: false, clues: [], planted: {}, accused: {} };
    M.scenes.push(sc);
    let nClues = 3 - (lookout ? 1 : 0); if (mp.alibi > 0) { mp.alibi--; nClues = Math.max(1, nClues - 1); }
    for (const attr of shuffle(['hair', 'fibre', 'scent']).slice(0, nClues)) sc.clues.push(clueFor(mp, attr, true, mp.id, sc));
    mp.noir += NOIR.disappear; mp.heat += 20; mp.stats.disappear++; deed(mp, `a fait disparaître ${n.name} (${n.role}) — ${sc.area}`);
    // témoins
    for (const x of w.npcs) x.knows.push({ pid: mp.id, kind: 'disparition', when: t, reported: false, sceneId: sc.id });
    for (const p of w.players) { sys(p.id, `👁 Tu as vu ${mp.name} faire disparaître ${n.name} !`); p.intel.push({ id: 'w' + t, kind: 'witness', text: `Tu as vu ${mp.name} faire disparaître ${n.name} (${sc.area}).` }); }
    result(mp, `🕳 ${n.name} a disparu sans bruit. (+${NOIR.disappear} noirceur, +20 chaleur). ${nClues} trace(s) subsistent sur place : efface-les avant la découverte (30 s) !`);
    checkMissions(mp, { type: 'vanish', npc: n.id });
    pushMe(true);
  }

  function discoverScene(sc) {
    if (sc.discovered) return;
    sc.discovered = true;
    banner(`👁 ${sc.name} (${sc.role}) a disparu ! Dernière position : ${sc.area}. Une enquête est ouverte.`, 'alarm');
    broadcastState();
  }

  function concludeInvestigation(sc, remote) {
    sc.investigated = true;
    const w = new Map(); let total = 0;
    for (const c of sc.clues) { if (c.removed) continue; w.set(c.ptsTo, (w.get(c.ptsTo) || 0) + (c.attr === 'witness' ? 2 : 1)); total += c.attr === 'witness' ? 2 : 1; }
    if (!total) { banner(`🕵 L'enquête sur la disparition de ${sc.name} ne donne rien : la scène est vide.`); return; }
    banner(`🕵 Le surveillant a relevé ${total} indice(s) sur la disparition de ${sc.name}. Des élèves sont sous surveillance…`);
    for (const [pid, v] of w) {
      const mp = M.players.get(pid); if (!mp) continue;
      const add = Math.round(28 * (v / total) + (v >= 2 ? 6 : 0));
      mp.heat += add; sys(mp.id, `🕵 L'enquête sur ${sc.name} t'a pointé du doigt (+${add} chaleur).`);
    }
  }

  // ------------------------------------------------------------ commandes aux serviteurs
  function command(mp, m) {
    if (M.phase !== 'play') return;
    const n = npcById(m.npc), t = now();
    if (m.cmd === 'alibi') {
      if (mp.energy < 1) return sys(mp.id, '⚡ Pas assez d\'énergie.');
      if (!n || n.servantOf !== mp.id) return sys(mp.id, 'Ce PNJ n\'est pas à ton service.');
      if (mp.alibi >= 2) return sys(mp.id, 'Tu as déjà deux alibis.');
      mp.energy -= 1; mp.alibi++; return result(mp, `🪪 ${n.name} témoignera en ta faveur (alibi ${mp.alibi}/2).`);
    }
    if (!n || n.gone) return;
    if (m.cmd === 'dismiss') { if (n.servantOf === mp.id) { n.servantOf = 0; n.obey[mp.id] = 0; mp.servants.delete(n.id); n.task = null; result(mp, `${n.name} est libéré(e).`); } return; }
    if (n.servantOf !== mp.id && !((n.obey[mp.id] || 0) > t)) return sys(mp.id, 'Ce PNJ ne t\'obéit pas.');
    if (mp.energy < 1) return sys(mp.id, '⚡ Pas assez d\'énergie.');
    const hide = map().hide.find(h => h.id === m.spot);
    if (m.cmd === 'lookout') {
      if (!hide) return sys(mp.id, 'Choisis un lieu.');
      mp.energy -= 1; n.task = { type: 'lookout', node: hide.node, until: t + 70000 };
      const [x, z] = map().nodes[hide.node]; mp.lookouts.push({ npc: n.id, x, z, until: t + 70000 });
      result(mp, `👀 ${n.name} fait le guet à ${hide.name} pendant 70 s.`);
    } else if (m.cmd === 'lure') {
      const tg = npcById(m.target);
      if (!tg || tg.gone || tg === n || tg.authority || !hide) return sys(mp.id, 'Cible ou lieu invalide.');
      mp.energy -= 1;
      const ch = 0.5 + (trustOf(tg, mp) + (tg.trust[mp.id] || 0)) / 400;
      if (Math.random() > ch) return result(mp, `${tg.name} refuse de suivre ${n.name}.`, false);
      tg.task = { type: 'goto', node: hide.node, until: t + 60000 };
      result(mp, `🪤 ${n.name} attire ${tg.name} vers ${hide.name}. Retrouve-le(la) là-bas, seul(e).`);
    }
    pushMe(true);
  }

  // ------------------------------------------------------------ accusations
  function accuse(mp, m) {
    if (M.phase !== 'play') return;
    const sc = M.scenes.find(s => s.id === m.scene), tp = M.players.get(m.player);
    if (!sc || !sc.discovered || !tp || tp.id === mp.id) return sys(mp.id, 'Accusation impossible.');
    if (sc.solved) return sys(mp.id, 'Cette affaire est déjà résolue.');
    if (sc.accused[mp.id]) return sys(mp.id, 'Tu as déjà accusé quelqu\'un pour cette disparition.');
    sc.accused[mp.id] = tp.id;
    if (sc.culprit === tp.id) {
      sc.solved = true; mp.correct++; mp.stats.accusedRight++; tp.expo++; tp.heat += 30;
      for (const nid of tp.servants) { const n = npcById(nid); if (n) { n.servantOf = 0; n.obey[tp.id] = 0; } } tp.servants.clear();
      banner(`🔦 ${mp.name} démasque ${tp.name} : c'est lui/elle qui a fait disparaître ${sc.name} !`, 'alarm');
      sys(tp.id, `🔦 Tu as été démasqué(e) pour la disparition de ${sc.name} (−8 au score, +30 chaleur, tes serviteurs t'abandonnent).`);
      deed(mp, `a démasqué ${tp.name}`); deed(tp, `a été démasqué(e) par ${mp.name} (${sc.name})`);
    } else {
      mp.falseAcc++; mp.stats.accusedWrong++;
      tp.noir += 2;
      banner(`❌ ${mp.name} accuse à tort ${tp.name} pour la disparition de ${sc.name}.`, 'event');
      sys(mp.id, '❌ Accusation fausse : −3 au score de crédibilité.'); sys(tp.id, `Tu as été accusé(e) à tort par ${mp.name}. (+2 noirceur : sympathie)`);
      const planter = sc.planted && sc.planted[tp.id];
      if (planter) { const pl = M.players.get(planter); if (pl) { pl.noir += 6; pl.stats.framed++; sys(pl.id, `🎭 Ta fausse preuve a fonctionné : ${tp.name} a été accusé(e) à tort ! (+6 noirceur)`); deed(pl, `a fait accuser ${tp.name} à tort grâce à une fausse preuve`); checkMissions(pl, { type: 'frame', pid: tp.id }); } }
    }
    pushMe(true); broadcastState();
  }

  // ------------------------------------------------------------ missions
  function checkMissions(mp, ev) {
    const reward = m => { if (m.done) return; m.done = true; mp.noir += m.reward; sys(mp.id, `🎯 Mission accomplie : ${m.text} (+${m.reward} noirceur)`); deed(mp, `mission accomplie : ${m.text}`); };
    for (const m of mp.missions) {
      if (m.done) continue;
      if (m.type === 'vanish' && ev && ev.type === 'vanish' && ev.npc === m.npc) reward(m);
      else if (m.type === 'secret' && mp.intel.some(i => i.kind === 'secret' && i.npc === m.npc)) reward(m);
      else if (m.type === 'loyal' && M.npcs.filter(n => !n.gone && (n.trust[mp.id] || 0) >= 70).length >= m.n) reward(m);
      else if (m.type === 'servants' && mp.servants.size >= m.n) reward(m);
      else if (m.type === 'rumor' && ev && ev.type === 'rumor' && ev.target && ev.target.type === 'player' && ev.target.id === m.pid) reward(m);
      else if (m.type === 'frame' && ev && ev.type === 'frame' && ev.pid === m.pid) reward(m);
    }
  }

  // ------------------------------------------------------------ fin
  function endMatch() {
    if (M.phase !== 'play') return;
    M.phase = 'results';
    const rows = [];
    for (const mp of M.players.values()) {
      const ghost = mp.missions.find(m => m.type === 'ghost');
      if (ghost && !ghost.done && mp.expo === 0) { ghost.done = true; mp.noir += ghost.reward; mp.deeds.push(`mission accomplie : ${ghost.text}`); }
      const unsolved = M.scenes.filter(s => s.culprit === mp.id && !s.solved).length;
      const bonus = unsolved * 4, lucid = mp.correct * 6 + 0, expoPen = mp.expo * 8, falsePen = mp.falseAcc * 3;
      const score = mp.noir + bonus + lucid - expoPen - falsePen;
      rows.push({ id: mp.id, name: mp.name, look: mp.look, noir: mp.noir, unsolvedBonus: bonus, lucid, expo: mp.expo, expoPen, falseAcc: mp.falseAcc, falsePen, score,
        missions: mp.missions.map(m => ({ text: m.text, done: m.done, reward: m.reward })), deeds: mp.deeds, stats: mp.stats });
    }
    rows.sort((a, b) => b.score - a.score);
    const titles = [], add = (icon, title, r, txt) => { if (r) titles.push({ icon, title, name: r.name, id: r.id, text: txt }); };
    const top = (f, min = 1) => { const r = [...rows].sort((a, b) => f(b) - f(a))[0]; return r && f(r) >= min ? r : null; };
    add('🕳', 'Faiseur de disparitions', top(r => r.stats.disappear), 'a fait disparaître le plus de gens');
    add('🎭', 'Marionnettiste', top(r => r.stats.plant + (r.stats.blackmail || 0)), 'a tiré le plus de ficelles');
    add('🔍', 'Œil de la classe', top(r => r.stats.accusedRight), 'a démasqué le plus de coupables');
    add('📢', 'Langue de vipère', top(r => r.stats.rumor), 'a semé le plus de rumeurs');
    add('🐑', 'Souffre-douleur', top(r => r.expo), 'a été démasqué le plus souvent');
    const scenes = M.scenes.map(s => ({ victim: s.name, role: s.role, area: s.area, culprit: (M.players.get(s.culprit) || {}).name, solved: s.solved, discovered: s.discovered, planted: Object.keys(s.planted || {}).map(p => ({ against: (M.players.get(Number(p)) || {}).name, by: (M.players.get(s.planted[p]) || {}).name })) }));
    M.final = { t: 'm_final', map: map().name, players: rows, titles, scenes, log: M.log.slice(-60) };
    sendAll(M.final); broadcastState(); host.setInGame(false);
    host.recordWinner && rows[0] && host.recordWinner('Mission ' + map().name, rows[0].name, rows[0].score);
  }

  // ------------------------------------------------------------ messages
  function onMessage(user, m) {
    const mp = M.players.get(user.id);
    const isHost = host.hostId() === user.id;
    switch (m.t) {
      case 'm_cfg': if (isHost && (M.phase === 'lobby' || M.phase === 'results')) { if (Maps.list().some(x => x.id === m.map)) M.mapId = m.map; M.duration = [360, 600, 900].includes(Number(m.duration)) || (DEBUG && Number(m.duration) >= 30) ? Number(m.duration) : 600; broadcastState(); } return;
      case 'm_start': if (isHost) startMatch(); return;
      case 'm_lobby': if (isHost && M.phase === 'results') { M.phase = 'lobby'; for (const u of host.getUsers()) if (u.connected && !M.players.has(u.id)) M.players.set(u.id, newMP(u)); broadcastState(); } return;
      case 'm_skipbrief': if (isHost && M.phase === 'brief') M.briefEnd = 0; return;
    }
    if (!mp || M.phase !== 'play') return;
    if (DEBUG && m.t === 'm_dbg') {   // outils de test (CN_DEBUG=1 uniquement)
      if (m.tp) { const n = npcById(m.tp); if (n) { mp.x = n.x + 1.2; mp.z = n.z; } }
      if (m.sc) { const sc = M.scenes.find(s => s.id === m.sc); if (sc) { mp.x = sc.x + 1; mp.z = sc.z; } }
      if (m.at) { mp.x = m.at[0]; mp.z = m.at[1]; }
      if (m.energy) mp.energy = m.energy;
      if (m.trust) for (const n of M.npcs) n.trust[mp.id] = m.trust;
      if (m.freeze) for (const n of M.npcs) { n.path = []; n.wait = 1e9; }
      if (m.npcpos) { const n = npcById(m.npcpos[0]); if (n) { n.x = m.npcpos[1]; n.z = m.npcpos[2]; } }
      send(mp.id, { t: 'm_fix', x: mp.x, z: mp.z }); return;
    }
    switch (m.t) {
      case 'm_pos': {
        const t = now(), dt = Math.min(0.5, (t - mp.lastPos) / 1000); mp.lastPos = t;
        const max = (mp.custodyUntil > t ? SPEED * 0.5 : SPRINT) * dt * 1.5 + 0.6;
        let x = Number(m.x), z = Number(m.z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        const d = dist(mp.x, mp.z, x, z);
        if (d > max) { x = mp.x + ((x - mp.x) / d) * max; z = mp.z + ((z - mp.z) / d) * max; send(mp.id, { t: 'm_fix', x, z }); }
        [x, z] = Maps.collide(map(), x, z, 0.4);
        mp.x = x; mp.z = z; mp.ry = Number(m.ry) || 0; mp.mv = !!m.mv;
        if (mp.busy && dist(mp.x, mp.z, mp.busy.sx, mp.busy.sz) > 1.8) cancelAction(mp, '🚶 Tu as bougé : action annulée.');
        break;
      }
      case 'm_act': startAction(mp, m); break;
      case 'm_cancel': cancelAction(mp, null); break;
      case 'm_cmd': command(mp, m); break;
      case 'm_accuse': accuse(mp, m); break;
      case 'm_chat': { const text = cleanText(m.text); if (text) sendAll({ t: 'm_chat', kind: 'pub', from: mp.id, name: mp.name, text }); break; }
      case 'm_whisper': { const to = M.players.get(Number(m.to)), text = cleanText(m.text); if (to && text && to !== mp) { const o = { t: 'm_chat', kind: 'whisper', from: mp.id, name: mp.name, to: to.id, toName: to.name, text }; send(mp.id, o); send(to.id, o); } break; }
    }
  }

  return {
    isActive: () => M.phase !== 'off',
    open, close,
    addUser(u) { if ((M.phase === 'lobby' || M.phase === 'results') && !M.players.has(u.id)) { M.players.set(u.id, newMP(u)); broadcastState(); } else send(u.id, publicState()); },
    onDisconnect(u) { const mp = M.players.get(u.id); if (!mp) return; mp.connected = false; if (M.phase === 'lobby' || M.phase === 'results') M.players.delete(u.id); broadcastState(); },
    onReconnect(u) {
      const mp = M.players.get(u.id); if (mp) { mp.connected = true; mp.user = u; }
      else this.addUser(u);
      send(u.id, publicState());
      if (M.phase === 'results' && M.final) send(u.id, M.final);
      if (M.phase === 'play') { send(u.id, { t: 'm_brief', map: M.mapId, secs: 0 }); pushMe(true); }
    },
    onMessage,
    state: publicState,
  };
};
