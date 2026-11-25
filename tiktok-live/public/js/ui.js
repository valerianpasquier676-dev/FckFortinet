/* Interface : podium, jauge, chat, hôte IA (bulle + voix), quiz, alertes cadeaux, couronnes, fête des lanternes. */
(function () {
  const LL = window.LL;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
  let cfg = { show: { title: 'Lac de Lumière', tagline: '', host: 'Luna' }, tts: { enabled: true, rate: 0.95, pitch: 1.05 } };

  const GIFT_ICON = { rose: '🌹', tiktok: '🎵', gg: '🎉', 'heart me': '💗', 'finger heart': '🫰', doughnut: '🍩', perfume: '🧴', 'hand hearts': '🫶', corgi: '🐶', swan: '🦢', galaxy: '🌌', lion: '🦁', universe: '🪐' };
  const giftIcon = (n) => GIFT_ICON[String(n || '').toLowerCase()] || '🎁';

  // ------------------------------------------------------------ avatars
  function avatarHTML(u, cls) {
    const hue = LL.hue(u.id || u.name), init = esc((u.name || '?').trim().charAt(0).toUpperCase());
    const bg = 'background:hsl(' + hue + ',55%,42%)';
    if (u.avatar && /^https?:/.test(u.avatar)) return '<div class="' + cls + '" style="' + bg + '">' + init + '<img src="' + esc(u.avatar) + '" referrerpolicy="no-referrer" onerror="this.remove()" alt=""></div>';
    return '<div class="' + cls + '" style="' + bg + '">' + init + '</div>';
  }
  const nameColor = (u) => 'hsl(' + LL.hue(u.id || u.name) + ',85%,74%)';

  // ------------------------------------------------------------ haut de page
  function setLive(on) { $('live').classList.toggle('off', !on); $('live').querySelector('span').textContent = on ? 'LIVE' : 'ZEN'; }
  function setViewers(n) { $('viewers-n').textContent = fmt(n); }
  function setShow(c) { cfg = Object.assign(cfg, c || {}); $('show-title').textContent = cfg.show.title; $('show-tag').textContent = cfg.show.tagline || ''; $('host-name').textContent = cfg.show.host; }
  let lastPct = 0;
  function setGoal(g) {
    const pct = Math.max(0, Math.min(100, Math.round((g.energy / g.target) * 100)));
    $('goal-fill').style.width = pct + '%'; $('goal-pct').textContent = pct + '%';
    $('goal-title').textContent = '🏮 ' + (g.title || 'Fête des lanternes') + ' #' + g.round;
    if (pct > lastPct) { const el = $('goal'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    lastPct = pct;
  }

  // ------------------------------------------------------------ podium (cycle heure / jour / légendes)
  const BOARDS = [['hour', "🏆 TOP DE L'HEURE"], ['day', '☀️ TOP DU JOUR'], ['all', '👑 LÉGENDES DU LAC']];
  let top = { hour: [], day: [], all: [] }, boardIdx = 0, lastRendered = '';
  function renderPodium(force) {
    const [key, label] = BOARDS[boardIdx], list = top[key] || [];
    const sig = key + JSON.stringify(list.slice(0, 3).map((u) => [u.id, u.pts]));
    if (!force && sig === lastRendered) return;
    const changed = lastRendered.split('[')[0] !== key;
    lastRendered = sig;
    $('podium-label').textContent = label;
    const order = [1, 0, 2], medals = ['🥇', '🥈', '🥉'];
    $('podium-cards').innerHTML = order.map((i) => {
      const u = list[i];
      if (!u) return '<div class="pcard glass empty p' + (i + 1) + '"><span class="medal">' + medals[i] + '</span><div class="avatar" style="background:#334">?</div><div class="pname">Ta place</div><div class="ppts">t\'attend</div></div>';
      return '<div class="pcard glass p' + (i + 1) + (changed ? '' : ' flash') + '"><span class="medal">' + (i === 0 ? '👑' : medals[i]) + '</span>' + avatarHTML(u, 'avatar') + '<div class="pname" style="color:' + nameColor(u) + '">' + esc(u.name) + '</div><div class="ppts">' + fmt(u.pts) + ' pts</div><div class="plvl">' + esc(u.icon) + ' ' + esc(u.lvlName) + '</div></div>';
    }).join('');
  }
  function setTop(t) { top = t; renderPodium(false); }
  setInterval(() => { const next = (boardIdx + 1) % BOARDS.length; if ((top[BOARDS[next][0]] || []).length) { boardIdx = next; $('podium-label').style.opacity = 0; setTimeout(() => { renderPodium(true); $('podium-label').style.opacity = 1; }, 350); } else if (boardIdx !== 0) { boardIdx = 0; renderPodium(true); } }, 13000);

  // ------------------------------------------------------------ chat
  const chatEl = $('chat');
  function addChat(ev) {
    const u = ev.user, d = document.createElement('div');
    d.className = 'msg' + (ev.firstTime ? ' first' : '') + (u.rank ? ' top' : '');
    const badge = u.king ? '👑 ' : u.rank === 2 ? '🥈 ' : u.rank === 3 ? '🥉 ' : '';
    d.innerHTML = avatarHTML(u, 'av') + '<span class="nm" style="color:' + nameColor(u) + '">' + badge + esc(u.icon || '') + ' ' + esc(u.name) + '</span><span class="tx">' + esc(ev.text) + '</span>' + (ev.gained ? '<span class="pts">+' + ev.gained + '</span>' : '');
    chatEl.appendChild(d);
    while (chatEl.children.length > 6) chatEl.firstChild.remove();
    setTimeout(() => { d.classList.add('gone'); setTimeout(() => d.remove(), 500); }, 38000);
    LL.Audio.sfx('chat');
  }

  // ------------------------------------------------------------ hôte IA : bulle + voix
  let typeTimer = null, speakEnd = 0, voice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return null;
    const vs = speechSynthesis.getVoices(); if (!vs.length) return null;
    return vs.find((v) => /^fr/i.test(v.lang) && /(female|amelie|amélie|audrey|marie|denise|julie|hortense|google)/i.test(v.name)) || vs.find((v) => /^fr/i.test(v.lang)) || null;
  }
  if (window.speechSynthesis) { speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); }; voice = pickVoice(); }
  const ttsOn = () => cfg.tts && cfg.tts.enabled && LL.q('tts', '1') !== '0' && window.speechSynthesis && voice;
  function say(ev) {
    const bub = $('bubble'), orb = $('orb');
    $('bubble-name').innerHTML = '<b>' + esc(ev.host || cfg.show.host) + '</b> <em>· hôte IA</em>';
    const qEl = $('bubble-quote');
    if (ev.quote && ev.user) { qEl.innerHTML = '<b>' + esc(ev.user.name) + '</b> : « ' + esc(ev.quote) + ' »'; qEl.classList.add('on'); } else qEl.classList.remove('on');
    bub.classList.remove('pop'); void bub.offsetWidth; bub.classList.add('pop');
    bub.classList.toggle('hype', !!ev.excited); orb.classList.toggle('excited', !!ev.excited);
    clearInterval(typeTimer);
    const el = $('bubble-text'), text = ev.text; let i = 0;
    el.textContent = '';
    const step = Math.max(16, Math.min(60, (ev.dur * 0.8) / Math.max(1, text.length)));
    typeTimer = setInterval(() => { i += 1; el.textContent = text.slice(0, i); if (i >= text.length) clearInterval(typeTimer); }, step);
    orb.classList.add('talking');
    const stop = () => { if (Date.now() >= speakEnd - 50) orb.classList.remove('talking'); };
    speakEnd = Date.now() + ev.dur;
    setTimeout(stop, ev.dur + 100);
    if (ev.tts && ttsOn()) {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ''));
        u.voice = voice; u.lang = voice.lang; u.volume = 1;
        u.rate = ev.excited ? Math.min(1.3, (cfg.tts.rate || 0.95) + 0.25) : (cfg.tts.rate || 0.95); u.pitch = ev.excited ? Math.min(2, (cfg.tts.pitch || 1.05) + 0.35) : (cfg.tts.pitch || 1.05);
        u.onend = () => { speakEnd = 0; orb.classList.remove('talking'); if (!ev.excited) orb.classList.remove('excited'); };
        speechSynthesis.speak(u);
      } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------ CTA + bandeau
  let ctaTimer = null;
  function showCTA(ev) {
    if (quizOpen) return;
    const el = $('cta'); el.classList.remove('on');
    setTimeout(() => { el.textContent = ev.text; el.classList.add('on'); }, 250);
    clearTimeout(ctaTimer); ctaTimer = setTimeout(() => el.classList.remove('on'), 14000);
  }
  let stripTimer = null;
  function toast(text, long) {
    const s = $('strip'), t = $('strip-text'); s.classList.add('toast'); t.textContent = text;
    clearTimeout(stripTimer); stripTimer = setTimeout(() => { s.classList.remove('toast'); t.textContent = '!pluie · !neige · !feu · !aurore · !etoile · !lanterne · !voeu'; }, long ? 7000 : 2600);
  }

  // ------------------------------------------------------------ quiz / sondage
  let quizOpen = false, quizData = null, quizTick = null;
  function showQuiz(ev) {
    quizOpen = true; quizData = ev; $('cta').classList.remove('on');
    const el = $('quiz');
    el.innerHTML = '<div class="q-head"><span>' + (ev.type === 'quiz' ? '❓ QUESTION DU MOMENT' : '🗳️ SONDAGE') + '</span><span id="q-sec"></span></div><div class="q-time"><i id="q-bar"></i></div><div class="q-q">' + esc(ev.q) + '</div>' +
      ev.options.map((o, i) => '<div class="q-opt" data-i="' + i + '"><div class="fill"></div><span class="n">' + (i + 1) + '</span><span class="t">' + esc(o) + '</span><span class="pc"></span></div>').join('') + '<div id="q-win" class="q-win"></div>';
    el.classList.add('on');
    clearInterval(quizTick);
    quizTick = setInterval(() => { const left = Math.max(0, ev.endsAt - Date.now()); const b = $('q-bar'), s = $('q-sec'); if (b) b.style.width = (left / ev.dur * 100) + '%'; if (s) s.textContent = Math.ceil(left / 1000) + ' s'; if (left <= 0) clearInterval(quizTick); }, 200);
    if (ev.counts) quizVotes(ev);
    LL.Audio.sfx('ping');
  }
  function quizVotes(ev) {
    const tot = ev.counts.reduce((a, b) => a + b, 0) || 1;
    document.querySelectorAll('#quiz .q-opt').forEach((row, i) => { row.querySelector('.fill').style.width = (ev.counts[i] / tot * 100) + '%'; row.querySelector('.pc').textContent = ev.counts[i] ? Math.round(ev.counts[i] / tot * 100) + '%' : ''; });
  }
  function quizResult(ev) {
    clearInterval(quizTick); quizVotes(ev);
    const rows = document.querySelectorAll('#quiz .q-opt');
    if (ev.type === 'quiz' && rows[ev.answer]) rows[ev.answer].classList.add('good');
    if (ev.type === 'poll' && ev.winner >= 0 && rows[ev.winner]) rows[ev.winner].classList.add('win');
    const w = $('q-win'); if (w) w.textContent = ev.type === 'quiz' ? (ev.winners && ev.winners.length ? '🏅 ' + ev.winners.map((x) => x.name).join(' · ') : 'Personne cette fois !') : ev.total + ' votes';
    LL.Audio.sfx(ev.winners && ev.winners.length ? 'levelup' : 'pop');
    setTimeout(() => { $('quiz').classList.remove('on'); quizOpen = false; }, 9000);
  }

  // ------------------------------------------------------------ alertes
  const alertsEl = $('alerts'), combos = new Map();
  function pushAlert(html, cls, ms) {
    const d = document.createElement('div'); d.className = 'alert ' + (cls || ''); d.innerHTML = html; alertsEl.appendChild(d);
    while (alertsEl.children.length > 2) alertsEl.firstChild.remove();
    $('hud').classList.add('has-alert');
    const kill = () => { d.classList.add('out'); setTimeout(() => { d.remove(); if (!alertsEl.children.length) $('hud').classList.remove('has-alert'); }, 520); };
    setTimeout(kill, ms || 4500);
    return { el: d, kill };
  }
  function giftAlert(ev) {
    const u = ev.user, g = ev.gift, prev = combos.get(ev.key);
    if (prev && Date.now() - prev.at < 7000 && document.body.contains(prev.el)) {
      prev.n += ev.count; prev.at = Date.now();
      const c = prev.el.querySelector('.combo'); c.textContent = '×' + prev.n; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump');
      clearTimeout(prev.timer); prev.timer = setTimeout(prev.kill, 4200);
    } else {
      const img = g.image && /^https?:/.test(g.image) ? '<img src="' + esc(g.image) + '" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode(\'' + giftIcon(g.name) + '\'))" alt="">' : giftIcon(g.name);
      const a = pushAlert('<div class="ico">' + img + '</div><div class="tx"><b style="color:' + nameColor(u) + '">' + esc(u.icon) + ' ' + esc(u.name) + '</b>a envoyé <em>' + esc(g.name) + '</em></div><div class="combo">×' + ev.count + '</div>', 't' + ev.tier, 4800);
      const rec = { el: a.el, n: ev.count, at: Date.now(), kill: a.kill, timer: null }; combos.set(ev.key, rec);
    }
    LL.Audio.sfx(ev.sound);
  }
  function simpleAlert(kind, u, text, icon) {
    pushAlert('<div class="ico">' + icon + '</div><div class="tx"><b style="color:' + nameColor(u) + '">' + esc(u.name) + '</b>' + text + '</div>', 'kind-' + kind, 3800);
  }

  // ------------------------------------------------------------ méga cadeaux / couronne / fête
  let megaTimer = null;
  function mega(html, ms) {
    const m = $('mega'); m.className = ''; m.innerHTML = html; void m.offsetWidth; m.classList.add('on');
    clearTimeout(megaTimer); megaTimer = setTimeout(() => { m.classList.remove('on'); m.classList.add('off'); }, ms || 6000);
  }
  const bigGift = (ev) => mega('<div class="m-kicker">MERCI</div><div class="m-name">' + esc(ev.user.name) + '</div><div class="m-gift">' + giftIcon(ev.gift.name) + ' ' + esc(ev.gift.name) + (ev.count > 1 ? ' ×' + ev.count : '') + '</div>', ev.tier >= 5 ? 7500 : 5500);
  const crown = (ev) => mega('<div class="m-crown">👑</div><div class="m-kicker">' + (ev.kind === 'day' ? 'STAR DU JOUR' : 'ROI·REINE DU LAC') + '</div>' + avatarHTML(ev.user, 'm-av').replace('class="m-av"', 'class="m-av"') + '<div class="m-name">' + esc(ev.user.name) + '</div><div class="m-gift">' + fmt(ev.pts) + ' points</div>', 9000);
  const festival = (ev) => mega('<div class="m-kicker">🏮 ' + esc(ev.title || 'FÊTE DES LANTERNES') + '</div><div class="m-name">#' + ev.round + '</div><div class="m-gift">Merci à tous !</div>', 7000);

  window.LL.UI = { setShow, setLive, setViewers, setGoal, setTop, addChat, say, showCTA, toast, showQuiz, quizVotes, quizResult, giftAlert, simpleAlert, bigGift, crown, festival, renderPodium, esc, nameColor, giftIcon };
})();
