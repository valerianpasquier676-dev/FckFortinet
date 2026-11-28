'use strict';
// Serveur du live : moteur + overlay (SSE) + admin + sources (TikTok / simulateur) + hôte IA + hooks.
// Aucune dépendance obligatoire. (optionnel : tiktok-live-connector pour le vrai chat, @anthropic-ai/sdk pour l'IA)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createEngine, createSim } = require('./core/engine.js');
const { createLLM } = require('./lib/llm.js');
const { createGrok } = require('./lib/grok.js');
const { createTikTokSource } = require('./lib/tiktok.js');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });
const BOOT = crypto.randomBytes(4).toString('hex');
const STARTED = Date.now();

// ---------------------------------------------------------------- config (fichier < config/local.json < variables d'environnement)
function readJSON(f, fallback) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; } }
function merge(a, b) { for (const k of Object.keys(b || {})) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } return a; }
const config = merge(readJSON(path.join(ROOT, 'config', 'config.json')), readJSON(path.join(ROOT, 'config', 'local.json'), {}));
if (process.env.PORT) config.server.port = +process.env.PORT;
if (process.env.ADMIN_TOKEN) config.server.adminToken = process.env.ADMIN_TOKEN;
if (process.env.TIKTOK_USERNAME) config.tiktok.username = process.env.TIKTOK_USERNAME.replace(/^@/, '');
if (process.env.SIGN_API_KEY) config.tiktok.signApiKey = process.env.SIGN_API_KEY;
if (process.env.AI_MODEL) config.ai.model = process.env.AI_MODEL;
const gifts = readJSON(path.join(ROOT, 'config', 'gifts.json'));
const content = readJSON(path.join(ROOT, 'config', 'content.json'));
const girls = readJSON(path.join(ROOT, 'config', 'girls.json'));
const dances = readJSON(path.join(ROOT, 'config', 'dances.json'));

const logFile = (m) => console.log(new Date().toISOString().slice(11, 19) + ' ' + m);
const log = logFile;

// config publique envoyée à l'overlay (jamais de secrets)
const publicConfig = () => ({ show: config.show, levels: config.levels, tts: config.tts, goal: { title: config.goal.title }, ai: { enabled: !!config.ai.enabled } });

// ---------------------------------------------------------------- diffusion SSE + sorties
const clients = new Set();
let hooks = [];
function broadcast(ev) {
  const line = 'data: ' + JSON.stringify(ev) + '\n\n';
  for (const res of clients) {
    if (res.writableLength > 2e6) { res.destroy(); clients.delete(res); continue; }
    res.write(line);
  }
  for (const h of hooks) if (h.onEvent) { try { const r = h.onEvent(ev, hookApi); if (r && r.catch) r.catch((e) => log('[hook ' + h.name + '] ' + e.message)); } catch (e) { log('[hook ' + h.name + '] ' + e.message); } }
}

async function post(url, body) {
  if (!url) return;
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 4000);
    await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    clearTimeout(to);
  } catch (e) { log('[webhook] ' + url + ' : ' + e.message); }
}

function onAction(a) {
  // 1) hooks (code JS dans hooks/)
  for (const h of hooks) if (h.onAction) { try { const r = h.onAction(a, hookApi); if (r && r.catch) r.catch((e) => log('[hook ' + h.name + '] ' + e.message)); } catch (e) { log('[hook ' + h.name + '] ' + e.message); } }
  // 2) webhooks globaux (config.outputs.webhooks) + webhook propre au cadeau (gifts.json -> "webhook")
  for (const w of (config.outputs && config.outputs.webhooks) || []) if (w.url && (!w.types || w.types.includes(a.kind))) post(w.url, a);
  if (a.action && a.action.webhook) post(a.action.webhook, a);
}

// ---------------------------------------------------------------- moteur
// Fournisseur d'IA : "auto" = Grok si XAI_API_KEY, sinon Claude si ANTHROPIC_API_KEY, sinon 100 % local (cerveau intégré, gratuit)
function chooseProvider() {
  const want = (process.env.AI_PROVIDER || config.ai.provider || 'auto').toLowerCase();
  if (!config.ai.enabled || want === 'local') return 'local';
  if (want === 'grok' || want === 'claude') return want;
  if (process.env.XAI_API_KEY) return 'grok';
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return 'claude';
  return 'local';
}
const providerName = chooseProvider();
const llm = providerName === 'grok' ? createGrok(config, log, DATA)
  : providerName === 'claude' ? createLLM(config, log)
  : { init: async () => log('[ia] mode 100 % local (cerveau intégré, gratuit). XAI_API_KEY ou ANTHROPIC_API_KEY pour activer un vrai LLM sur les questions difficiles'), generate: async () => null, status: () => ({ provider: 'local', mode: 'local (cerveau intégré)', model: '-' }) };
const engine = createEngine({ config, gifts, content, girls, dances, emit: broadcast, onAction, onError: (e) => log('[moteur] ' + (e && e.stack || e)) });
engine.setLLM(providerName === 'local' ? null : (ctx) => llm.generate(ctx));

const hookApi = {
  say: (t) => engine.say(t, { prio: 2, kind: 'hook' }),
  fx: (effect, p) => engine.fx(effect, p),
  scene: (patch) => engine.applyScene(patch, 'hook'),
  addPoints: (id, n) => engine.addPoints(engine.getUser({ id }), n, 'hook'),
  post, log: (...a) => log('[hook] ' + a.join(' ')), config: publicConfig(), status: () => engine.stats(),
};
function loadHooks() {
  const dir = path.join(ROOT, 'hooks');
  hooks = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith('.js') || f.startsWith('_')) continue;
    try { const h = require(path.join(dir, f)); h.name = h.name || f; hooks.push(h); log('[hook] chargé : ' + h.name); } catch (e) { log('[hook] ' + f + ' invalide : ' + e.message); }
  }
}

// ---------------------------------------------------------------- persistance (écriture atomique)
const STATE_FILE = path.join(DATA, 'state.json');
function save() {
  try { const tmp = STATE_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(engine.exportState())); fs.renameSync(tmp, STATE_FILE); }
  catch (e) { log('[save] ' + e.message); }
}
try { engine.importState(readJSON(STATE_FILE)); log('[etat] sauvegarde restaurée'); } catch (e) { /* première fois */ }

// ---------------------------------------------------------------- sources
const feed = (e) => engine.handle(e);
const tiktok = createTikTokSource(config, feed, log);
const sim = createSim(engine, content);
let simOn = process.argv.includes('--sim') || process.env.SIM === '1';
let simIntensity = 0.35;

function normalizeInbound(b) {
  // accepte un format simple : {type:'gift', user:'Alice', gift:'Rose', diamonds:1, count:3} ou le format complet du moteur
  const user = typeof b.user === 'string' ? { id: b.user, name: b.user } : (b.user || { id: 'api', name: 'API' });
  const e = Object.assign({}, b, { user });
  if (b.type === 'gift') e.gift = typeof b.gift === 'string' ? { id: b.gift, name: b.gift, diamonds: +b.diamonds || 0 } : (b.gift || { name: 'Cadeau', diamonds: +b.diamonds || 0 });
  return e;
}

// ---------------------------------------------------------------- HTTP
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const isLoopback = (req) => { const a = req.socket.remoteAddress || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
function authorized(req, url) {
  if (isLoopback(req) && !req.headers['x-forwarded-for']) return true;
  const tok = config.server.adminToken;
  if (!tok) return false;
  const given = req.headers['x-admin-token'] || url.searchParams.get('token') || '';
  const a = Buffer.from(String(given)), b = Buffer.from(tok);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function send(res, code, body, type) {
  res.writeHead(code, { 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { resolve({}); } });
  });
}
function serveStatic(res, file, base) {
  const full = path.normalize(file);
  if (!full.startsWith((base || PUBLIC) + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, 'introuvable', 'text/plain');
  send(res, 200, fs.readFileSync(full), MIME[path.extname(full)] || 'application/octet-stream');
}
function status() {
  return { boot: BOOT, uptimeSec: Math.round((Date.now() - STARTED) / 1000), clients: clients.size, tiktok: tiktok.status(), ai: llm.status(), sim: { on: simOn, intensity: simIntensity }, engine: engine.stats(), hooks: hooks.map((h) => h.name), stage: engine.director ? engine.director.state() : null, memMB: Math.round(process.memoryUsage().rss / 1048576) };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST' }); return res.end(); }
    if (p === '/healthz') return send(res, 200, { ok: true, boot: BOOT, up: Math.round((Date.now() - STARTED) / 1000) });
    if (p === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', 'access-control-allow-origin': '*' });
      res.write('retry: 2000\n\n');
      res.write('data: ' + JSON.stringify({ t: 'init', boot: BOOT, config: publicConfig(), snap: engine.snapshot() }) + '\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/' || p === '/overlay') { res.writeHead(302, { location: '/overlay.html' + (url.search || '') }); return res.end(); }
    if (p === '/admin') return serveStatic(res, path.join(PUBLIC, 'admin.html'));
    if (p === '/config/public.json') return send(res, 200, publicConfig());
    if (p === '/config/engine.json') { const c = JSON.parse(JSON.stringify(config)); delete c.tiktok; delete c.server; delete c.outputs; return send(res, 200, c); }
    if (['/config/gifts.json', '/config/content.json', '/config/girls.json', '/config/dances.json'].includes(p)) return serveStatic(res, path.join(ROOT, p), path.join(ROOT, 'config'));
    if (p.startsWith('/core/')) return serveStatic(res, path.join(ROOT, p), path.join(ROOT, 'core'));

    if (p.startsWith('/api/')) {
      if (!authorized(req, url)) return send(res, 403, { error: 'accès refusé : depuis un autre appareil, définis ADMIN_TOKEN et passe-le (?token=...)' });
      if (p === '/api/status') return send(res, 200, status());
      if (req.method !== 'POST') return send(res, 405, { error: 'POST attendu' });
      const b = await readBody(req);
      switch (p) {
        case '/api/event': feed(normalizeInbound(b)); return send(res, 200, { ok: true });
        case '/api/gift': feed(normalizeInbound(Object.assign({ type: 'gift' }, b))); return send(res, 200, { ok: true });
        case '/api/fx': engine.fx(String(b.effect || 'hearts'), { text: b.text, user: b.user ? engine.pub(engine.getUser(typeof b.user === 'string' ? { id: b.user, name: b.user } : b.user)) : null }); return send(res, 200, { ok: true });
        case '/api/say': engine.say(String(b.text || ''), { prio: 3, kind: 'admin' }); return send(res, 200, { ok: true });
        case '/api/scene': engine.applyScene(b, 'admin'); return send(res, 200, { ok: true });
        case '/api/quiz': engine.startQuiz(); return send(res, 200, { ok: true });
        case '/api/sim': simOn = b.on !== undefined ? !!b.on : !simOn; if (b.intensity) simIntensity = Math.max(0.2, Math.min(8, +b.intensity)); return send(res, 200, { ok: true, on: simOn, intensity: simIntensity });
        case '/api/dance': { const isShow = !!dances.shows[b.id]; if (!isShow && !dances.dances[b.id]) return send(res, 400, { error: 'danse inconnue', dances: Object.keys(dances.dances), shows: Object.keys(dances.shows) }); engine.director.request({ kind: isShow ? 'show' : 'dance', id: b.id, user: { name: b.user || 'Test' }, tier: +b.tier || (isShow ? 4 : 2), total: +b.total || (isShow ? 1000 : 10), count: +b.count || 1 }); return send(res, 200, { ok: true }); }
        case '/api/team': { const r = engine.director.join(String(b.user || 'test'), b.girl); return send(res, r ? 200 : 400, r || { error: 'fille inconnue' }); }
        case '/api/emit': engine.emit(String(b.t), b.data || {}); return send(res, 200, { ok: true });
        case '/api/burst': for (let i = 0; i < Math.min(60, +b.n || 10); i++) sim.step(4); return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'route inconnue' });
    }
    // fichiers statiques de l'overlay
    const rel = p.replace(/^\/+/, '');
    return serveStatic(res, path.join(PUBLIC, rel || 'overlay.html'));
  } catch (e) { log('[http] ' + (e && e.stack || e)); try { send(res, 500, { error: 'erreur serveur' }); } catch (x) { /* ignore */ } }
});

// ---------------------------------------------------------------- boucle principale + robustesse 24/7
setInterval(() => { engine.tick(); if (simOn) sim.step(simIntensity); }, 1000);
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 15000);
setInterval(save, 30000);
let crashes = [];
process.on('uncaughtException', (e) => { log('[FATAL] ' + (e && e.stack || e)); const t = Date.now(); crashes = crashes.filter((x) => t - x < 60000); crashes.push(t); if (crashes.length >= 5) { save(); process.exit(1); } });
process.on('unhandledRejection', (e) => log('[promesse rejetée] ' + (e && e.stack || e)));
function shutdown() { log('arrêt...'); save(); if (llm.flush) llm.flush(); tiktok.stop(); process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);

loadHooks();
llm.init().then(() => tiktok.start());
server.listen(config.server.port, config.server.host, () => {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  console.log('\n  ' + config.show.title + ' — live interactif 24/7');
  console.log('  Overlay (à mettre dans OBS / LIVE Studio, 1080x1920) :  http://localhost:' + config.server.port + '/overlay.html');
  console.log('  Admin (test / contrôle, utilisable depuis le téléphone) : http://localhost:' + config.server.port + '/admin');
  for (const ip of ips) console.log('  Réseau local : http://' + ip + ':' + config.server.port + '/admin' + (config.server.adminToken ? '?token=…' : '   (définis ADMIN_TOKEN pour y accéder depuis un autre appareil)'));
  console.log('  TikTok : ' + (config.tiktok.username ? '@' + config.tiktok.username : 'non configuré (TIKTOK_USERNAME)') + '  |  IA : ' + (providerName === 'grok' ? 'Grok ' + config.ai.grok.model + ' (budget ' + config.ai.grok.budgetEUR + ' €)' : providerName === 'claude' ? 'Claude ' + config.ai.model : 'locale (gratuite)') + '  |  Simulateur : ' + (simOn ? 'ON' : 'off') + '\n');
});
