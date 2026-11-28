/* ============================================================================
 * LiveEngine - le "cerveau" du live (aucune dépendance, tourne dans Node ET dans le navigateur)
 *
 *   entrées  : engine.handle({type:'chat'|'like'|'gift'|'follow'|'share'|'join'|'viewers', ...})
 *   horloge  : engine.tick()  (à appeler chaque seconde)
 *   sorties  : opts.emit(ev)  -> événements d'overlay {t:'chat'|'gift'|'say'|'top'|'goal'|...}
 *              opts.onAction(a) -> hooks code (cadeaux, partages, couronnes...) côté serveur
 *
 * Ce qu'il fait : points d'interaction, classements (heure / jour / total), niveaux, jauge collective,
 * commandes de chat (!pluie !feu ...), quiz & sondages, hôte IA (réponses locales + LLM injectable),
 * pilote automatique 24/7 (messages d'incitation, quiz, ambiances, couronne horaire), modération.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LiveEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const strip = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined && v[k] !== null ? v[k] : ''));

  function createEngine(opts) {
    const cfg = opts.config;
    const giftCfg = opts.gifts || { tiers: [], byName: {}, byId: {} };
    const content = opts.content;
    const now = opts.now || Date.now;
    const rand = opts.rand || Math.random;
    const emitRaw = opts.emit || function () {};
    const P = cfg.points;
    const HOST = (cfg.show && cfg.show.host) || 'Luna';
    const AP = cfg.autopilot;
    const DirLib = (typeof module === 'object' && typeof require === 'function') ? require('./roster.js') : (typeof self !== 'undefined' ? self.LiveDirector : null);
    const girlsCfg = opts.girls || null, dancesCfg = opts.dances || null;
    const director = (DirLib && girlsCfg && dancesCfg) ? DirLib.createDirector({ girls: girlsCfg, dances: dancesCfg, now: opts.now || Date.now, rand: opts.rand || Math.random, emit: opts.emit || function () {} }) : null;
    const giftCounts = {};
    let dirtyBoard = true, nextBoard = 0, showRR = 0;

    const BrainLib = (typeof module === 'object' && typeof require === 'function') ? require('./brain.js') : (typeof self !== 'undefined' ? self.LiveBrain : null);
    const brain = BrainLib ? BrainLib.createBrain({ rand, host: HOST, now, data: content.brain, threshold: (cfg.ai && cfg.ai.localConfidence) || 0.5 }) : null;
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const between = (r) => r[0] + rand() * (r[1] - r[0]);
    const recentPicks = [];
    function pickFresh(arr, memory) {
      // évite de répéter les derniers éléments
      const pool = arr.filter((x) => !recentPicks.includes(x));
      const it = pick(pool.length ? pool : arr);
      recentPicks.push(it);
      while (recentPicks.length > (memory || 10)) recentPicks.shift();
      return it;
    }

    // ------------------------------------------------------------------ état
    const users = new Map();
    const hourPts = new Map();
    const dayPts = new Map();
    const sessionPts = new Map();
    let hourId = hourKey();
    let dayId = dayKey();
    const stats = { chats: 0, likes: 0, shares: 0, follows: 0, gifts: 0, diamonds: 0, joins: 0, blocked: 0 };
    const totals = { chats: 0, likes: 0, shares: 0, follows: 0, gifts: 0, diamonds: 0 };
    const seenGifts = {};
    const recentChat = [];
    const recentChatters = [];
    let viewers = 0;
    let live = false;
    let goal = { energy: 0, target: cfg.goal.start, round: 1 };
    let scene = { weather: 'clear', aurora: false, fire: false, forceNight: false, holdUntil: 0, auroraUntil: 0, source: 'auto' };
    let quiz = null;
    const quizHistory = [];
    let cta = null;
    let lastCtaCats = [];
    let lastChatAt = 0;
    let chatSinceReply = 0;
    let lastReplyAt = 0;
    let replying = false;
    let dirtyTop = true;
    let dirtyGoal = true;
    let lastTopAt = 0;
    let lastHeartFx = 0;
    let lastJoinToast = 0;
    let lastSceneApply = 0;
    const sceneVotes = [];
    const smallGifts = new Map();
    let lastHypeAt = 0;
    let king = { id: null, until: 0 };
    let rankCache = new Map();
    const t0 = now();
    const nextAt = {
      cta: t0 + 25000,
      quiz: t0 + between(AP.quizEverySec) * 1000 * 0.6,
      idle: t0 + between(AP.idleTalkEverySec) * 1000,
      scene: t0 + between(AP.sceneEverySec) * 1000,
      thanks: t0 + 15000,
    };

    function hourKey(ts) { const d = new Date(ts || now()); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate() + 'T' + d.getHours(); }
    function dayKey(ts) { const d = new Date(ts || now()); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
    function hourOfDay() { return new Date(now()).getHours(); }

    const E = (t, data) => emitRaw(Object.assign({ t, ts: now() }, data || {}));

    // ------------------------------------------------------------------ modération
    const blocklist = (cfg.moderation.blocklist || []).map(strip);
    function leet(s) { return s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/[@]/g, 'a').replace(/\$/g, 's'); }
    function moderate(text) {
      let t = String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t) return { ok: false, reason: 'vide' };
      if (t.length > cfg.moderation.maxLen) t = t.slice(0, cfg.moderation.maxLen);
      if (cfg.moderation.blockLinks && /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|fr|net|org|io|gg|ru|xyz|ly|me)\b|t\.me\/|discord\.gg|@[a-z0-9_.]{3,}\s*(insta|snap|tg))/i.test(t)) return { ok: false, reason: 'lien' };
      if (/\b\d[\d .-]{8,}\d\b/.test(t)) return { ok: false, reason: 'numero' };
      if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return { ok: false, reason: 'email' };
      if (/(.)\1{9,}/.test(t)) return { ok: false, reason: 'spam' };
      const n = leet(strip(t)).replace(/[^a-z0-9 ]/g, ' ');
      const padded = ' ' + n.replace(/\s+/g, ' ') + ' ';
      const squashed = n.replace(/[^a-z]/g, '');
      for (const w of blocklist) {
        if (!w) continue;
        if (w.length <= 3 ? padded.includes(' ' + w + ' ') : (padded.includes(w) || squashed.includes(w.replace(/[^a-z]/g, '')))) return { ok: false, reason: 'blocklist' };
      }
      return { ok: true, text: t };
    }
    function cleanName(n, id) {
      const m = moderate(n || id || 'anonyme');
      if (!m.ok) return 'Anonyme';
      return m.text.slice(0, 22);
    }

    // ------------------------------------------------------------------ utilisateurs / niveaux
    function levelIdx(pts) { let l = 0; cfg.levels.forEach((x, i) => { if (pts >= x.min) l = i; }); return l; }
    function getUser(raw) {
      raw = raw || {};
      const id = String(raw.id || raw.name || 'anonyme').toLowerCase().slice(0, 40);
      let u = users.get(id);
      if (!u) {
        u = { id, name: cleanName(raw.name, id), avatar: raw.avatar || '', pts: 0, chats: 0, likes: 0, shares: 0, follows: 0, gifts: 0, diamonds: 0, first: now(), last: now(), lvl: 0, lastChatPt: 0, lastMsg: '', likeWinAt: 0, likeWin: 0, lastJoinAt: 0, lastCmdAt: 0, cmdPtAt: 0 };
        users.set(id, u);
      } else {
        if (raw.name) u.name = cleanName(raw.name, id);
        if (raw.avatar) u.avatar = raw.avatar;
      }
      u.last = now();
      return u;
    }
    function pub(u) {
      const l = cfg.levels[u.lvl] || cfg.levels[0];
      const rank = rankCache.get(u.id) || 0;
      return { id: u.id, name: u.name, avatar: u.avatar, pts: u.pts, lvl: u.lvl, lvlName: l.name, icon: l.icon, rank, king: king.id === u.id && now() < king.until };
    }
    function addPoints(u, n, why) {
      if (!n) return;
      n = Math.round(n);
      const before = u.lvl;
      u.pts += n;
      hourPts.set(u.id, (hourPts.get(u.id) || 0) + n);
      dayPts.set(u.id, (dayPts.get(u.id) || 0) + n);
      sessionPts.set(u.id, (sessionPts.get(u.id) || 0) + n);
      u.lvl = levelIdx(u.pts);
      dirtyTop = true;
      if (u.lvl > before) {
        const l = cfg.levels[u.lvl];
        E('levelup', { user: pub(u), level: l.name, icon: l.icon });
        say(fill(pick(['Bravo {user}, te voilà {level} {icon} !', '{user} passe {level} {icon}. Le lac est fier de toi !']), { user: u.name, level: l.name, icon: l.icon }), { prio: 2, user: pub(u), kind: 'levelup' });
      }
    }
    function addEnergy(n) {
      goal.energy += n;
      dirtyGoal = true;
      if (goal.energy >= goal.target) festival();
    }
    function festival() {
      const names = recentChatters.slice(-24).map((x) => x.name);
      const round = goal.round;
      goal.energy = Math.max(0, goal.energy - goal.target);
      goal.round += 1;
      goal.target = Math.round(clamp(goal.target * cfg.goal.growth, cfg.goal.start, cfg.goal.max));
      if (goal.energy > goal.target * 0.5) goal.energy = 0;
      dirtyGoal = true;
      E('festival', { round, names, title: cfg.goal.title });
      if (director) director.request({ kind: 'show', id: 'starlight', tier: 3, total: 0 });   // priorité juste sous celle d'un show offert
      say('La jauge est pleine ! C\'est l\'heure du grand show numéro ' + round + ', grâce à vous tous. Merci !', { prio: 3, kind: 'festival', excited: true });
      if (opts.onAction) opts.onAction({ kind: 'festival', round });
    }

    // ------------------------------------------------------------------ classements
    function top(kind, n) {
      let arr;
      if (kind === 'hour') arr = hourPts; else if (kind === 'day') arr = dayPts; else if (kind === 'session') arr = sessionPts; else arr = null;
      let list;
      if (arr) list = [...arr.entries()].filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => ({ u: users.get(e[0]), pts: e[1] }));
      else list = [...users.values()].filter((u) => u.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, n).map((u) => ({ u, pts: u.pts }));
      return list.filter((x) => x.u).map((x, i) => Object.assign(pub(x.u), { pts: x.pts, pos: i + 1 }));
    }
    function recomputeTop(force) {
      const t = now();
      if (!force && (!dirtyTop || t - lastTopAt < 2000)) return;
      dirtyTop = false;
      lastTopAt = t;
      const h = top('hour', 5);
      rankCache = new Map(h.slice(0, 3).map((x, i) => [x.id, i + 1]));
      E('top', { hour: top('hour', 5), day: top('day', 5), all: top('all', 5) });
    }
    function emitGoal() {
      if (!dirtyGoal) return;
      dirtyGoal = false;
      E('goal', { energy: Math.round(goal.energy), target: goal.target, round: goal.round, title: cfg.goal.title });
    }

    // ------------------------------------------------------------------ hôte (file de paroles)
    const hostQ = [];
    let hostBusyUntil = 0;
    function sanitizeSpeech(text) {
      return String(text || '').replace(/https?:\/\/\S+/g, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
    }
    function say(text, o) {
      o = o || {};
      text = sanitizeSpeech(text);
      if (!text) return;
      const m = moderate(text.slice(0, 400));
      if (!m.ok) return;
      const item = { text: m.text, kind: o.kind || 'talk', user: o.user || null, quote: o.quote || null, prio: o.prio === undefined ? 1 : o.prio, at: now(), ttl: o.ttl || 45000, excited: !!o.excited, speaker: o.speaker || null };
      if (o.interrupt) hostBusyUntil = 0;       // un gros moment coupe la parole en cours
      hostQ.push(item);
      hostQ.sort((a, b) => b.prio - a.prio || a.at - b.at);
      while (hostQ.length > 6) hostQ.pop();
    }
    function pumpHost() {
      const t = now();
      if (t < hostBusyUntil) return;
      while (hostQ.length && t - hostQ[0].at > hostQ[0].ttl) hostQ.shift();
      const it = hostQ.shift();
      if (!it) return;
      const words = it.text.split(/\s+/).length;
      const dur = it.excited ? 1500 + words * 340 : 1800 + words * 430;
      hostBusyUntil = t + dur + 700;
      E('say', { text: it.text, kind: it.kind, user: it.user, quote: it.quote, excited: it.excited, speaker: it.speaker || (director ? director.speakerFor() : null), dur, tts: !!(cfg.tts && cfg.tts.enabled), host: HOST });
    }

    // ------------------------------------------------------------------ cerveau local + LLM
    function localReply(kind, u, text, extra) {
      const L = content.local;
      const v = Object.assign({ user: u ? u.name : '', host: HOST, text: text || '' }, extra || {});
      if (kind === 'greet') return fill(pick(L.greet), v);
      if (kind === 'firstTime') return fill(pick(L.firstTime), v);
      if (kind === 'follow') return fill(pick(L.thanksFollow), v);
      if (kind === 'share') return fill(pick(L.thanksShare), v);
      if (kind === 'gift') return fill(pick(L.thanksGift), v);
      const t = strip(text);
      for (const p of L.patterns) { if (new RegExp(p.re, 'i').test(t) || new RegExp(p.re, 'i').test(text)) return fill(pick(p.say), v); }
      if (String(text).includes('?')) return fill(pick(L.question), v);
      return fill(pick(L.fallback), v);
    }
    function ctxFor(kind, u, text) {
      const h = top('hour', 3);
      return {
        kind, host: HOST, user: u ? { name: u.name, level: (cfg.levels[u.lvl] || {}).name, points: u.pts } : null, text,
        recent: recentChat.slice(-8).map((c) => c.user.name + ': ' + c.text),
        viewers, topName: h[0] ? h[0].name : null, goalPct: Math.round((goal.energy / goal.target) * 100),
        weather: scene.weather, aurora: scene.aurora, fire: scene.fire, hour: hourOfDay(), maxWords: cfg.ai.maxWords, speaker: director ? director.speakerFor() : null,
      };
    }
    function userStats(u) {
      const lv = cfg.levels[u.lvl] || cfg.levels[0], nx = cfg.levels[u.lvl + 1];
      const ranked = [...hourPts.entries()].sort((x, y) => y[1] - x[1]); const idx = ranked.findIndex((e) => e[0] === u.id);
      return { pts: u.pts, lvlName: lv.name, nextName: nx ? nx.name : '', need: nx ? Math.max(0, nx.min - u.pts) : 0, rank: idx >= 0 && idx < 10 ? idx + 1 : 0 };
    }
    function brainReply(u, text) {
      if (!brain) return { text: localReply('chat', u, text), conf: 0.3, intent: 'fallback', escalate: true };
      const h = top('hour', 1);
      return brain.reply({ user: { id: u.id, name: u.name }, text, ctx: { hour: hourOfDay(), viewers, weather: scene.weather, fire: scene.fire, aurora: scene.aurora, topName: h[0] ? h[0].name : '', stats: userStats(u) } });
    }
    function maybeReply(u, text, meta) {
      chatSinceReply++;
      const hostRe = new RegExp('\\b(' + [HOST].concat(girlsCfg ? girlsCfg.map((g) => g.name) : []).map((n) => n.replace(/[^\w]/g, '')).join('|') + ')\\b', 'i');
      const direct = hostRe.test(strip(text)) || text.includes('?');
      const topUser = (rankCache.get(u.id) || 0) > 0 && rand() < 0.2;
      const sampled = chatSinceReply >= cfg.ai.replyEveryNChats;
      const t = now();
      if (meta.firstTime && t - lastReplyAt > 6000 && !direct && !sampled) {
        lastReplyAt = t;
        say(localReply('firstTime', u), { prio: 1, user: pub(u), kind: 'greet' });
        return;
      }
      if (!(direct || sampled || topUser)) return;
      if (t - lastReplyAt < Math.min(cfg.ai.minGapSec, 8) * 1000 || replying) return;
      const r = brainReply(u, text);
      if (r.text === null && !direct) return;              // le cerveau juge qu'il vaut mieux se taire (emoji, bruit...)
      chatSinceReply = 0;
      lastReplyAt = t;
      const speak = (reply) => say(reply, { prio: direct ? 2 : 1, user: pub(u), quote: text.slice(0, 120), kind: 'reply' });
      // Escalade vers un vrai LLM (Grok/Claude) UNIQUEMENT si : confiance locale basse sur une question/mention, ou tirage "vitrine"
      const wantLLM = opts.llm && cfg.ai.enabled && t - (opts.llmLastAt || 0) >= cfg.ai.minGapSec * 1000 &&
        ((r.escalate && direct) || (direct && rand() < (cfg.ai.llmSampleRate || 0)));
      if (wantLLM) {
        replying = true; opts.llmLastAt = t;
        Promise.resolve(opts.llm(ctxFor('reply', u, text)))
          .then((out) => { if (out) stats.llm = (stats.llm || 0) + 1; speak(out || r.text || localReply('chat', u, text)); })
          .catch(() => speak(r.text || localReply('chat', u, text)))
          .then(() => { replying = false; });
      } else { stats.local = (stats.local || 0) + 1; speak(r.text || localReply('chat', u, text)); }
    }

    // ------------------------------------------------------------------ scène / ambiance
    const SCENE_CMDS = { pluie: { weather: 'rain' }, neige: { weather: 'snow' }, orage: { weather: 'storm' }, clair: { weather: 'clear' }, feu: { fire: 'toggle' }, aurore: { aurora: true }, nuit: { forceNight: true } };
    function applyScene(patch, source) {
      const t = now();
      if (patch.weather) scene.weather = patch.weather;
      if (patch.fire !== undefined) scene.fire = patch.fire === 'toggle' ? !scene.fire : !!patch.fire;
      if (patch.aurora !== undefined) { scene.aurora = !!patch.aurora; scene.auroraUntil = patch.aurora ? t + 5 * 60000 : 0; }
      if (patch.forceNight !== undefined) scene.forceNight = !!patch.forceNight;
      scene.source = source || 'auto';
      if (source === 'viewers') scene.holdUntil = t + AP.viewerSceneHoldSec * 1000;
      lastSceneApply = t;
      E('scene', { scene: sceneOut() });
    }
    function sceneOut() { return { weather: scene.weather, aurora: scene.aurora, fire: scene.fire, forceNight: scene.forceNight, source: scene.source }; }
    function voteScene(key, u) {
      const t = now();
      while (sceneVotes.length && t - sceneVotes[0].t > 40000) sceneVotes.shift();
      if (!sceneVotes.find((v) => v.key === key && v.uid === u.id)) sceneVotes.push({ t, key, uid: u.id });
      const need = viewers < 20 ? 1 : viewers < 100 ? 2 : 3;
      const count = sceneVotes.filter((v) => v.key === key).length;
      if (count >= need && t - lastSceneApply > 20000) {
        applyScene(SCENE_CMDS[key], 'viewers');
        sceneVotes.splice(0, sceneVotes.length);
        say(fill(pick(['{user} et le chat ont décidé : ça change d\'ambiance !', 'Le chat a voté, j\'ai changé le décor : merci {user} !']), { user: u.name }), { prio: 1, kind: 'scene' });
      } else if (count < need) E('toast', { text: '🗳️ ' + key + ' : ' + count + '/' + need + ' votes' });
    }
    function autoScene() {
      const t = now();
      if (t < scene.holdUntil) return;
      const r = rand();
      const patch = { weather: r < 0.45 ? 'clear' : r < 0.72 ? 'rain' : r < 0.9 ? 'snow' : 'storm', fire: rand() < 0.35 };
      const night = scene.forceNight || hourOfDay() >= 21 || hourOfDay() < 6;
      patch.aurora = night && rand() < 0.3;
      patch.forceNight = false;
      applyScene(patch, 'auto');
    }

    // ------------------------------------------------------------------ commandes de chat
    function handleCommand(u, text) {
      const m = /^!([a-zA-Zéèêàû]+)\s*(.*)$/.exec(text.trim());
      if (!m) return false;
      const cmd = strip(m[1]);
      const arg = m[2] || '';
      const t = now();
      const known = ['pluie', 'neige', 'orage', 'clair', 'feu', 'aurore', 'nuit', 'etoile', 'lanterne', 'coeur', 'voeu', 'top', 'aide', 'blague', 'fait', 'citation', 'niveau', 'points', 'rang', 'team', 'equipe'];
      if (!known.includes(cmd)) return false;
      if (t - u.lastCmdAt < 12000 && cmd !== 'aide') return true;
      u.lastCmdAt = t;
      if (t - u.cmdPtAt > 30000) { u.cmdPtAt = t; addPoints(u, P.command, 'cmd'); }
      addEnergy(2);
      if (SCENE_CMDS[cmd]) voteScene(cmd, u);
      else if (cmd === 'etoile') { E('fx', { effect: 'stars', user: pub(u), text: u.name }); say('Fais un vœu, ' + u.name + ' ✨', { prio: 0, user: pub(u), ttl: 8000 }); }
      else if (cmd === 'lanterne') E('fx', { effect: 'lanterns', user: pub(u), text: u.name });
      else if (cmd === 'coeur') E('fx', { effect: 'hearts', user: pub(u) });
      else if (cmd === 'voeu') {
        const w = moderate(arg.slice(0, 60));
        if (w.ok) { E('fx', { effect: 'lanterns', user: pub(u), text: w.text }); say('Un vœu s\'envole : ' + w.text, { prio: 1, user: pub(u), kind: 'wish' }); }
      } else if (cmd === 'top') {
        const h = top('hour', 3);
        if (h.length) say('Podium de l\'heure : ' + h.map((x, i) => (i + 1) + '. ' + x.name).join(', ') + '. Qui prend la couronne ?', { prio: 1, kind: 'top' });
      } else if (cmd === 'blague' || cmd === 'fait' || cmd === 'citation' || cmd === 'niveau' || cmd === 'points' || cmd === 'rang') {
        const q = { blague: 'raconte une blague', fait: 'une anecdote', citation: 'une citation motivante' }[cmd] || 'mes points';
        const r = brainReply(u, q);
        if (r.text) say(r.text, { prio: 2, user: pub(u), kind: 'cmd', ttl: 20000 });
      } else if (cmd === 'team' || cmd === 'equipe') {
        const r = director ? director.join(u.id, arg) : null;
        if (r) { addPoints(u, 10, 'team'); E('toast', { text: r.girl.emoji + ' ' + u.name + ' rejoint la team ' + r.girl.name + ' !' }); if (r.changed) say(girlLine(r.girl.id, 'fan', { user: u.name }), { prio: 2, user: pub(u), kind: 'fan', speaker: r.girl, ttl: 20000 }); }
        else E('toast', { text: 'Choisis ta team : !team mika · rin · hana · sora · yuzu', long: true });
      } else if (cmd === 'aide') E('toast', { text: 'Commandes : !team <fille> !pluie !neige !feu !aurore !etoile !lanterne !voeu !blague !niveau', long: true });
      return true;
    }

    // ------------------------------------------------------------------ quiz / sondages
    function quizIndexFromText(q, text) {
      const t = strip(text).trim();
      if (/^[1-9]$/.test(t) && +t <= q.options.length) return +t - 1;
      if (/^[a-d]$/.test(t) && t.charCodeAt(0) - 97 < q.options.length) return t.charCodeAt(0) - 97;
      for (let i = 0; i < q.options.length; i++) {
        const o = strip(q.options[i]).replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/)[0];
        if (o && o.length >= 3 && t === o) return i;
      }
      return -1;
    }
    function startQuiz(item) {
      if (quiz) return;
      let it = item;
      if (!it) {
        const pool = content.quiz.filter((x) => !quizHistory.includes(x.q));
        it = pick(pool.length ? pool : content.quiz);
        quizHistory.push(it.q);
        if (quizHistory.length > Math.min(12, content.quiz.length - 1)) quizHistory.shift();
      }
      const dur = (it.type === 'quiz' ? 45 : 55) * 1000;
      quiz = { id: Math.floor(now() / 1000), type: it.type, q: it.q, options: it.options, answer: it.answer, say: it.say, scene: it.scene, voters: new Map(), counts: it.options.map(() => 0), endsAt: now() + dur, startAt: now(), lastEmit: 0 };
      E('quiz', { id: quiz.id, type: quiz.type, q: quiz.q, options: quiz.options, endsAt: quiz.endsAt, dur, counts: quiz.counts });
      say((it.type === 'quiz' ? 'Question du moment : ' : 'Sondage du moment : ') + it.q + ' Répondez avec ' + it.options.map((o, i) => (i + 1)).join(', ') + ' dans le chat.', { prio: 2, kind: 'quiz' });
    }
    function quizVote(u, text) {
      if (!quiz) return;
      const idx = quizIndexFromText(quiz, text);
      if (idx < 0 || quiz.voters.has(u.id)) return;
      quiz.voters.set(u.id, { idx, t: now() });
      quiz.counts[idx]++;
      if (quiz.type === 'poll') addPoints(u, P.pollVote, 'poll');
      if (now() - quiz.lastEmit > 800) { quiz.lastEmit = now(); E('quizVote', { id: quiz.id, counts: quiz.counts }); }
    }
    function endQuiz() {
      const q = quiz;
      quiz = null;
      const res = { id: q.id, type: q.type, counts: q.counts, total: q.voters.size, answer: q.answer, options: q.options };
      let line;
      if (q.type === 'quiz') {
        const good = [...q.voters.entries()].filter((e) => e[1].idx === q.answer).sort((a, b) => a[1].t - b[1].t);
        const winners = good.map((e, i) => { const u = users.get(e[0]); addPoints(u, P.quizCorrect + (i === 0 ? P.quizFirstBonus : 0), 'quiz'); return pub(u); });
        res.winners = winners.slice(0, 3);
        line = q.say + (winners.length ? ' Bravo ' + winners.slice(0, 3).map((w) => w.name).join(', ') + (winners.length > 3 ? ' et ' + (winners.length - 3) + ' autres' : '') + ' !' : ' Personne n\'a trouvé cette fois, mais bravo d\'avoir tenté !');
      } else {
        const max = Math.max.apply(null, q.counts);
        const win = q.counts.indexOf(max);
        res.winner = max > 0 ? win : -1;
        line = max > 0 ? 'Résultat : ' + q.options[win] + ' l\'emporte avec ' + Math.round((max / Math.max(1, q.voters.size)) * 100) + '% ! ' + q.say : 'Personne n\'a voté... ' + q.say;
        if (max > 0 && q.scene && q.scene[win]) {
          const map = { rain: { weather: 'rain' }, fire: { fire: true }, snow: { weather: 'snow' } };
          if (map[q.scene[win]]) applyScene(map[q.scene[win]], 'viewers');
        }
      }
      E('quizResult', res);
      say(line, { prio: 2, kind: 'quiz' });
    }

    // ------------------------------------------------------------------ messages d'incitation (CTA)
    function pushCTA() {
      const h = hourOfDay();
      const top3 = top('hour', 3);
      const cats = [['comment', 3], ['command', 3], ['like', 2], ['share', 2], ['follow', 1.5], ['goal', 1.5], ['support', 0.4]];
      if (top3.length) cats.push(['top', 2.5]);
      if (h >= 0 && h < 5) cats.push(['night', 2.5]);
      const pool = cats.filter((c) => !lastCtaCats.slice(-2).includes(c[0]));
      let r = rand() * pool.reduce((s, c) => s + c[1], 0);
      let cat = pool[0][0];
      for (const c of pool) { r -= c[1]; if (r <= 0) { cat = c[0]; break; } }
      lastCtaCats.push(cat);
      if (lastCtaCats.length > 4) lastCtaCats.shift();
      const list = content.cta[cat];
      if (!list || !list.length) return;
      const pct = Math.round((goal.energy / goal.target) * 100);
      const text = fill(pickFresh(list, 12), { host: HOST, top: top3[0] ? top3[0].name : 'personne', topPts: top3[0] ? top3[0].pts : 0, pct, remain: Math.max(0, Math.round(goal.target - goal.energy)), viewers });
      cta = { text, cat };
      E('cta', cta);
      if (rand() < 0.4 && hostQ.length < 2) say(text, { prio: 0, kind: 'cta', ttl: 20000 });
    }

    // ------------------------------------------------------------------ cadeaux
    function giftAction(g, total) {
      const byId = giftCfg.byId && g.id != null ? giftCfg.byId[String(g.id)] : null;
      let byName = null;
      if (giftCfg.byName && g.name) { const k = Object.keys(giftCfg.byName).find((x) => x.toLowerCase() === String(g.name).toLowerCase()); if (k) byName = giftCfg.byName[k]; }
      let tierDef = null;
      for (const t of giftCfg.tiers || []) if (total >= t.min) tierDef = t;
      const base = Object.assign({}, tierDef || { tier: 1, effect: 'hearts', banner: 'small', sound: 'pop' });
      const act = Object.assign(base, byName || {}, byId || {});
      act.mapped = !!(byName || byId);
      act.effects = [].concat(act.effect || []);
      act.tier = act.tier || (tierDef ? tierDef.tier : 1);
      if (byName && !byName.tier && tierDef) act.tier = tierDef.tier;
      return act;
    }
    function handleGift(e) {
      const u = getUser(e.user);
      const g = e.gift || {};
      const count = Math.max(1, Math.floor(e.count || 1));
      const unit = Math.max(0, +g.diamonds || 0);
      const total = unit * count;
      const act = giftAction(g, total || unit);
      const key = g.name || ('#' + g.id);
      const sg = seenGifts[key] || (seenGifts[key] = { diamonds: unit, n: 0, mapped: act.mapped });
      sg.n += count; sg.diamonds = unit || sg.diamonds; sg.mapped = act.mapped;
      stats.gifts += count; stats.diamonds += total; totals.gifts += count; totals.diamonds += total;
      u.gifts += count; u.diamonds += total;
      addPoints(u, P.giftBase + total * P.giftPerDiamond + (act.points || 0), 'gift');
      addEnergy(total * cfg.goal.weights.diamond + 10);
      const pu = pub(u);
      E('gift', { user: pu, gift: { name: g.name || 'Cadeau', diamonds: unit, image: g.image || '' }, count, total, tier: act.tier, effects: act.effects, banner: act.banner || 'small', sound: act.sound || 'pop', key: u.id + '|' + key });
      if (act.scene) applyScene(act.scene, 'gift');
      const v = { user: u.name, USER: u.name.toUpperCase(), gift: g.name || 'ce cadeau', GIFT: String(g.name || 'ce cadeau').toUpperCase(), count };
      const hype = act.hype !== undefined ? !!act.hype : act.tier >= 4;
      if (director) giftDance(pu, v, act, g, total, count);
      else if (hype) hypeGift(pu, v, act);
      else if (act.say) say(fill(act.say, v), { prio: 3, user: pu, kind: 'gift' });
      else if (act.tier >= 2) say(localReply('gift', u, '', { gift: v.gift }), { prio: 2, user: pu, kind: 'gift' });
      else queueSmallGift(pu, v);
      if (opts.onAction) opts.onAction({ kind: 'gift', user: pu, gift: { id: g.id, name: g.name, diamonds: unit }, count, total, action: act });
    }
    // ---- mode danseuses : cadeau -> danse (solo/duo) ou show de groupe, remerciement dans la personnalité de la fille concernée
    const girlLine = (id, kind, v) => { const g = girlsCfg.find((x) => x.id === id) || girlsCfg[0]; const arr = (g.lines && g.lines[kind]) || (g.lines && g.lines.thanks) || ['Merci {user} !']; return fill(pick(arr), v); };
    function giftDance(pu, v, act, g, total, count) {
      const key = g.name || ('#' + g.id); giftCounts[key] = (giftCounts[key] || 0) + count; dirtyBoard = true;
      const isShow = !!act.show || total >= (dancesCfg.groupMinDiamonds || 500);
      if (isShow) {
        const keys = Object.keys(dancesCfg.shows), showId = act.show && dancesCfg.shows[act.show] ? act.show : keys[showRR++ % keys.length], star = dancesCfg.shows[showId].star;
        director.request({ kind: 'show', id: showId, user: pu, count, tier: act.tier, total });
        const others = girlsCfg.map((x) => x.id).filter((x) => x !== star), second = pick(others), third = pick(others.filter((x) => x !== second));
        say(girlLine(star, 'hype', v), { prio: 4, user: pu, kind: 'gift', excited: true, interrupt: true, ttl: 60000, speaker: director.gpub(star) });
        say(girlLine(second, 'hype', v), { prio: 4, user: pu, kind: 'gift', excited: true, ttl: 60000, speaker: director.gpub(second) });
        say(girlLine(third, 'thanks', v), { prio: 4, user: pu, kind: 'gift', ttl: 60000, speaker: director.gpub(third) });
        return;
      }
      const danceId = act.dance && dancesCfg.dances[act.dance] ? act.dance : director.genericDance();
      director.request({ kind: 'dance', id: danceId, user: pu, count, tier: act.tier, total });
      const owner = dancesCfg.dances[danceId].owner;
      if (act.tier >= 2) say(girlLine(owner, 'thanks', v), { prio: 3, user: pu, kind: 'gift', speaker: director.gpub(owner), ttl: 30000 });
      else queueSmallGift(pu, v, owner);
    }
    // Gros cadeau : le bot "crie de joie" (3 phrases d'affilée, voix excitée, coupe la parole en cours)
    function hypeGift(pu, v, act) {
      const t = now(), H = content.hype || { open: ['{user} ! {gift} !'], mid: [], end: [] };
      if (t - lastHypeAt < 6000 && act.tier < 6) { say(fill(pick(H.open), v), { prio: 4, user: pu, kind: 'gift', excited: true, ttl: 30000 }); return; }   // rafale du même cadeau : une seule phrase
      lastHypeAt = t;
      const lines = [fill(act.say || pick(H.open), v)];
      if (H.mid && H.mid.length) lines.push(fill(pick(H.mid), v));
      if (H.end && H.end.length) lines.push(fill(pick(H.end), v));
      lines.forEach((l, i) => say(l, { prio: 4, user: pu, kind: 'gift', excited: i < 2, interrupt: i === 0, ttl: 60000 }));
    }
    // Petits cadeaux (rose...) : on attend 3,5 s sans nouveau cadeau du même spectateur, puis une réaction personnalisée (avec le total du combo)
    function queueSmallGift(pu, v, girl) {
      const e = smallGifts.get(pu.id) || { user: pu, gift: v.gift, count: 0, at: 0 }; e.girl = girl || e.girl;
      e.count += v.count; e.gift = v.gift; e.at = now(); smallGifts.set(pu.id, e);
    }
    function flushSmallGifts() {
      if (!smallGifts.size) return;
      const t = now(), due = [];
      for (const [k, e] of smallGifts) if (t - e.at >= 3500) { due.push(e); smallGifts.delete(k); }
      if (!due.length) return;
      const S = (content.local && content.local.smallGift) || { single: ['Merci {user} pour {gift} !'], multi: ['Merci {user} pour {count} {gift} !'] };
      if (due.length === 1) { const e = due[0]; if (director && e.girl) say(girlLine(e.girl, 'thanks', { user: e.user.name, gift: e.gift, count: e.count }) + (e.count > 1 ? ' ' + e.count + ' ' + e.gift + ' d\'un coup !' : ''), { prio: 2, user: e.user, kind: 'gift', ttl: 25000, speaker: director.gpub(e.girl) }); else say(fill(pick(e.count > 1 ? S.multi : S.single), { user: e.user.name, gift: e.gift, count: e.count }), { prio: 2, user: e.user, kind: 'gift', ttl: 25000 }); }
      else { const names = due.slice(0, 3).map((e) => e.user.name); say('Merci ' + names.slice(0, -1).join(', ') + ' et ' + names[names.length - 1] + ' pour vos cadeaux, ça fait briller le lac !', { prio: 2, kind: 'gift', ttl: 25000 }); }
    }

    // ------------------------------------------------------------------ événements d'entrée
    function onChat(e) {
      const u = getUser(e.user);
      const m = moderate(e.text);
      if (!m.ok) { stats.blocked++; return; }
      const text = m.text;
      const t = now();
      const firstTime = u.chats === 0;
      if (handleCommand(u, text)) { u.chats++; lastChatAt = t; return; }
      if (quiz) quizVote(u, text);
      let gained = 0;
      if (t - u.lastChatPt >= P.chatMinGapSec * 1000 && strip(text) !== strip(u.lastMsg)) {
        gained = P.chat + (text.includes('?') ? P.chatQuestionBonus : 0);
        u.lastChatPt = t;
        addPoints(u, gained, 'chat');
        addEnergy(cfg.goal.weights.chat);
      }
      u.lastMsg = text; u.chats++;
      stats.chats++; totals.chats++;
      lastChatAt = t;
      recentChatters.push({ id: u.id, name: u.name });
      if (recentChatters.length > 60) recentChatters.shift();
      const pu = pub(u);
      const line = { user: pu, text, gained, firstTime };
      recentChat.push(line);
      if (recentChat.length > 24) recentChat.shift();
      E('chat', line);
      if (/[❤💖💗🥰😍💞💕]/.test(text) && t - lastHeartFx > 2500) { lastHeartFx = t; E('fx', { effect: 'hearts', user: pu, small: true }); }
      maybeReply(u, text, { firstTime });
    }
    function onLike(e) {
      const u = getUser(e.user);
      const t = now();
      const c = clamp(Math.floor(e.count || 1), 1, 200);
      if (t - u.likeWinAt > 60000) { u.likeWinAt = t; u.likeWin = 0; }
      const room = Math.max(0, P.likeCapPerMin - u.likeWin);
      const credit = Math.min(c, room);
      u.likeWin += credit;
      u.likes += c; stats.likes += c; totals.likes += c;
      if (credit) { addPoints(u, credit * P.like, 'like'); addEnergy(credit * cfg.goal.weights.like); }
      E('like', { user: pub(u), count: c, total: e.total || totals.likes });
    }
    function onShare(e) {
      const u = getUser(e.user);
      u.shares++; stats.shares++; totals.shares++;
      addPoints(u, P.share, 'share');
      addEnergy(cfg.goal.weights.share);
      E('share', { user: pub(u) });
      if (director) director.request({ kind: 'dance', id: 'share', user: pub(u), tier: 2, total: 20 });
      say(localReply('share', u), { prio: 2, user: pub(u), kind: 'share' });
      if (opts.onAction) opts.onAction({ kind: 'share', user: pub(u) });
    }
    function onFollow(e) {
      const u = getUser(e.user);
      if (u.follows > 0) return;
      u.follows++; stats.follows++; totals.follows++;
      addPoints(u, P.follow, 'follow');
      addEnergy(cfg.goal.weights.follow);
      E('follow', { user: pub(u) });
      if (director) director.request({ kind: 'dance', id: 'follow', user: pub(u), tier: 2, total: 20 });
      say(localReply('follow', u), { prio: 2, user: pub(u), kind: 'follow' });
      if (opts.onAction) opts.onAction({ kind: 'follow', user: pub(u) });
    }
    function onJoin(e) {
      const u = getUser(e.user);
      const t = now();
      if (t - u.lastJoinAt < 10 * 60000) return;
      const first = u.lastJoinAt === 0;
      u.lastJoinAt = t; stats.joins++;
      if (first) addPoints(u, P.join, 'join');
      addEnergy(cfg.goal.weights.join);
      if (t - lastJoinToast > 1200) { lastJoinToast = t; E('join', { user: pub(u) }); }
    }

    function handle(e) {
      try {
        switch (e.type) {
          case 'chat': return onChat(e);
          case 'like': return onLike(e);
          case 'gift': return handleGift(e);
          case 'share': return onShare(e);
          case 'follow': return onFollow(e);
          case 'join': return onJoin(e);
          case 'viewers': viewers = Math.max(0, e.n | 0); return E('viewers', { n: viewers });
          case 'live': live = !!e.on; return E('live', { on: live });
        }
      } catch (err) { if (opts.onError) opts.onError(err); }
    }

    // ------------------------------------------------------------------ horloge : pilote automatique
    function rollover() {
      const hk = hourKey();
      if (hk !== hourId) {
        const prev = top('hour', 3);
        hourId = hk;
        hourPts.clear();
        if (AP.hourlyCrown && prev.length && prev[0].pts >= AP.minPointsCrown) {
          const w = users.get(prev[0].id);
          addPoints(w, P.crownHourBonus, 'crown');
          king = { id: w.id, until: now() + 3600000 };
          dirtyTop = true;
          E('crown', { kind: 'hour', user: pub(w), pts: prev[0].pts, runnersUp: prev.slice(1) });
          say('Il est ' + new Date(now()).getHours() + ' heures pile ! ' + w.name + ' est couronné(e) star de l\'heure avec ' + prev[0].pts + ' points. Bravo' + (prev[1] ? ', et félicitations à ' + prev.slice(1).map((x) => x.name).join(' et ') : '') + ' !', { prio: 3, user: pub(w), kind: 'crown' });
          if (opts.onAction) opts.onAction({ kind: 'crown', user: pub(w) });
        }
        if (director) {
          const w = director.hourlyReset();
          if (w) { let n = 0; for (const uid of w.fans.slice(0, 300)) { addPoints(getUser({ id: uid }), 40, 'team'); n++; } E('teamwin', { girl: w.girl, fans: n, love: w.love }); say('Team ' + w.girl.name + ' remporte l\'heure' + (n ? ' ! Ses ' + n + ' fans gagnent 40 points chacun.' : ' !'), { prio: 3, kind: 'team', excited: true, speaker: w.girl }); }
        }
        dirtyTop = true;
      }
      const dk = dayKey();
      if (dk !== dayId) {
        const prev = top('day', 3);
        dayId = dk;
        dayPts.clear();
        if (prev.length) {
          const w = users.get(prev[0].id);
          addPoints(w, P.crownDayBonus, 'crown');
          E('crown', { kind: 'day', user: pub(w), pts: prev[0].pts, runnersUp: prev.slice(1) });
          say('Fin de journée : ' + w.name + ' est la star du jour avec ' + prev[0].pts + ' points. Merci à tous d\'avoir fait vivre la scène !', { prio: 3, user: pub(w), kind: 'crown' });
        }
        dirtyTop = true;
      }
    }
    function tick() {
      const t = now();
      try {
        rollover();
        if (quiz && t >= quiz.endsAt) endQuiz();
        if (scene.aurora && scene.auroraUntil && t > scene.auroraUntil) applyScene({ aurora: false }, scene.source);
        if (AP.enabled) {
          if (t >= nextAt.cta) { nextAt.cta = t + between(AP.ctaEverySec) * 1000; pushCTA(); }
          if (t >= nextAt.quiz) { nextAt.quiz = t + between(AP.quizEverySec) * 1000; if (!quiz) startQuiz(); }
          if (t >= nextAt.scene) { nextAt.scene = t + between(AP.sceneEverySec) * 1000; autoScene(); }
          if (t >= nextAt.idle) {
            nextAt.idle = t + between(AP.idleTalkEverySec) * 1000;
            if (t - lastChatAt > 90000 && hostQ.length === 0 && !quiz) say(pickFresh(content.idle, 8), { prio: 0, kind: 'idle', ttl: 15000 });
          }
        }
        flushSmallGifts();
        if (director) { director.tick(); if (dirtyBoard && t >= nextBoard) { dirtyBoard = false; nextBoard = t + 2500; E('giftboard', { panel: giftPanel() }); } }
        pumpHost();
        recomputeTop();
        emitGoal();
        // purge des utilisateurs inactifs sans points (mémoire 24/7)
        if (users.size > 6000) {
          const cut = t - 6 * 3600000;
          for (const [id, u] of users) if (u.pts < 20 && u.last < cut) users.delete(id);
        }
      } catch (err) { if (opts.onError) opts.onError(err); }
    }

    function giftPanel() {
      return (dancesCfg.panel || []).map((name) => { const gc = giftCfg.byName && giftCfg.byName[name] || {}, id = gc.show || gc.dance, def = (dancesCfg.shows && dancesCfg.shows[id]) || (dancesCfg.dances && dancesCfg.dances[id]) || { name: name, icon: '🎁' }; return { gift: name, name: def.name, icon: def.icon, count: giftCounts[name] || 0 }; });
    }
    // ------------------------------------------------------------------ API publique
    function snapshot() {
      recomputeTop(true);
      return {
        scene: sceneOut(), goal: { energy: Math.round(goal.energy), target: goal.target, round: goal.round, title: cfg.goal.title },
        top: { hour: top('hour', 5), day: top('day', 5), all: top('all', 5) }, viewers, live,
        chat: recentChat.slice(-12), cta, host: HOST, stage: director ? director.snapshot() : null, giftboard: director ? giftPanel() : null,
        quiz: quiz ? { id: quiz.id, type: quiz.type, q: quiz.q, options: quiz.options, endsAt: quiz.endsAt, dur: quiz.endsAt - quiz.startAt, counts: quiz.counts } : null,
      };
    }
    function exportState() {
      const keep = [...users.values()].filter((u) => u.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 4000);
      return { v: 1, dayId, users: keep, dayPts: [...dayPts.entries()], totals, goal, seenGifts, brain: brain ? brain.exportState() : [], director: director ? director.exportState() : null, giftCounts, savedAt: now() };
    }
    function importState(s) {
      if (!s || s.v !== 1) return;
      for (const u of s.users || []) { u.lastChatPt = 0; u.lastCmdAt = 0; u.cmdPtAt = 0; u.likeWin = 0; u.likeWinAt = 0; u.lastJoinAt = 0; u.lvl = levelIdx(u.pts); users.set(u.id, u); }
      if (s.dayId === dayId) for (const [k, v] of s.dayPts || []) dayPts.set(k, v);
      Object.assign(totals, s.totals || {});
      if (s.goal) goal = s.goal;
      Object.assign(seenGifts, s.seenGifts || {});
      if (brain && s.brain) brain.importState(s.brain);
      if (director && s.director) director.importState(s.director);
      Object.assign(giftCounts, s.giftCounts || {});
      dirtyTop = true; dirtyGoal = true;
    }
    function fx(effect, params) { E('fx', Object.assign({ effect }, params || {})); }

    return {
      handle, tick, snapshot, exportState, importState, say, fx, moderate, top, addPoints,
      applyScene, startQuiz, localReply, pub,
      getUser: (raw) => getUser(raw),
      setLLM(fn) { opts.llm = fn; },
      stats: () => ({ stats, totals, seenGifts, users: users.size, viewers, live, goal, scene: sceneOut(), quiz: !!quiz, hostQueue: hostQ.length }),
      emit: E, director, dancePanel: giftPanel,
    };
  }

  // ==========================================================================
  // Simulateur de public (démo, tests, ou pour tester l'overlay sans être en live)
  // ==========================================================================
  function createSim(engine, content, rand) {
    rand = rand || Math.random;
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const pool = [];
    for (let i = 0; i < 40; i++) pool.push({ id: 'sim' + i, name: pick(content.names) + (rand() < 0.5 ? '' : Math.floor(rand() * 99)) });
    let viewers = 14;
    const GIFTS = [
      { name: 'Rose', diamonds: 1, w: 40 }, { name: 'TikTok', diamonds: 1, w: 25 }, { name: 'Finger Heart', diamonds: 5, w: 14 },
      { name: 'Doughnut', diamonds: 30, w: 8 }, { name: 'Hand Hearts', diamonds: 100, w: 5 }, { name: 'Swan', diamonds: 699, w: 2.2 },
      { name: 'Galaxy', diamonds: 1000, w: 1.4 }, { name: 'Lion', diamonds: 29999, w: 0.3 }, { name: 'Universe', diamonds: 34999, w: 0.1 },
    ];
    function gift() { let r = rand() * GIFTS.reduce((s, g) => s + g.w, 0); for (const g of GIFTS) { r -= g.w; if (r <= 0) return g; } return GIFTS[0]; }
    let acc = 0;
    function step(intensity) {
      intensity = intensity || 1;
      viewers = Math.max(3, Math.round(viewers + (rand() - 0.48) * 3));
      engine.handle({ type: 'viewers', n: viewers });
      const u = () => pick(pool);
      if (rand() < 0.5 * intensity) engine.handle({ type: 'join', user: u() });
      if (rand() < 0.7 * intensity) engine.handle({ type: 'chat', user: u(), text: pick(content.simChat) });
      if (rand() < 0.8 * intensity) engine.handle({ type: 'like', user: u(), count: 1 + Math.floor(rand() * 8) });
      if (rand() < 0.05 * intensity) engine.handle({ type: 'share', user: u() });
      if (rand() < 0.06 * intensity) engine.handle({ type: 'follow', user: u() });
      acc += 0.045 * intensity;
      if (rand() < acc * 0.35) { acc = 0; const g = gift(); engine.handle({ type: 'gift', user: u(), gift: { id: g.name, name: g.name, diamonds: g.diamonds }, count: g.diamonds <= 5 ? 1 + Math.floor(rand() * 5) : 1 }); }
      const qz = engine.stats().quiz;
      if (qz && rand() < 0.5) engine.handle({ type: 'chat', user: u(), text: String(1 + Math.floor(rand() * 3)) });
    }
    return { step, users: pool };
  }

  return { createEngine, createSim, strip };
});
