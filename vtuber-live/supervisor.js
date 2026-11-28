'use strict';
// Superviseur 24/7 : relance le serveur s'il plante, s'il ne répond plus (/healthz), et chaque nuit (hygiène mémoire).
// Journaux : data/logs/AAAA-MM-JJ.log (7 jours conservés).   Lancer :  node supervisor.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = __dirname;
const LOGS = path.join(ROOT, 'data', 'logs');
fs.mkdirSync(LOGS, { recursive: true });
const PORT = process.env.PORT || (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'config.json'), 'utf8')).server.port; } catch (e) { return 4747; } })();
const DAILY_RESTART_HOUR = +(process.env.DAILY_RESTART_HOUR || 4); // 04:xx : redémarrage préventif (mettre -1 pour désactiver)

let child = null, stopping = false, backoff = 2, startedAt = 0, fails = 0, lastRestartDay = '';
const logPath = () => path.join(LOGS, new Date().toISOString().slice(0, 10) + '.log');
function log(m) { const line = new Date().toISOString() + ' [superviseur] ' + m + '\n'; process.stdout.write(line); fs.appendFile(logPath(), line, () => {}); }
function cleanLogs() { const cut = Date.now() - 7 * 86400000; for (const f of fs.readdirSync(LOGS)) { const p = path.join(LOGS, f); try { if (fs.statSync(p).mtimeMs < cut) fs.unlinkSync(p); } catch (e) { /* ignore */ } } }

function start() {
  if (stopping) return;
  startedAt = Date.now(); fails = 0;
  child = spawn(process.execPath, [path.join(ROOT, 'server.js'), ...process.argv.slice(2)], { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  log('serveur démarré (pid ' + child.pid + ')');
  const pipe = (d) => { process.stdout.write(d); fs.appendFile(logPath(), d, () => {}); };
  child.stdout.on('data', pipe); child.stderr.on('data', pipe);
  child.on('exit', (code, sig) => {
    child = null;
    if (stopping) return;
    const up = (Date.now() - startedAt) / 1000;
    backoff = up > 60 ? 2 : Math.min(60, backoff * 2);
    log('serveur arrêté (code ' + code + ', signal ' + sig + ') après ' + Math.round(up) + 's -> relance dans ' + backoff + 's');
    setTimeout(start, backoff * 1000);
  });
}
function restart(why) { log('redémarrage : ' + why); if (child) child.kill('SIGTERM'); setTimeout(() => { if (child) child.kill('SIGKILL'); }, 8000); }

setInterval(() => {
  if (!child || Date.now() - startedAt < 20000) return;
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/healthz', timeout: 4000 }, (res) => { res.resume(); fails = res.statusCode === 200 ? 0 : fails + 1; });
  req.on('timeout', () => req.destroy());
  req.on('error', () => { fails++; if (fails >= 3) { fails = 0; restart('/healthz ne répond plus'); } });
}, 20000);
setInterval(() => {
  const d = new Date();
  const day = d.toISOString().slice(0, 10);
  if (DAILY_RESTART_HOUR >= 0 && d.getHours() === DAILY_RESTART_HOUR && lastRestartDay !== day && Date.now() - startedAt > 3600000) { lastRestartDay = day; restart('redémarrage quotidien préventif'); }
  cleanLogs();
}, 600000);
function stop() { stopping = true; log('arrêt demandé'); if (child) child.kill('SIGTERM'); setTimeout(() => process.exit(0), 1500); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
start();
