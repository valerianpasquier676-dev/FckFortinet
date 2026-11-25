/* Orchestration : source d'événements (serveur SSE ou moteur local en mode démo), boucle de rendu, robustesse 24/7. */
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

  // ---------------------------------------------------------------- événements -> affichage
  const FXMAP = { hearts: 1, petals: 1, fireworks: 1, lanterns: 1, stars: 1, aurora: 1, fireflies: 1, gold: 1, cosmos: 1, whale: 1, rainbow: 1, confetti: 1 };
  let likeAcc = 0, lastTick = 0, lastBoot = null;
  const H = {
    init(ev) {
      if (lastBoot && ev.boot && lastBoot !== ev.boot) { location.reload(); return; }   // le serveur a redémarré : on recharge (24/7)
      lastBoot = ev.boot; UI.setShow(ev.config); applySnap(ev.snap);
    },
    chat: UI.addChat,
    like(ev) { likeAcc += ev.count; LL.Scene.addFireflies(Math.min(3, 1 + Math.floor(ev.count / 6))); if (Date.now() - lastTick > 350) { lastTick = Date.now(); LL.Audio.sfx('tick'); } },
    gift(ev) {
      UI.giftAlert(ev);
      const mult = ev.tier >= 5 ? 1 : ev.tier >= 3 ? 1 : 0.7;
      (ev.effects || []).forEach((e, i) => setTimeout(() => FXMAP[e] && LL.FX.run(e, { tier: ev.tier, mult, user: ev.user }), i * 350));
      if (ev.banner === 'big' || ev.banner === 'mega') UI.bigGift(ev);
      if (ev.effects && ev.effects.includes('whale')) LL.Audio.sfx('whale');
      LL.Scene.addFireflies(ev.tier * 4);
    },
    follow(ev) { UI.simpleAlert('follow', ev.user, 'vient de s\'abonner 🎉', '💚'); LL.FX.run('confetti', { mult: 0.5 }); LL.Audio.sfx('ping'); },
    share(ev) { UI.simpleAlert('share', ev.user, 'a partagé le live ✨', '🔁'); LL.FX.run('confetti', { mult: 1 }); LL.Audio.sfx('ping'); },
    join(ev) { UI.toast('🌙 ' + ev.user.name + ' est arrivé(e)'); },
    say(ev) { UI.say(ev); if (ev.excited) { LL.FX.shake(7, 0.7); LL.Audio.sfx('cheer'); } },
    top(ev) { UI.setTop(ev); },
    goal(ev) { UI.setGoal(ev); },
    viewers(ev) { UI.setViewers(ev.n); },
    live(ev) { UI.setLive(ev.on); },
    scene(ev) { applyScene(ev.scene); },
    cta(ev) { UI.showCTA(ev); },
    toast(ev) { UI.toast(ev.text, ev.long); },
    quiz(ev) { UI.showQuiz(ev); },
    quizVote(ev) { UI.quizVotes(ev); },
    quizResult(ev) { UI.quizResult(ev); },
    levelup(ev) { UI.simpleAlert('level', ev.user, 'passe <em>' + UI.esc(ev.level) + '</em> ' + ev.icon, ev.icon); LL.Audio.sfx('levelup'); LL.FX.run('hearts', { small: true }); },
    crown(ev) { UI.crown(ev); LL.Audio.sfx('crown'); LL.FX.run('fireworks', { tier: 4 }); LL.FX.run('confetti', {}); LL.FX.run('gold', { mult: 0.6 }); },
    festival(ev) {
      UI.festival(ev); LL.Audio.sfx('festival'); LL.FX.run('fireworks', { tier: 4 });
      (ev.names.length ? ev.names : ['✨']).slice(-18).forEach((n, i) => setTimeout(() => LL.FX.run('lanterns', { text: n, x: 90 + ((i * 197) % 900) }), 400 + i * 380));
      LL.FX.run('lanterns', { tier: 4 });
    },
    fx(ev) {
      if (!FXMAP[ev.effect]) return;
      if (ev.effect === 'lanterns' && ev.text) LL.FX.run('lanterns', { text: ev.text, x: 250 + Math.random() * 580 });
      else LL.FX.run(ev.effect, { text: ev.text, small: ev.small, tier: 2, user: ev.user });
      if (ev.effect === 'stars') LL.Audio.sfx('chime');
    },
  };
  function applyScene(s) { LL.Scene.setState(s); LL.Audio.setState(s); }
  function applySnap(s) {
    if (!s) return;
    applyScene(s.scene); UI.setGoal(s.goal); UI.setTop(s.top); UI.setViewers(s.viewers); UI.setLive(s.live);
    (s.chat || []).slice(-6).forEach(UI.addChat);
    if (s.quiz) UI.showQuiz(s.quiz);
    if (s.cta) UI.showCTA(s.cta);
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
  // chien de garde : plus aucun signe de vie (même pas les "ping") pendant 45 s -> on se reconnecte
  setInterval(() => { if (!DEMO && Date.now() - lastMsg > 45000) { lastMsg = Date.now(); connect(); } }, 5000);
  // rechargement préventif toutes les 6 h (libère toute fuite mémoire du navigateur ; l'état vit côté serveur)
  if (!DEMO) setTimeout(() => location.reload(), 6 * 3600 * 1000 + Math.random() * 600000);

  // ---------------------------------------------------------------- source 2 : démo (le moteur tourne dans le navigateur)
  async function startDemo() {
    const j = (f) => fetch(f).then((r) => r.json());
    const [config, gifts, content] = await Promise.all([j('config/engine.json'), j('config/gifts.json'), j('config/content.json')]);
    config.autopilot = Object.assign(config.autopilot, { ctaEverySec: [22, 34], quizEverySec: [70, 100], idleTalkEverySec: [30, 50], sceneEverySec: [110, 170], viewerSceneHoldSec: 60 });
    config.ai.enabled = false;
    const eng = window.LiveEngine.createEngine({ config, gifts, content, emit: dispatch });
    const sim = window.LiveEngine.createSim(eng, content);
    UI.setShow({ show: config.show, tts: config.tts }); applySnap(eng.snapshot());
    setInterval(() => { eng.tick(); sim.step(LL.demoIntensity || 0.7); }, 1000);
    for (let i = 0; i < 10; i++) sim.step(1.5);
    setTimeout(() => eng.startQuiz(), 20000);
    $('demobar').hidden = OBS;
    $('demobar').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; LL.Audio.resume();
      const [k, a, d] = b.dataset.d.split(':'), u = sim.users[Math.floor(Math.random() * sim.users.length)];
      if (k === 'gift') eng.handle({ type: 'gift', user: u, gift: { id: a, name: a, diamonds: +d }, count: 1 });
      else if (k === 'crown') eng.emit('crown', { kind: 'hour', user: eng.pub(eng.getUser(u)), pts: 480 + Math.floor(Math.random() * 400), runnersUp: [] });
      else if (k === 'festival') eng.emit('festival', { round: 7, title: 'Fête des lanternes', names: sim.users.slice(0, 14).map((x) => x.name) });
      else if (k === 'quiz') { eng.startQuiz(); }
      else if (k === 'rain') eng.applyScene({ weather: 'rain' }, 'viewers');
      else if (k === 'fire') eng.applyScene({ fire: 'toggle' }, 'viewers');
      else if (k === 'aurora') eng.applyScene({ aurora: true }, 'viewers');
      else if (k === 'sound') { const m = LL.Audio.toggleMute(); b.textContent = m ? '🔇' : '🔊'; }
    });
    window.LL.demoEngine = eng;
  }

  // ---------------------------------------------------------------- audio : démarrage dès qu'on peut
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
  if (DEMO) startDemo().catch((e) => console.error('démo', e)); else connect();
  window.LL.dispatch = dispatch;
})();
