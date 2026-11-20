'use strict';
// Source TikTok LIVE (bibliothèque non officielle "tiktok-live-connector", dépendance optionnelle).
// Se reconnecte tout seul (backoff), gère "pas encore en live", normalise les événements pour le moteur.
function createTikTokSource(cfg, push, log) {
  const tk = cfg.tiktok || {};
  const st = { state: 'idle', username: tk.username || '', roomId: null, lastError: '', since: 0, events: 0 };
  let conn = null;
  let stopped = false;
  let delay = tk.reconnectMinSec || 5;
  let timer = null;
  const streaks = new Map();

  const firstUrl = (img) => {
    if (!img) return '';
    if (typeof img === 'string') return img;
    const l = img.urls || img.urlList || img.url_list || img.url || [];
    return Array.isArray(l) ? (l[0] || '') : String(l || '');
  };
  const who = (d) => {
    const u = d.user || d;
    return { id: u.uniqueId || u.userId || u.nickname || 'anonyme', name: u.nickname || u.uniqueId || 'anonyme', avatar: firstUrl(u.profilePicture || u.profilePictureUrl || u.avatarThumb) };
  };

  async function start() {
    if (!tk.username) { st.state = 'disabled'; log('[tiktok] aucun pseudo configuré (TIKTOK_USERNAME) : mode autonome sans chat réel'); return; }
    let lib;
    try { lib = await import('tiktok-live-connector'); }
    catch (e) { st.state = 'error'; st.lastError = 'bibliothèque absente : npm install'; log('[tiktok] ' + st.lastError); return; }
    const Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
    const WE = lib.WebcastEvent || {};
    const CE = lib.ControlEvent || {};
    if (!Conn) { st.state = 'error'; st.lastError = 'API de la lib inconnue'; return; }
    connect(Conn, WE, CE);
  }

  function schedule(Conn, WE, CE, sec, why) {
    if (stopped) return;
    st.state = 'waiting'; st.lastError = why || st.lastError;
    log('[tiktok] nouvelle tentative dans ' + sec + 's (' + (why || '') + ')');
    clearTimeout(timer);
    timer = setTimeout(() => connect(Conn, WE, CE), sec * 1000);
  }

  function connect(Conn, WE, CE) {
    if (stopped) return;
    st.state = 'connecting';
    const opts = { processInitialData: false, enableExtendedGiftInfo: true };
    if (tk.signApiKey) opts.signApiKey = tk.signApiKey;
    try { if (conn) conn.disconnect().catch(() => {}); } catch (e) { /* ignore */ }
    conn = new Conn(tk.username, opts);
    streaks.clear();
    const on = (ev, fn) => conn.on(ev, (d) => { try { st.events++; fn(d); } catch (e) { log('[tiktok] erreur handler ' + ev + ' : ' + e.message); } });

    on(WE.CHAT || 'chat', (d) => push({ type: 'chat', user: who(d), text: d.comment || '' }));
    on(WE.MEMBER || 'member', (d) => push({ type: 'join', user: who(d) }));
    on(WE.LIKE || 'like', (d) => push({ type: 'like', user: who(d), count: d.likeCount || 1, total: d.totalLikeCount }));
    on(WE.FOLLOW || 'follow', (d) => push({ type: 'follow', user: who(d) }));
    on(WE.SHARE || 'share', (d) => push({ type: 'share', user: who(d) }));
    on(WE.SOCIAL || 'social', (d) => {
      const a = String(d.displayType || d.action || '').toLowerCase();
      if (/follow/.test(a)) push({ type: 'follow', user: who(d) }); else if (/share/.test(a)) push({ type: 'share', user: who(d) });
    });
    on(WE.ROOM_USER || 'roomUser', (d) => { if (d.viewerCount != null) push({ type: 'viewers', n: d.viewerCount }); });
    on(WE.GIFT || 'gift', (d) => {
      const det = d.giftDetails || d.extendedGiftInfo || {};
      const u = who(d);
      const id = d.giftId != null ? d.giftId : det.id;
      const name = det.giftName || det.name || d.giftName || ('Cadeau #' + id);
      const diamonds = det.diamondCount != null ? det.diamondCount : (det.diamond_count != null ? det.diamond_count : (d.diamondCount || 0));
      const streakable = (det.giftType === 1) || d.giftType === 1;
      const rep = d.repeatCount || 1;
      const key = u.id + '|' + id;
      let count = rep;
      if (streakable) {
        const last = streaks.get(key) || 0;
        count = rep - last;
        if (d.repeatEnd) streaks.delete(key); else streaks.set(key, rep);
      }
      if (count > 0) push({ type: 'gift', user: u, gift: { id, name, diamonds, image: firstUrl(det.giftImage || det.image || d.giftPictureUrl) }, count });
    });
    on(WE.STREAM_END || 'streamEnd', () => { push({ type: 'live', on: false }); st.state = 'ended'; });
    conn.on(CE.CONNECTED || 'connected', (s) => { st.state = 'connected'; st.roomId = s && s.roomId; st.since = Date.now(); st.lastError = ''; delay = tk.reconnectMinSec || 5; push({ type: 'live', on: true }); log('[tiktok] connecté au live de @' + tk.username + ' (room ' + st.roomId + ')'); });
    conn.on(CE.DISCONNECTED || 'disconnected', () => { push({ type: 'live', on: false }); delay = Math.min((tk.reconnectMaxSec || 300), delay * 2); schedule(Conn, WE, CE, delay, 'déconnecté'); });
    conn.on(CE.ERROR || 'error', (e) => { st.lastError = String((e && (e.info || e.message)) || e).slice(0, 160); });

    conn.connect().catch((e) => {
      const msg = String((e && e.message) || e);
      const offline = /offline|not live|UserOffline/i.test(msg + ' ' + (e && e.name));
      if (offline) { st.state = 'offline'; schedule(Conn, WE, CE, tk.retryOfflineSec || 45, 'pas en live pour l\'instant'); }
      else { delay = Math.min((tk.reconnectMaxSec || 300), delay * 2); schedule(Conn, WE, CE, delay, msg.slice(0, 120)); }
    });
  }
  function stop() { stopped = true; clearTimeout(timer); try { if (conn) conn.disconnect().catch(() => {}); } catch (e) { /* ignore */ } }
  return { start, stop, status: () => Object.assign({}, st) };
}
module.exports = { createTikTokSource };
