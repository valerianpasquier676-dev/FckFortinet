'use strict';
// Mesure du coût de la simulation serveur (sans réseau) : 8 joueurs, grosses vagues, tick à 30 Hz.
process.env.TD_DEBUG = '1'; process.env.TD_SAVE = require('path').join(require('os').tmpdir(), 'td-test-save.json'); process.env.TD_SCORES = require('path').join(require('os').tmpdir(), 'td-test-scores.json');
const sim = require('../sim.js');
const T = sim.T;
const conns = [];
for (let i = 0; i < 8; i++) {
  const c = { addr: 'x', send() {}, socket: {} };
  c.player = sim.join(c, { name: 'P' + i });
  conns.push(c);
}
const host = conns[0].player;
sim.message(host, { t: 'start', diff: process.env.DIFF || 'normal' });
const WAVE = Number(process.env.WAVE) || 25;
sim.message(host, { t: 'dbg', gold: 99999, god: 1, wave: WAVE });
for (const c of conns) { sim.message(c.player, { t: 'buy', k: 'pop' }); for (let k = 0; k < 3; k++) sim.message(c.player, { t: 'summon', k: k % 3 }); sim.message(c.player, { t: 'role', r: 1 }); }
sim.message(host, { t: 'ready' });
for (const c of conns) sim.message(c.player, { t: 'ready' });
let max = 0, sum = 0, n = 0, maxUnits = 0, maxBytes = 0, snapT = 0;
const t0 = Date.now();
for (let i = 0; i < 30 * 90; i++) {
  const a = process.hrtime.bigint();
  for (const c of conns) { const p = c.player; p.inp.mx = Math.sin(i / 40 + p.id); p.inp.mz = Math.cos(i / 55 + p.id); p.inp.f = 1; p.inp.ax = 40 * Math.sin(i / 90); p.inp.az = 40 * Math.cos(i / 90); p.inp.ay = 1; p.inp.sp = Math.floor(i / 200); }
  sim.tick();
  const b = process.hrtime.bigint();
  const s = sim.snapshot();
  const c = process.hrtime.bigint();
  const ms = Number(b - a) / 1e6; max = Math.max(max, ms); sum += ms; n++;
  snapT += Number(c - b) / 1e6;
  maxBytes = Math.max(maxBytes, s.length);
  maxUnits = Math.max(maxUnits, sim.G.units.length);
}
console.log(`vague ${sim.G.wave}, unités max ${maxUnits}, tick moyen ${(sum / n).toFixed(2)} ms, max ${max.toFixed(2)} ms, snapshot moyen ${(snapT / n).toFixed(2)} ms, taille max ${(maxBytes / 1024).toFixed(1)} Ko (=> ${(maxBytes * 30 / 1024).toFixed(0)} Ko/s par client)`);
