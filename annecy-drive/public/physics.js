'use strict';
// Annecy Drive - physique automobile partagée (navigateur + Node pour les tests).
// Modèle "bicyclette" à 3 degrés de liberté (avance, dérive, lacet) avec :
//  - courbe de couple moteur réelle (régime -> N·m), boîte à vrais rapports + pont, embrayage au démarrage,
//  - traînée (Cx·S), résistance au roulement, transfert de charge longitudinal et latéral (simplifié),
//  - adhérence type Pacejka ("formule magique") avec cercle de friction (freinage/accélération vs virage),
//  - ABS, anti-patinage (désactivables), frein à main, grip réduit hors route.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DrivePhysics = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const G = 9.81, RHO = 1.2, DRIVER = 75;           // gravité, densité de l'air, masse du conducteur (kg)
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const sgn = v => (v < 0 ? -1 : 1);

  // ------------------------------------------------------------------ Fiches des voitures
  // torque : [régime tr/min, couple N·m] (courbe pleine charge)  -  gears : rapports de boîte  -  final : pont
  const CARS = {
    polo: {
      id: 'polo', name: 'Volkswagen Polo 6N2', sub: '1.4 16V 100 ch (vieille)', color: 0x1f4fb0, year: '1999-2001',
      engine: '4 cyl. 1,4 L 16V atmosphérique', layout: 'Traction', gearbox: 'Manuelle 5 rapports',
      kw: 74, ps: 100, kwRpm: 6000, nm: 126, nmRpm: 4400, curb: 1030,
      claim: { zeroTo100: 11.0, vmax: 188 },
      torque: [[800, 62], [1200, 80], [1600, 95], [2000, 105], [3000, 118], [3800, 124], [4400, 126], [5000, 125], [5500, 122], [6000, 117.8], [6400, 108], [6800, 92]],
      idle: 850, redline: 6400, limiter: 6700, launchRpm: 3300,
      gears: [3.78, 2.12, 1.36, 1.03, 0.82], reverse: 3.50, final: 4.24, eta: 0.90, shiftTime: 0.38,
      wheelR: 0.292, wheelbase: 2.46, track: 1.43, length: 3.74, width: 1.65, height: 1.40, cgH: 0.50, wFront: 0.60,
      cx: 0.355, area: 1.88, crr: 0.0125, drive: 'FWD', mu: [0.80, 0.85], brakeG: 0.95,
    },
    z370: {
      id: 'z370', name: 'Nissan 370Z Nismo', sub: '3.7 V6 · aileron Nismo', color: 0x111214, year: '2015-2020',
      engine: 'V6 3,7 L VQ37VHR atmosphérique', layout: 'Propulsion', gearbox: 'Manuelle 6 rapports',
      kw: 253, ps: 344, kwRpm: 7400, nm: 371, nmRpm: 5200, curb: 1500,
      claim: { zeroTo100: 5.2, vmax: 250 },
      torque: [[1000, 190], [2000, 250], [3000, 300], [4000, 340], [5200, 371], [6000, 368], [6800, 348], [7400, 326.5], [7700, 300]],
      idle: 800, redline: 7500, limiter: 7700, launchRpm: 4200, speedLimit: 250,
      gears: [3.794, 2.324, 1.624, 1.271, 1.0, 0.794], reverse: 3.446, final: 3.692, eta: 0.90, shiftTime: 0.24,
      wheelR: 0.340, wheelbase: 2.55, track: 1.55, length: 4.25, width: 1.87, height: 1.32, cgH: 0.46, wFront: 0.53,
      cx: 0.32, area: 1.98, crr: 0.012, drive: 'RWD', mu: [0.96, 1.03], brakeG: 1.05,
    },
    mini: {
      id: 'mini', name: 'Mini Cooper (F56)', sub: '1.5 turbo 136 ch', color: 0x0c0c0e, year: '2014-2021',
      engine: '3 cyl. 1,5 L turbo (B38)', layout: 'Traction', gearbox: 'Manuelle 6 rapports',
      kw: 100, ps: 136, kwRpm: 5000, nm: 220, nmRpm: 2500, curb: 1160,
      claim: { zeroTo100: 7.9, vmax: 210 },
      torque: [[1000, 130], [1250, 200], [1500, 220], [4100, 220], [4400, 218], [5000, 200], [5500, 182], [6000, 160], [6500, 128]],
      idle: 750, redline: 6300, limiter: 6500, launchRpm: 2600,
      gears: [3.62, 2.05, 1.34, 0.97, 0.78, 0.64], reverse: 3.50, final: 4.26, eta: 0.90, shiftTime: 0.30,
      wheelR: 0.312, wheelbase: 2.50, track: 1.50, length: 3.85, width: 1.73, height: 1.41, cgH: 0.50, wFront: 0.62,
      cx: 0.36, area: 1.95, crr: 0.0115, drive: 'FWD', mu: [0.93, 0.98], brakeG: 1.0,
    },
    megane: {
      id: 'megane', name: 'Renault Mégane IV', sub: 'TCe 140 · pack Bose', color: 0xf2f3f5, year: '2016-2022',
      engine: '4 cyl. 1,3 L turbo (H5Ht)', layout: 'Traction', gearbox: 'Manuelle 6 rapports',
      kw: 103, ps: 140, kwRpm: 5000, nm: 240, nmRpm: 1600, curb: 1330,
      claim: { zeroTo100: 9.4, vmax: 205 },
      torque: [[1000, 130], [1300, 200], [1600, 240], [3200, 240], [4000, 236], [5000, 196.7], [5500, 172], [6000, 140]],
      idle: 800, redline: 5900, limiter: 6100, launchRpm: 2500,
      gears: [3.73, 2.05, 1.32, 0.98, 0.76, 0.62], reverse: 3.55, final: 3.62, eta: 0.90, shiftTime: 0.34,
      wheelR: 0.316, wheelbase: 2.67, track: 1.58, length: 4.36, width: 1.81, height: 1.44, cgH: 0.53, wFront: 0.61,
      cx: 0.325, area: 2.15, crr: 0.0115, drive: 'FWD', mu: [0.90, 0.95], brakeG: 1.0,
    },
    rs7: {
      id: 'rs7', name: 'Audi RS7 Sportback (C7)', sub: '4.0 TFSI biturbo 560 ch', color: 0x7b7e82, year: '2013-2018',
      engine: 'V8 4,0 L biturbo TFSI', layout: 'Quattro (4 roues motrices)', gearbox: 'Tiptronic 8 rapports',
      kw: 412, ps: 560, kwRpm: 6000, nm: 700, nmRpm: 3500, curb: 1995,
      claim: { zeroTo100: 3.9, vmax: 250 },
      torque: [[1000, 330], [1500, 600], [1750, 700], [5500, 700], [6000, 656], [6600, 596], [6800, 565], [7000, 520]],
      idle: 700, redline: 6800, limiter: 7000, launchRpm: 2200, speedLimit: 250,
      gears: [4.714, 3.143, 2.106, 1.667, 1.285, 1.0, 0.839, 0.667], reverse: 3.317, final: 3.204, eta: 0.91, shiftTime: 0.22,
      wheelR: 0.335, wheelbase: 2.92, track: 1.64, length: 5.01, width: 1.91, height: 1.42, cgH: 0.53, wFront: 0.55,
      cx: 0.33, area: 2.30, crr: 0.012, drive: 'AWD', mu: [0.90, 0.95], brakeG: 1.05,
    },
  };
  const ORDER = ['polo', 'z370', 'mini', 'megane', 'rs7'];
  for (const c of Object.values(CARS)) {
    c.mass = c.curb + DRIVER;
    c.a = c.wheelbase * (1 - c.wFront);            // CG -> essieu avant
    c.b = c.wheelbase * c.wFront;                  // CG -> essieu arrière
    c.iz = c.mass * Math.pow(0.45 * c.wheelbase, 2);
    c.cdA = c.cx * c.area;
    c.torquePeak = Math.max(...c.torque.map(p => p[1]));
  }

  // ------------------------------------------------------------------ Moteur
  function torqueAt(c, rpm) {
    const t = c.torque;
    if (rpm <= t[0][0]) return t[0][1] * Math.max(0.25, rpm / t[0][0]);
    for (let i = 1; i < t.length; i++) {
      if (rpm <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (rpm - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
    }
    return t[t.length - 1][1];
  }
  const frictionTorque = (c, rpm) => c.torquePeak * 0.10 * (0.35 + 0.65 * rpm / c.redline);   // frein moteur

  function gearRatio(c, g) { return g > 0 ? c.gears[g - 1] * c.final : g < 0 ? c.reverse * c.final : 0; }
  const rpmFromSpeed = (c, v, g) => Math.abs(v) / c.wheelR * Math.abs(gearRatio(c, g)) * 60 / (2 * Math.PI);

  // ------------------------------------------------------------------ État
  function createState(spec, x, z, psi) {
    return {
      x: x || 0, z: z || 0, psi: psi || 0,       // position (m), cap (rad, + = tourne à gauche)
      vx: 0, vy: 0, r: 0,                        // vitesse avant / latérale (repère voiture), vitesse de lacet
      steer: 0, rpm: spec.idle, gear: 1, shiftT: 0, lastShift: 0, manualGear: 1,
      ax: 0, ay: 0, pitch: 0, roll: 0, pitchV: 0, rollV: 0,
      wheelSpin: 0, slipF: 0, slipR: 0, locked: 0, braking: 0, throttle: 0, odo: 0, wheelRot: 0,
      limiterOn: false,
    };
  }

  // Formule magique de Pacejka (simplifiée) : renvoie une valeur normalisée (-1..1) pour un angle de dérive
  function pac(alpha, B, C, E) {
    const x = B * alpha;
    return Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
  }
  const PAC_C = 1.45, PAC_E = -0.6;

  // ------------------------------------------------------------------ Boîte automatique / manuelle
  function updateGearbox(s, c, inp, dt) {
    const n = c.gears.length;
    s.lastShift += dt;
    if (s.shiftT > 0) s.shiftT = Math.max(0, s.shiftT - dt);
    const wantRev = inp.reverse;
    // marche arrière / avant à l'arrêt
    if (Math.abs(s.vx) < 1.2) {
      if (wantRev && s.gear !== -1) { s.gear = -1; s.shiftT = 0.15; }
      else if (!wantRev && s.gear === -1) { s.gear = 1; s.shiftT = 0.15; s.manualGear = 1; }
    }
    if (s.gear === -1) return;
    const th = inp.th;
    if (inp.manual) {
      if (inp.shiftUp && s.gear < n && s.lastShift > 0.1) { s.gear++; s.shiftT = c.shiftTime; s.lastShift = 0; }
      if (inp.shiftDown && s.gear > 1 && s.lastShift > 0.1) {
        if (rpmFromSpeed(c, s.vx, s.gear - 1) < c.redline + 300) { s.gear--; s.shiftT = c.shiftTime * 0.7; s.lastShift = 0; }
      }
      return;
    }
    if (s.shiftT > 0 || s.lastShift < 0.45) return;
    const v = Math.max(0, s.vx);
    const rpmNow = rpmFromSpeed(c, v, s.gear);
    // montée : à pleine charge, quand le couple à la roue du rapport suivant dépasse celui du rapport actuel
    if (s.gear < n) {
      const rpmNext = rpmFromSpeed(c, v, s.gear + 1);
      let up = false;
      if (th > 0.85) {
        const wNow = torqueAt(c, rpmNow) * gearRatio(c, s.gear), wNext = torqueAt(c, rpmNext) * gearRatio(c, s.gear + 1);
        up = (wNext >= wNow * 0.995 && rpmNow > c.nmRpm) || rpmNow >= c.redline - 60 || (s.ax < 0.25 && rpmNext > c.nmRpm * 0.9 && v > 15);
      } else {
        const upRpm = lerp(c.idle + 1500, c.redline * 0.88, th);
        up = rpmNow > upRpm && rpmNext > c.idle + 900;
      }
      if (up && rpmNext > c.idle + 500) { s.gear++; s.shiftT = c.shiftTime; s.lastShift = 0; return; }
    }
    // rétrogradage
    if (s.gear > 1) {
      const rpmPrev = rpmFromSpeed(c, v, s.gear - 1);
      const downRpm = lerp(c.idle + 450, c.nmRpm * 0.9, th);
      const kick = th > 0.9 && rpmNow < c.nmRpm * 0.82;
      if ((rpmNow < downRpm || kick) && rpmPrev < c.redline - 200) { s.gear--; s.shiftT = c.shiftTime * 0.6; s.lastShift = 0; }
    }
  }

  // ------------------------------------------------------------------ Pas de simulation
  // inp : { th 0..1, br 0..1, steer -1..1 (+ = gauche), hb 0..1, reverse bool, manual, shiftUp, shiftDown, tc, abs }
  // env : { grip (1 = route), rr (surcoût de roulement hors route, 0 = route) }
  function step(s, c, inp, dt, env) {
    env = env || { grip: 1, rr: 0 };
    const m = c.mass, L = c.wheelbase;
    const grip = env.grip;
    const absOn = inp.abs !== false, tcOn = inp.tc !== false;

    // --- pédales : S sert aussi de marche arrière à l'arrêt
    let th = clamp(inp.th, 0, 1), br = clamp(inp.br, 0, 1);
    const hb = clamp(inp.hb || 0, 0, 1);
    s.throttle = th; s.braking = br;
    // rapport engagé
    updateGearbox(s, c, { ...inp, th }, dt);
    const dirDrive = s.gear === -1 ? -1 : 1;

    // --- angle de braquage : limité par l'adhérence (aide au pilotage au clavier) et par la vitesse
    const v = Math.hypot(s.vx, s.vy);
    const lock = 0.62, muAvg = 0.5 * (c.mu[0] + c.mu[1]) * grip;
    let maxSteer = Math.min(lock, 1.15 * (0.95 * muAvg * G * c.wheelbase / Math.max(v * v, 1) + 0.075));
    const fwdMove = s.vx > 2.5;
    let target = clamp(inp.steer, -1, 1) * maxSteer;
    if (fwdMove) {      // le volant ne peut pas dépasser l'angle qui amène l'essieu avant à sa dérive de grip maximal
      const dn = Math.atan2(s.vy + c.a * s.r, s.vx), lim = 0.145 + 0.02 * grip;
      if (target >= 0) target = clamp(target, 0, Math.max(0, dn + lim));
      else target = clamp(target, Math.min(0, dn - lim), 0);
    }
    const rate = (Math.abs(target) > Math.abs(s.steer) ? 2.7 / (1 + v / 12) + 0.4 : 4.0 / (1 + v / 40));
    s.steer += clamp(target - s.steer, -rate * dt, rate * dt);
    const d = s.steer, cd = Math.cos(d), sd = Math.sin(d);

    // --- charges verticales (transfert longitudinal, perte d'adhérence latérale due au transfert transversal)
    const downF = 0.5 * RHO * c.cdA * 0.0 * v * v;
    let FzF = m * G * c.b / L - m * s.ax * c.cgH / L + downF;
    let FzR = m * G * c.a / L + m * s.ax * c.cgH / L;
    const lo = 0.12 * m * G;
    FzF = clamp(FzF, lo, m * G - lo); FzR = m * G - FzF;
    const fz0 = m * G * 0.5;
    const latT = m * Math.abs(s.ay) * c.cgH / c.track;          // transfert de charge latéral total (N)
    const lossF = 1 - 0.10 * Math.pow(clamp(latT * 0.55 / (FzF * 0.5), 0, 1.2), 2);
    const lossR = 1 - 0.10 * Math.pow(clamp(latT * 0.45 / (FzR * 0.5), 0, 1.2), 2);
    const muF = c.mu[0] * grip * Math.pow(FzF / fz0, -0.12) * lossF;
    const muR = c.mu[1] * grip * Math.pow(FzR / fz0, -0.12) * lossR;
    const capF = muF * FzF, capR = muR * FzR;
    const KX = 1.22;                                   // adhérence longitudinale (pneus chauds) > adhérence latérale
    const xcapF = capF * KX, xcapR = capR * KX;

    // --- groupe motopropulseur
    const ratio = gearRatio(c, s.gear);
    const wheelRpm = rpmFromSpeed(c, s.vx, s.gear);
    let eng = wheelRpm;
    const slipClutch = (s.gear === 1 || s.gear === -1);
    if (slipClutch) {
      const clutch = c.idle + (c.launchRpm - c.idle) * th;
      if (eng < clutch) eng = clutch;
    } else eng = Math.max(eng, c.idle);
    if (s.shiftT > 0) eng = lerp(eng, Math.max(c.idle, wheelRpm), 0.3);
    eng = Math.max(c.idle, eng);
    // coupure d'allumage au régime max / limiteur de vitesse
    let cut = 1;
    s.limiterOn = false;
    if (eng > c.limiter - 100) { cut = clamp((c.limiter - eng) / 100, 0, 1); s.limiterOn = true; }
    if (s.gear === -1) cut *= clamp((10.5 - Math.abs(s.vx)) / 1.5, 0, 1);   // marche arrière limitée (~38 km/h)
    if (c.speedLimit) {
      const kmh = Math.abs(s.vx) * 3.6;
      if (kmh > c.speedLimit - 2) { cut *= clamp((c.speedLimit + 1 - kmh) / 3, 0, 1); s.limiterOn = true; }
    }
    let Teng = th * torqueAt(c, eng) * cut - (1 - th) * frictionTorque(c, eng) * (eng > c.idle + 60 ? 1 : 0);
    if (s.shiftT > 0) Teng = Math.min(0, Teng) * 0.3;
    let Fdrive = ratio !== 0 ? Teng * Math.abs(ratio) * c.eta / c.wheelR * dirDrive : 0;
    if (s.gear === -1) Fdrive = Teng * Math.abs(ratio) * c.eta / c.wheelR * -1;

    // répartition de la force motrice
    let fdF = 0, fdR = 0;
    if (c.drive === 'FWD') fdF = Fdrive; else if (c.drive === 'RWD') fdR = Fdrive;
    else { fdF = Fdrive * 0.4; fdR = Fdrive * 0.6; }
    let spinRatio = 0;
    const tcCap = tcOn ? 0.92 : 1.0;
    const capDF = xcapF * tcCap, capDR = xcapR * tcCap;
    // limitation par l'adhérence (le surplus de l'essieu qui patine est transmis à l'autre en 4x4)
    const accel = Fdrive > 0 ? 1 : -1;
    if (c.drive === 'AWD') {
      const aF = Math.abs(fdF), aR = Math.abs(fdR);
      let uF = Math.min(aF, capDF), uR = Math.min(aR, capDR);
      uR = Math.min(capDR, uR + (aF - uF) * 0.7); uF = Math.min(capDF, uF + (aR - uR) * 0.7);
      spinRatio = Math.max(0, (aF + aR) / Math.max(1, uF + uR) - 1);
      fdF = Math.sign(fdF) * uF; fdR = Math.sign(fdR) * uR;
    } else if (c.drive === 'FWD') {
      const a = Math.abs(fdF); spinRatio = Math.max(0, a / Math.max(1, capDF) - 1); fdF = Math.sign(fdF) * Math.min(a, tcOn ? capDF : xcapF * 0.96);
    } else {
      const a = Math.abs(fdR); spinRatio = Math.max(0, a / Math.max(1, capDR) - 1); fdR = Math.sign(fdR) * Math.min(a, tcOn ? capDR : xcapR * 0.96);
    }
    s.wheelSpin = tcOn ? 0 : clamp(spinRatio * 1.5, 0, 1);

    // freinage
    const motion = Math.tanh(s.vx / 0.6);             // sens du mouvement lissé (évite les oscillations à l'arrêt)
    let bF = br * m * G * c.brakeG * 0.64, bR = br * m * G * c.brakeG * 0.36;
    let lockedF = false, lockedR = false;
    if (absOn) { bF = Math.min(bF, xcapF * 0.97); bR = Math.min(bR, xcapR * 0.97); }
    else { if (bF > xcapF) lockedF = true; if (bR > xcapR) lockedR = true; }
    let hbForce = hb * 1.6 * xcapR;                      // le frein à main bloque les roues arrière
    let handLocked = hb > 0.5 && Math.abs(s.vx) > 1.5;
    let FxF = fdF - bF * motion;
    let FxR = fdR - bR * motion - hbForce * motion;
    // sur adhérence : plafond + cercle de friction
    const slideK = 0.88;
    let lsF = 1, lsR = 1;
    if (Math.abs(FxF) > xcapF) { FxF = Math.sign(FxF) * xcapF * slideK; lsF = lockedF ? 0.30 : 0.55; }
    if (Math.abs(FxR) > xcapR) { FxR = Math.sign(FxR) * xcapR * slideK; lsR = (lockedR || handLocked) ? 0.28 : 0.55; }
    lsF = Math.min(lsF, Math.sqrt(Math.max(0.0, 1 - Math.pow(FxF / Math.max(1, xcapF), 2))) * 0.97 + 0.03);
    lsR = Math.min(lsR, Math.sqrt(Math.max(0.0, 1 - Math.pow(FxR / Math.max(1, xcapR), 2))) * 0.97 + 0.03);
    if (handLocked) lsR = Math.min(lsR, 0.5);
    s.locked = (lockedF || lockedR || handLocked) ? 1 : 0;

    // --- forces latérales (angles de dérive par essieu)
    const vyF = s.vy + c.a * s.r, vyR = s.vy - c.b * s.r;
    const vlF = s.vx * cd + vyF * sd, vpF = vyF * cd - s.vx * sd;     // vitesse de la roue avant dans son repère
    const eps = 1.6;
    const alphaF = Math.atan2(vpF, Math.max(Math.abs(vlF), eps));
    const alphaR = Math.atan2(vyR, Math.max(Math.abs(s.vx), eps));
    const BF = 11.5, BR = 12.5;
    let FyF = -capF * pac(alphaF, BF, PAC_C, PAC_E) * lsF;
    let FyR = -capR * pac(alphaR, BR, PAC_C, PAC_E) * lsR;
    s.slipF = alphaF; s.slipR = alphaR;

    // --- résistances : traînée aéro (longitudinale + latérale), roulement
    const drag = 0.5 * RHO * c.cdA;
    const vmag = Math.hypot(s.vx, s.vy);
    let Fdx = -drag * s.vx * vmag, Fdy = -drag * 3.0 * s.vy * vmag;
    const crr = c.crr + env.rr;
    const roll = crr * m * G;
    Fdx -= roll * Math.tanh(s.vx / 0.4);
    Fdy -= roll * 2 * Math.tanh(s.vy / 0.4);
    Fdx -= m * G * (env.slope || 0);                           // pente (montée > 0)

    // --- équations du mouvement
    const Fxb = FxF * cd - FyF * sd + FxR + Fdx;
    const Fyb = FxF * sd + FyF * cd + FyR + Fdy;
    const Mz = c.a * (FxF * sd + FyF * cd) - c.b * FyR;
    const axB = Fxb / m, ayB = Fyb / m;
    s.vx += (axB + s.vy * s.r) * dt;
    s.vy += (ayB - s.vx * s.r) * dt;
    s.r += (Mz / c.iz) * dt;

    // stabilisation à très basse vitesse (voiture à l'arrêt, frein/pas d'accélérateur)
    if (v < 1.2) {
      const k = Math.exp(-dt * (6 * (1 - v / 1.2) + 0.5));
      s.vy *= k; s.r *= Math.exp(-dt * 8 * (1 - v / 1.2));
      if (th < 0.02 && Math.abs(s.vx) < 0.12 && (br > 0.05 || hb > 0.05 || env.rr > 0)) s.vx *= 0.8;
    }
    if (v < 0.5 && th < 0.02 && br < 0.02 && Math.abs(env.slope || 0) < 0.1) s.vx *= Math.exp(-dt * 6);    // la voiture reste à l'arrêt sur une pente douce
    // pas de marche arrière en roulant "devant" sans la demander (frein ne doit pas inverser)
    if (br > 0.01 && th < 0.02 && !inp.reverse && s.vx < 0 && s.vx > -0.4) s.vx = 0;

    // --- intégration de la position
    const sp = Math.sin(s.psi), cp = Math.cos(s.psi);
    s.x += (s.vx * sp + s.vy * cp) * dt;
    s.z += (s.vx * cp - s.vy * sp) * dt;
    s.psi += s.r * dt;
    s.odo += Math.abs(s.vx) * dt;
    s.wheelRot += (s.vx / c.wheelR) * dt;

    // accélérations lissées (pour le transfert de charge et la suspension visuelle)
    const kf = 1 - Math.exp(-dt * 9);
    s.ax += (axB - s.ax) * kf;
    s.ay += (ayB - s.ay) * kf;                     // accélération latérale réelle (+ = vers la gauche)

    // --- régime moteur affiché
    let rpmT = eng * (1 + s.wheelSpin * 0.35);
    if (s.limiterOn && eng > c.limiter - 120) rpmT = c.limiter - 60 + (Math.sin(performance_now() * 0.09) * 60);
    s.rpm += (rpmT - s.rpm) * (1 - Math.exp(-dt * (rpmT > s.rpm ? 22 : 12)));

    // --- assiette de la caisse (ressort-amortisseur visuel)
    const pT = clamp(-s.ax * 0.0075, -0.07, 0.07), rT = clamp(-s.ay * 0.006, -0.08, 0.08);
    s.pitchV += ((pT - s.pitch) * 90 - s.pitchV * 11) * dt; s.pitch += s.pitchV * dt;
    s.rollV += ((rT - s.roll) * 90 - s.rollV * 11) * dt; s.roll += s.rollV * dt;
    return s;
  }
  let _t0 = 0;
  function performance_now() { return (_t0 += 0.001) * 1000; }   // horloge déterministe (utilisée seulement pour le "rebond" du limiteur)

  // ------------------------------------------------------------------ Utilitaires d'affichage / tests
  const kmh = s => Math.hypot(s.vx, s.vy) * 3.6;
  const fwdKmh = s => s.vx * 3.6;

  // Pas fixe 1/240 s ; renvoie le nombre de pas effectués.
  function advance(s, c, inp, dt, env) {
    const h = 1 / 240; let n = Math.max(1, Math.round(dt / h));
    const hh = dt / n;
    for (let i = 0; i < n; i++) step(s, c, inp, hh, env);
    return n;
  }

  return { CARS, ORDER, G, DRIVER, createState, step, advance, torqueAt, gearRatio, rpmFromSpeed, kmh, fwdKmh, clamp, lerp };
});
