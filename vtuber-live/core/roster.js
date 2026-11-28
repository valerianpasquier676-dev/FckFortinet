/* ============================================================================
 * Director - le "réalisateur" de la scène (Node + navigateur, aucune dépendance)
 *
 * Règles de roulement :
 *  1. Chaque cadeau est relié à UNE danse, et chaque danse a une "propriétaire" (la fille dont la personnalité colle).
 *     La propriétaire passe devant (lead), les autres font le fond (groove synchronisé sur le tempo).
 *  2. Les cadeaux reçus pendant une danse de même type la PROLONGENT (combo) au lieu de la relancer.
 *  3. File d'attente bornée (4) triée par palier ; les petits cadeaux en trop sont absorbés (comptés, pas dansés).
 *  4. Roulement anti-fatigue : après N danses d'affilée la propriétaire est rejointe par une partenaire (duo),
 *     encore plus tard elle se repose et une remplaçante danse à sa place.
 *  5. Cadeaux sans danse dédiée : tournent en round-robin sur les mini-danses des 5 filles.
 *  6. Gros cadeaux (>= groupMinDiamonds) : SHOW de groupe chorégraphié (intro solo de chacune, refrain synchronisé,
 *     effet canon, moment de la star, finale). Il passe devant la file.
 *  7. Popularité : chaque cadeau/partage donne des points d'amour à la fille concernée ; les équipes de fans (!team)
 *     se disputent le titre de l'heure ; la n°1 prend le centre de la scène au repos.
 *  8. Autopilote 24/7 : mini-danses spontanées et show complet régulier quand personne n'offre rien.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LiveDirector = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SIGNATURE = { mika: 'shy', rin: 'punch', hana: 'swan', sora: 'think', yuzu: 'bounce' };

  function createDirector(opts) {
    const girls = opts.girls, D = opts.dances, R = D.rules;
    const now = opts.now || Date.now, rand = opts.rand || Math.random, emit = opts.emit || function () {};
    const ids = girls.map((g) => g.id);
    const byId = Object.fromEntries(girls.map((g) => [g.id, g]));
    const beatMs = 60000 / D.bpm;
    const between = (r) => r[0] + rand() * (r[1] - r[0]);
    const pick = (a) => a[Math.floor(rand() * a.length)];

    let current = null, queue = [], gapUntil = 0, rr = 0, relay = 0;
    const love = {}, loveHour = {}, streak = {}, restUntil = {}, counts = {};
    const fans = new Map();
    ids.forEach((id) => { love[id] = 0; loveHour[id] = 0; streak[id] = 0; restUntil[id] = 0; counts[id] = 0; });
    const t0 = now();
    const nextAt = { mini: t0 + between(R.idleMiniEverySec) * 1000 * 0.5, show: t0 + between(R.idleShowEverySec) * 1000 * 0.4, teams: t0 + 3000 };
    let dirtyTeams = true, lastLayoutKey = '';

    const E = (t, d) => emit(Object.assign({ t, ts: now() }, d || {}));
    const gpub = (id) => { const g = byId[id]; return g ? { id: g.id, name: g.name, title: g.title, emoji: g.emoji, color: g.color, voice: g.voice } : null; };

    // ------------------------------------------------------------ popularité
    function addLove(id, n) { if (!byId[id]) return; love[id] += n; loveHour[id] += n; dirtyTeams = true; }
    function ranking() { return ids.slice().sort((a, b) => loveHour[b] - loveHour[a] || love[b] - love[a] || ids.indexOf(a) - ids.indexOf(b)); }
    function topGirl() { return ranking()[0]; }
    function join(userId, query) {
      const q = String(query || '').toLowerCase().trim();
      const id = ids.find((i) => i === q || byId[i].name.toLowerCase() === q);
      if (!id) return null;
      const prev = fans.get(userId); fans.set(userId, id); dirtyTeams = true; addLove(id, prev === id ? 0 : 10);
      return { girl: gpub(id), changed: prev !== id };
    }
    function teamCounts() { const c = {}; ids.forEach((i) => (c[i] = 0)); for (const g of fans.values()) c[g]++; return c; }
    function fansOf(id) { const out = []; for (const [u, g] of fans) if (g === id) out.push(u); return out; }
    function hourlyReset() { const w = topGirl(), had = loveHour[w] > 0; const res = had ? { girl: gpub(w), fans: fansOf(w), love: loveHour[w] } : null; ids.forEach((i) => (loveHour[i] = 0)); dirtyTeams = true; return res; }

    // ------------------------------------------------------------ positions (x:-1..1, z:0 fond..1 devant)
    function idleLayout() {
      const r = ranking(), slots = [{ x: 0, z: 0.55 }, { x: -0.5, z: 0.32 }, { x: 0.5, z: 0.32 }, { x: -1, z: 0.12 }, { x: 1, z: 0.12 }];
      const out = {}; r.forEach((id, i) => (out[id] = slots[i])); return out;
    }
    function backRow(excluded) {
      const r = ranking().filter((i) => !excluded.includes(i)), xs = r.length === 1 ? [0] : r.length === 2 ? [-0.55, 0.55] : r.length === 3 ? [-0.85, 0, 0.85] : [-1, -0.35, 0.35, 1];
      const out = {}; r.forEach((id, i) => (out[id] = { x: xs[i] || 0, z: 0.12 + (i % 2) * 0.12 })); return out;
    }
    function formation(kind, star) {
      const others = ranking().filter((i) => i !== star), out = {};
      if (kind === 'line') { const xs = [-0.9, -0.45, 0.45, 0.9]; out[star] = { x: 0, z: 0.8 }; others.forEach((id, i) => (out[id] = { x: xs[i], z: 0.5 })); }
      else if (kind === 'arc') { const p = [{ x: -0.95, z: 0.28 }, { x: -0.5, z: 0.6 }, { x: 0.5, z: 0.6 }, { x: 0.95, z: 0.28 }]; out[star] = { x: 0, z: 0.85 }; others.forEach((id, i) => (out[id] = p[i])); }
      else { const p = [{ x: -0.42, z: 0.68 }, { x: 0.42, z: 0.68 }, { x: -0.85, z: 0.4 }, { x: 0.85, z: 0.4 }]; out[star] = { x: 0, z: 0.95 }; others.forEach((id, i) => (out[id] = p[i])); }
      return out;
    }

    // ------------------------------------------------------------ construction des danses
    function loopMoves(moves, beats) { const tl = []; let b = 0, i = 0; while (b < beats) { tl.push({ m: moves[i % moves.length], b0: b, b1: Math.min(beats, b + 4) }); b += 4; i++; } return tl; }

    function availableGirl(excl) { const t = now(); const pool = ids.filter((i) => !excl.includes(i) && restUntil[i] <= t); return pool.length ? pool[relay++ % pool.length] : ids.find((i) => !excl.includes(i)); }

    function buildSolo(req) {
      const def = D.dances[req.id]; if (!def) return null;
      const t = now(); let lead = def.owner, note = null;
      let partners = (def.partners || []).slice();
      if (restUntil[lead] > t) { const cover = availableGirl([lead]); note = byId[cover].name + ' remplace ' + byId[lead].name + ' (elle se repose)'; lead = cover; }
      else if (streak[lead] >= R.restAfter) { restUntil[lead] = t + 14000; streak[lead] = 0; const cover = availableGirl([lead]); note = byId[lead].name + ' souffle, ' + byId[cover].name + ' prend le relais'; lead = cover; }
      else if (streak[lead] >= R.duoAfter && !partners.length) { partners = [availableGirl([lead])]; note = byId[partners[0]].name + ' rejoint ' + byId[lead].name; }
      const beats = def.moves.length * 4, tl = loopMoves(def.moves, beats);
      const roles = {}, layout = backRow([lead].concat(partners)); const lpos = { x: partners.length ? -0.25 : 0, z: 1 };
      roles[lead] = { role: 'lead', tl: tl.map((s) => Object.assign({ pos: lpos }, s)), expr: def.expr };
      partners.forEach((p, i) => { roles[p] = { role: 'support', tl: tl.map((s) => Object.assign({ pos: { x: 0.45 * (i % 2 ? 1 : 1), z: 0.9 }, mirror: true, delay: 0.5 }, s)), expr: def.expr }; });
      ids.forEach((id) => { if (!roles[id]) roles[id] = restUntil[id] > t ? { role: 'rest', pos: layout[id] || { x: 0, z: 0.1 } } : { role: 'backing', pos: layout[id] }; });
      return { type: partners.length ? 'duo' : 'solo', danceId: req.id, def, lead, partners, beats, roles, note, dur: beats * beatMs };
    }

    function buildShow(req) {
      const sdef = D.shows[req.id] || D.shows.starlight; const star = req.star || sdef.star;
      const form = formation(sdef.formation, star), order = ranking().filter((i) => i !== star).reverse().concat([star]);
      const roles = {}; ids.forEach((id) => (roles[id] = { role: 'show', tl: [], pos: form[id], expr: sdef.expr }));
      let b = 0;
      // 1) intro : chacune son tour (la star en dernier)
      order.forEach((id) => { roles[id].tl.push({ m: SIGNATURE[id] || 'bounce', b0: b, b1: b + 3, pos: { x: 0, z: 1 } }); ids.forEach((o) => { if (o !== id) roles[o].tl.push({ m: 'sway', b0: b, b1: b + 3, pos: form[o], amp: 0.55 }); }); b += 3; });
      // 2) refrain synchronisé
      ids.forEach((id) => { roles[id].tl.push({ m: sdef.chorus[0], b0: b, b1: b + 4, pos: form[id] }, { m: sdef.chorus[1] || sdef.chorus[0], b0: b + 4, b1: b + 8, pos: form[id] }); }); b += 8;
      // 3) canon (effet de vague, décalage d'un temps par fille)
      order.forEach((id, i) => roles[id].tl.push({ m: 'wave', b0: b, b1: b + 8, pos: form[id], delay: i }));
      b += 8;
      // 4) moment de la star
      ids.forEach((id) => { if (id === star) roles[id].tl.push({ m: SIGNATURE[id] || 'cheer', b0: b, b1: b + 4, pos: { x: 0, z: 1.05 }, amp: 1.2 }, { m: 'spin', b0: b + 4, b1: b + 8, pos: { x: 0, z: 1.05 } }); else roles[id].tl.push({ m: 'sway', b0: b, b1: b + 8, pos: form[id], amp: 0.6 }); });
      b += 8;
      // 5) finale
      ids.forEach((id) => roles[id].tl.push({ m: 'cheer', b0: b, b1: b + 4, pos: form[id], amp: 1.15 }));
      b += 4;
      return { type: 'show', danceId: req.id, def: { name: sdef.name, icon: sdef.icon }, lead: star, partners: [], beats: b, roles, note: null, dur: b * beatMs, finale: (b - 4) * beatMs };
    }

    // ------------------------------------------------------------ file d'attente
    function priority(r) { return r.kind === 'show' ? 100 + r.tier : r.tier; }
    function request(r) {
      // r : {kind:'dance'|'show', id, user, count, tier, total, auto}
      r = Object.assign({ count: 1, tier: 1, total: 0, at: now(), users: [] }, r);
      if (r.user) r.users = [r.user.name];
      const owner = r.kind === 'show' ? (D.shows[r.id] || {}).star : (D.dances[r.id] || {}).owner;
      if (owner && !r.auto) { addLove(owner, 5 + Math.round(Math.sqrt(r.total || 1) * 3)); counts[owner] += r.count; }
      const t = now();
      // combo : même danse déjà à l'écran -> on prolonge
      if (current && current.danceId === r.id && current.kindReq === r.kind && r.kind === 'dance' && current.type !== 'show') {
        const maxMs = R.maxExtendBeats * beatMs * 2;
        if (current.endsAt - current.startAt < maxMs) { current.endsAt += beatMs * 4; current.count += r.count; if (r.user) current.users.push(r.user.name); E('stage_extend', { addMs: beatMs * 4, count: current.count }); return 'extended'; }
        current.count += r.count; return 'absorbed';
      }
      const same = queue.find((q) => q.id === r.id && q.kind === r.kind);
      if (same) { same.count += r.count; same.tier = Math.max(same.tier, r.tier); if (r.user && !same.users.includes(r.user.name)) same.users.push(r.user.name); return 'merged'; }
      if (r.kind === 'dance' && queue.filter((q) => q.kind === 'dance').length >= R.maxQueue) { const low = queue.filter((q) => q.kind === 'dance').sort((a, b) => a.tier - b.tier)[0]; if (priority(low) >= priority(r)) return 'absorbed'; queue.splice(queue.indexOf(low), 1); }
      queue.push(r); queue.sort((a, b) => priority(b) - priority(a) || a.at - b.at);
      // un show coupe la danse en cours à la fin de sa phrase musicale
      if (r.kind === 'show' && current && current.type !== 'show') current.endsAt = Math.min(current.endsAt, t + Math.max(900, beatMs * 2));
      return 'queued';
    }

    function start(r) {
      const t = now(), built = r.kind === 'show' ? buildShow(r) : buildSolo(r); if (!built) return;
      ids.forEach((id) => { if (built.roles[id].role === 'lead' || built.roles[id].role === 'support' || built.type === 'show') streak[id] = (streak[id] || 0) + (id === built.lead ? 1 : 0); else streak[id] = Math.max(0, streak[id] - 1); });
      if (built.type === 'show') ids.forEach((id) => (streak[id] = 0));
      current = Object.assign(built, { startAt: t, endsAt: t + built.dur, count: r.count, users: r.users.slice(), tier: r.tier, kindReq: r.kind, auto: !!r.auto });
      const out = {};
      ids.forEach((id) => { const ro = built.roles[id]; out[id] = { role: ro.role, tl: ro.tl, pos: ro.pos, expr: ro.expr }; });
      E('stage', { mode: built.type, dance: { id: built.danceId, name: built.def.name, icon: built.def.icon }, bpm: D.bpm, dur: built.dur, lead: gpub(built.lead), partners: built.partners.map(gpub), note: built.note, users: current.users, count: current.count, tier: r.tier, auto: current.auto, girls: out, finaleAt: built.finale || null });
    }

    function idleEvent() {
      const lay = idleLayout(), key = ranking().join(','); lastLayoutKey = key;
      const out = {}; ids.forEach((id) => (out[id] = { role: restUntil[id] > now() ? 'rest' : 'backing', pos: lay[id] }));
      E('stage', { mode: 'idle', bpm: D.bpm, girls: out, top: gpub(topGirl()) });
    }

    function pickMini() { const gens = Object.keys(D.dances).filter((k) => D.dances[k].generic); const g = gens[rr++ % gens.length]; return g; }

    function tick() {
      const t = now();
      if (current && t >= current.endsAt) { const wasShow = current.type === 'show'; current = null; gapUntil = t + R.gapBeats * beatMs; E('stage_end', {}); if (!queue.length) { idleEvent(); } }
      if (!current && t >= gapUntil && queue.length) start(queue.shift());
      if (!current && !queue.length && t >= gapUntil) {
        if (t >= nextAt.show) { nextAt.show = t + between(R.idleShowEverySec) * 1000; nextAt.mini = t + between(R.idleMiniEverySec) * 1000; const keys = Object.keys(D.shows); request({ kind: 'show', id: pick(keys), tier: 4, auto: true, star: pick(ids) }); }
        else if (t >= nextAt.mini) { nextAt.mini = t + between(R.idleMiniEverySec) * 1000; request({ kind: 'dance', id: pickMini(), tier: 1, auto: true }); }
        else if (ranking().join(',') !== lastLayoutKey && t > gapUntil + 2000) idleEvent();
      }
      if (dirtyTeams && t >= nextAt.teams) { dirtyTeams = false; nextAt.teams = t + 3000; E('teams', { counts: teamCounts(), love: Object.assign({}, loveHour), top: topGirl(), girls: ids.map((i) => ({ id: i, fans: teamCounts()[i], love: loveHour[i] })) }); }
    }

    function speakerFor() {
      if (current && current.lead) return gpub(current.lead);
      return gpub(topGirl());
    }
    return { request, tick, join, genericDance: pickMini, hourlyReset, speakerFor, topGirl, ranking, gpub, byId, ids, idleEvent,
      state: () => ({ current: current ? { type: current.type, dance: current.danceId, lead: current.lead, endsAt: current.endsAt, count: current.count } : null, queue: queue.map((q) => ({ kind: q.kind, id: q.id, count: q.count, tier: q.tier })), love: Object.assign({}, loveHour), streak: Object.assign({}, streak), teams: teamCounts(), counts: Object.assign({}, counts) }),
      snapshot: () => ({ ranking: ranking(), teams: teamCounts(), love: Object.assign({}, loveHour), layout: idleLayout() }),
      exportState: () => ({ love, counts, fans: [...fans.entries()] }),
      importState(s) { if (!s) return; Object.assign(love, s.love || {}); Object.assign(counts, s.counts || {}); for (const [u, g] of s.fans || []) fans.set(u, g); dirtyTeams = true; },
    };
  }
  return { createDirector, SIGNATURE };
});
