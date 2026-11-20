'use strict';
// Vérifie la physique contre les fiches techniques : 0-100 km/h, vitesse max, freinage, adhérence latérale.
// Usage : node test/physics-test.js   (code de sortie 1 si un écart dépasse la tolérance)
const P = require('../public/physics.js');
const TOL = 0.10;
const road = { grip: 1, rr: 0 };

function zeroTo100(c) {
  const s = P.createState(c, 0, 0, 0);
  const inp = { th: 1, br: 0, steer: 0, hb: 0, reverse: false, manual: false };
  // 1ère passe : on attend d'être arrêté, puis plein gaz
  let t = 0, t100 = null, d100 = 0;
  while (t < 40) {
    P.advance(s, c, inp, 1 / 120, road); t += 1 / 120;
    if (t100 === null && s.vx * 3.6 >= 100) { t100 = t; d100 = s.odo; break; }
  }
  return { t: t100, d: d100 };
}
function vmax(c) {
  const s = P.createState(c, 0, 0, 0);
  const inp = { th: 1, br: 0, steer: 0, hb: 0, reverse: false, manual: false };
  let t = 0, best = 0, tv = 0;
  while (t < 240) {
    P.advance(s, c, inp, 1 / 60, road); t += 1 / 60;
    if (s.vx * 3.6 > best) { best = s.vx * 3.6; tv = t; }
    if (t - tv > 25) break;
  }
  return { v: best, gear: s.gear, rpm: s.rpm };
}
function braking(c) {
  const s = P.createState(c, 0, 0, 0); s.vx = 100 / 3.6; s.gear = Math.min(5, c.gears.length); s.rpm = 3000;
  const inp = { th: 0, br: 1, steer: 0, hb: 0, reverse: false, manual: false };
  let t = 0; const x0 = s.odo;
  while (s.vx > 0.1 && t < 15) { P.advance(s, c, inp, 1 / 120, road); t += 1 / 120; }
  return { d: s.odo - x0, t };
}
// virage stationnaire : rayon fixe de 50 m puis on augmente la vitesse jusqu'à décrocher -> accélération latérale max
function skidpad(c) {
  let best = 0;
  for (let kmh = 40; kmh <= 140; kmh += 2) {
    const s = P.createState(c, 0, 0, 0); s.vx = kmh / 3.6; s.gear = 3; s.rpm = 3000;
    const v = kmh / 3.6; let ay = 0;
    // pilote simple : régulation du rayon par la vitesse de lacet
    const R = 60; let integ = 0;
    for (let i = 0; i < 12 * 120; i++) {
      const rErr = v / R - s.r; integ = P.clamp(integ + rErr * 0.9 / 120, -1, 1);
      const st = P.clamp(rErr * 1.8 + integ, -1, 1);
      const th = P.clamp((v - s.vx) * 0.5 + 0.12, 0, 1);
      P.advance(s, c, { th, br: 0, steer: st, hb: 0, reverse: false, manual: true, tc: true, abs: true }, 1 / 120, road);
      if (i > 8 * 120) ay = Math.max(ay, Math.abs(s.ay));
    }
    const radius = Math.hypot(s.vx, s.vy) / Math.abs(s.r || 1e-6);
    if (Math.abs(radius - R) < 12 && !isNaN(ay)) best = Math.max(best, ay / 9.81);
    else if (best > 0) break;
  }
  return best;
}

let fail = 0;
const rows = [];
console.log('Voiture                      0-100 (fiche/simulé)   Vmax (fiche/simulé)    Freinage 100-0    Adh. latérale');
for (const id of P.ORDER) {
  const c = P.CARS[id];
  const a = zeroTo100(c), v = vmax(c), b = braking(c), g = skidpad(c);
  const e0 = a.t / c.claim.zeroTo100 - 1, e1 = v.v / c.claim.vmax - 1;
  const ok = Math.abs(e0) <= TOL && Math.abs(e1) <= TOL;
  if (!ok) fail++;
  rows.push({ id, a, v, b, g });
  console.log(`${c.name.padEnd(26)} ${c.claim.zeroTo100.toFixed(1).padStart(5)} s / ${a.t ? a.t.toFixed(2) : '  ---'} s (${(e0 * 100).toFixed(1).padStart(5)}%)   ${String(c.claim.vmax).padStart(3)} / ${v.v.toFixed(0)} km/h (${(e1 * 100).toFixed(1).padStart(5)}%)   ${b.d.toFixed(1)} m   ${g.toFixed(2)} g   ${ok ? 'OK' : 'ECART'}   [rapport ${v.gear}, ${v.rpm.toFixed(0)} tr/min en Vmax]`);
}
if (require.main === module) { console.log(fail ? `\n${fail} voiture(s) hors tolérance (±${TOL * 100}%)` : `\nTout est dans la tolérance de ±${TOL * 100}%`); process.exit(fail ? 1 : 0); }
module.exports = { rows };
