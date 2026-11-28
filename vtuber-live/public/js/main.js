/* Orchestration : source d'événements (serveur SSE ou moteur local en mode démo), scène 3D, boucle de rendu, robustesse 24/7. */
(function () {
  const LL = window.LL, UI = LL.UI, $ = (id) => document.getElementById(id);
  const DEMO = !!window.LL_DEMO || LL.q('demo', '0') === '1';
  const OBS = LL.q('obs', '0') === '1';
  if (OBS) document.body.classList.add('obs');
  const base = LL.q('server', '');

  // ---------------------------------------------------------------- mise à l'échelle 1080x1920
  const stage = $('stage');
  function fit() { const s = Math.min(innerWidth / 1080, innerHeight / 1920); stage.style.transform = 'scale(' + s + ')'; stage.style.left = Math.round((innerWidth - 1080 * s) / 2) + 'px'; stage.style.top = Math.round((innerHeight - 1920 * s) / 2) + 'px'; }
  addEventListener('resize', fit); fit();

  // ---------------------------------------------------------------- qualité
  const small = Math.min(innerWidth, innerHeight) < 700 && !OBS;
  const quality = parseFloat(LL.q('q', small ? '0.55' : '1'));
  LL.Scene.init($('bg'), quality); LL.FX.init($('fx'), quality, stage);
  let girls = [];
  const girlById = (id) => girls.find((g) => g.id === id);

  // ---------------------------------------------------------------- 3D : initialisée quand le module et la config sont prêts
  let stageReady = false, stageQueue = [];
  function init3d() {
    if (stageReady || !girls.length || !LL.Stage) return;
    const c = $('stage3d'); const q3 = Math.min(1, quality);
    LL.Stage.init(c, girls, q3); c.style.width = '1080px'; c.style.height = '1250px'; stageReady = true;
    stageQueue.forEach((f) => f()); stageQueue = [];
  }
  const whenStage = (f) => (stageReady ? f() : stageQueue.push(f));
  if (LL.Stage) init3d(); else window.addEventListener('stage3d-loaded', init3d, { once: true });

  // ---------------------------------------------------------------- événements -> affichage
  const FXMAP = { hearts: 1, petals: 1, fireworks: 1, lanterns: 1, stars: 1, aurora: 1, fireflies: 1, gold: 1, cosmos: 1, whale: 1, rainbow: 1, confetti: 1 };
  let lastTick = 0, lastBoot = null, finaleTimer = null, lastLayoutSig = '';
  const H = {
    init(ev) {
      if (lastBoot && ev.boot && lastBoot !== ev.boot) { location.reload(); return; }   // le serveur a redémarré : on recharge (24/7)
      lastBoot = ev.boot; UI.setShow(ev.config); applySnap(ev.snap);
    },
    chat: UI.addChat,
    like(ev) { LL.Scene.addFireflies(Math.min(3, 1 + Math.floor(ev.count / 6))); if (Date.now() - lastTick > 350) { lastTick = Date.now(); LL.Audio.sfx('tick'); } },
    gift(ev) {
      UI.giftAlert(ev);
      const mult = ev.tier >= 5 ? 1 : ev.tier >= 3 ? 1 : 0.7;
      (ev.effects || []).forEach((e, i) => setTimeout(() => FXMAP[e] && FXMAP[e] && ['whale', 'rainbow', 'aurora'].indexOf(e) < 0 && LL.FX.run(e, { tier: ev.tier, mult, user: ev.user }), i * 350));
      if (ev.banner === 'big' || ev.banner === 'mega') UI.bigGift(ev);
      LL.Scene.addFireflies(ev.tier * 4);
    },
    follow(ev) { UI.simpleAlert('follow', ev.user, 'vient de s\'abonner 🎉', '💚'); LL.FX.run('confetti', { mult: 0.5 }); LL.Audio.sfx('ping'); },
    share(ev) { UI.simpleAlert('share', ev.user, 'a partagé le live ✨', '🔁'); LL.FX.run('confetti', { mult: 1 }); LL.Audio.sfx('ping'); },
    join(ev) { UI.toast('✨ ' + ev.user.name + ' est arrivé(e)'); },
    say(ev) { UI.say(ev); if (ev.excited) { LL.FX.shake(6, 0.6); LL.Audio.sfx('cheer'); } },
    top(ev) { UI.setTop(ev); },
    goal(ev) { UI.setGoal(ev); },
    viewers(ev) { UI.setViewers(ev.n); },
    live(ev) { UI.setLive(ev.on); },
    scene(ev) { LL.Scene.setState(ev.scene); },
    cta(ev) { UI.showCTA(ev); },
    toast(ev) { UI.toast(ev.text, ev.long); },
    quiz(ev) { UI.showQuiz(ev); },
    quizVote(ev) { UI.quizVotes(ev); },
    quizResult(ev) { UI.quizResult(ev); },
    levelup(ev) { UI.simpleAlert('level', ev.user, 'passe <em>' + UI.esc(ev.level) + '</em> ' + ev.icon, ev.icon); LL.Audio.sfx('levelup'); },
    crown(ev) { UI.crown(ev); LL.Audio.sfx('crown'); LL.FX.run('fireworks', { tier: 4 }); LL.FX.run('confetti', {}); },
    festival(ev) { UI.festival(ev); LL.Audio.sfx('festival'); LL.FX.run('fireworks', { tier: 4 }); LL.FX.run('hearts', { tier: 4 }); },
    fx(ev) { if (FXMAP[ev.effect]) LL.FX.run(ev.effect, { text: ev.text, small: ev.small, tier: 2, user: ev.user, x: ev.effect === 'lanterns' ? 250 + Math.random() * 580 : undefined }); },
    // --- scène de danse
    giftboard(ev) { UI.setDancePanel(ev.panel); },
    teams(ev) { UI.setTeams(ev, girls); },
    teamwin(ev) { UI.toast(ev.girl.emoji + ' Team ' + ev.girl.name + ' gagne l\'heure !', true); LL.FX.run('confetti', { mult: 1 }); LL.Audio.sfx('crown'); },
    stage(ev) {
      whenStage(() => LL.Stage.onStage(ev));
      UI.showDance(ev);
      const lead = ev.lead && ev.girls && ev.girls[ev.lead.id];
      if (ev.mode === 'idle') { LL.Audio.setIntensity(1); return; }
      if (lead && lead.pos) LL.Scene.setSpot((lead.pos.x + 1) / 2, ev.lead.color);
      if (ev.mode === 'show') {
        LL.Audio.setIntensity(2); LL.Audio.riser(); LL.FX.shake(7, 0.9); LL.FX.flash('radial-gradient(circle at 50% 70%,#fff,#d99bff 40%,transparent 75%)', 900); LL.Scene.lightning();
        LL.FX.run('fireworks', { tier: 4 }); LL.Audio.sfx('epic');
        clearTimeout(finaleTimer); finaleTimer = setTimeout(() => { LL.FX.run('confetti', { mult: 1.4 }); LL.FX.run('fireworks', { tier: 5 }); LL.FX.run('hearts', { tier: 4 }); LL.Audio.sfx('cosmic'); LL.Audio.setIntensity(1); }, ev.finaleAt || Math.max(1000, ev.dur - 3000));
      } else { LL.Audio.setIntensity(ev.tier >= 3 ? 2 : 1); if (ev.tier >= 2) LL.FX.run('hearts', { small: true, tier: 2 }); LL.Audio.sfx(ev.tier >= 3 ? 'bell' : 'chime'); }
    },
    stage_extend(ev) { whenStage(() => LL.Stage.onExtend(ev)); UI.extendDance(ev); LL.FX.run('hearts', { small: true, tier: 1 }); },
    stage_end() {},
  };
  function applySnap(s) {
    if (!s) return;
    LL.Scene.setState(s.scene); UI.setGoal(s.goal); UI.setTop(s.top); UI.setViewers(s.viewers); UI.setLive(s.live);
    if (s.giftboard) UI.setDancePanel(s.giftboard);
    if (s.quiz) UI.showQuiz(s.quiz);
    if (s.cta) UI.showCTA(s.cta);
    if (s.stage) { whenStage(() => LL.Stage.stage.setIdleLayout(s.stage.layout, true)); UI.setTeams({ top: s.stage.ranking[0], girls: girls.map((g) => ({ id: g.id, fans: (s.stage.teams || {})[g.id] || 0, love: (s.stage.love || {})[g.id] || 0 })) }, girls); }
  }
  function dispatch(ev) { const f = H[ev.t]; if (f) { try { f(ev); } catch (e) { console.error('overlay', ev.t, e); } } }

  // ---------------------------------------------------------------- source 1 : serveur (SSE, reconnexion automatique)
  let es = null, lastMsg = Date.now();
  function connect() {
    try { if (es) es.close(); } catch (e) { /* ignore */ }
    es = new EventSource(base + '/events');
    es.onmessage = (m) => { lastMsg = Date.now(); try { dispatch(JSON.parse(m.data)); } catch (e) { /* ignore */ } };
    es.onerror = () => { try { es.close(); } catch (e) { /* ignore */ } setTimeout(connect, 2000); };
  }
  setInterval(() => { if (!DEMO && Date.now() - lastMsg > 45000) { lastMsg = Date.now(); connect(); } }, 5000);
  if (!DEMO) setTimeout(() => location.reload(), 6 * 3600 * 1000 + Math.random() * 600000);

  // ---------------------------------------------------------------- source 2 : démo (le moteur tourne dans le navigateur)
  async function startDemo() {
    const j = (f) => fetch(f).then((r) => r.json());
    const [config, gifts, content, dances] = await Promise.all([j('config/engine.json'), j('config/gifts.json'), j('config/content.json'), j('config/dances.json')]);
    config.autopilot = Object.assign(config.autopilot, { ctaEverySec: [22, 34], quizEverySec: [90, 130], idleTalkEverySec: [30, 50], sceneEverySec: [110, 170], viewerSceneHoldSec: 60 });
    config.ai.enabled = false; dances.rules = Object.assign(dances.rules, { idleMiniEverySec: [14, 24], idleShowEverySec: [70, 110] });
    const eng = window.LiveEngine.createEngine({ config, gifts, content, girls, dances, emit: dispatch });
    const sim = window.LiveEngine.createSim(eng, content);
    UI.setShow({ show: config.show, tts: config.tts }); applySnap(eng.snapshot());
    setInterval(() => { eng.tick(); sim.step(LL.demoIntensity || 0.35); }, 1000);
    eng.director.idleEvent();
    $('demobar').hidden = OBS;
    $('demobar').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; LL.Audio.resume();
      const [k, a, d] = b.dataset.d.split(':'), u = sim.users[Math.floor(Math.random() * sim.users.length)];
      if (k === 'gift') eng.handle({ type: 'gift', user: u, gift: { id: a, name: a, diamonds: +d }, count: 1 });
      else if (k === 'team') { const gi = girls[Math.floor(Math.random() * girls.length)]; eng.handle({ type: 'chat', user: u, text: '!team ' + gi.name }); }
      else if (k === 'crown') eng.emit('crown', { kind: 'hour', user: eng.pub(eng.getUser(u)), pts: 480 + Math.floor(Math.random() * 400), runnersUp: [] });
      else if (k === 'sound') { const m = LL.Audio.toggleMute(); b.textContent = m ? '🔇' : '🔊'; }
    });
    window.LL.demoEngine = eng;
  }

  // ---------------------------------------------------------------- audio
  const hint = $('soundhint');
  function tryAudio() { LL.Audio.resume(); setTimeout(() => hint.classList.toggle('on', !LL.Audio.running() && !OBS && !LL.Audio.isMuted()), 600); }
  ['pointerdown', 'keydown', 'touchstart'].forEach((e) => addEventListener(e, () => { LL.Audio.resume(); hint.classList.remove('on'); }, { passive: true }));
  hint.addEventListener('click', () => { LL.Audio.resume(); hint.classList.remove('on'); });
  tryAudio(); setInterval(() => { if (LL.Audio.running()) hint.classList.remove('on'); else if (!OBS) tryAudio(); }, 4000);

  // ---------------------------------------------------------------- boucle de rendu + qualité adaptative
  let last = performance.now(), acc = 0, slow = 0, bgEvery = 1, bgSkip = 0, frames = 0, fpsT = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    LL.FX.frame(dt);
    if (stageReady) LL.Stage.frame(dt);
    acc += dt; bgSkip++;
    if (bgSkip >= bgEvery) { LL.Scene.frame(acc); acc = 0; bgSkip = 0; }
    fpsT += dt; frames++;
    if (fpsT >= 3) {
      const fps = frames / fpsT; frames = 0; fpsT = 0;
      if (fps < 24) { slow++; if (slow >= 2 && bgEvery < 3) { bgEvery++; LL.FX.setBudget(0.6); slow = 0; } } else if (fps > 52 && bgEvery > 1) { bgEvery--; LL.FX.setBudget(1); slow = 0; } else slow = 0;
    }
  }
  requestAnimationFrame(loop);

  // ---------------------------------------------------------------- go
  UI.renderPodium(true);
  fetch(base + '/config/girls.json').then((r) => r.json()).then((g) => { girls = g; init3d(); if (DEMO) startDemo().catch((e) => console.error('démo', e)); else connect(); });
  window.LL.dispatch = dispatch;
})();
