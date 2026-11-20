// Dessin des unités et des joueurs : modèles 3D animés (squelettes cuits) si disponibles, sinon modèles procéduraux de repli.
import * as THREE from 'three';

const T = window.TD;
const MELEE = '1H_Melee_Attack_Slice_Diagonal', CHOP = '1H_Melee_Attack_Chop', BIG = '2H_Melee_Attack_Chop', SLICE2 = '2H_Melee_Attack_Slice', SHOOT = '1H_Ranged_Shoot';

// type d'unité -> modèle
const UMAP = {
  gob:    { char: 'sk_minion', scale: 0.95, walk: 'Walking_D_Skeletons', run: 'Running_B', atk: [MELEE, CHOP], death: 'Death_C_Skeletons', wStride: 2.0, rStride: 3.6 },
  orc:    { char: 'sk_warrior', scale: 1.12, walk: 'Walking_D_Skeletons', run: 'Running_B', atk: [CHOP, MELEE], death: 'Death_C_Skeletons', wStride: 2.0, rStride: 3.6 },
  oarch:  { char: 'sk_rogue', scale: 1.0, walk: 'Walking_D_Skeletons', run: 'Running_B', atk: [SHOOT], death: 'Death_C_Skeletons', wStride: 2.0, rStride: 3.6 },
  cav:    { char: 'sk_warrior', scale: 1.08, ride: true, horse: { s: 1.12, tint: [0.62, 0.66, 0.78] }, atk: [CHOP], death: 'Death_C_Skeletons', rStride: 4.4 },
  chief:  { char: 'sk_mage', scale: 1.9, walk: 'Walking_D_Skeletons', run: 'Running_B', atk: [BIG, SLICE2], death: 'Death_C_Skeletons', tint: [1.0, 0.8, 1.15], wStride: 2.0, rStride: 3.6 },
  giant:  { char: 'sk_warrior_big', scale: 4.4, walk: 'Walking_D_Skeletons', run: 'Running_B', atk: [BIG], death: 'Death_C_Skeletons', tint: [0.85, 0.62, 0.6], wStride: 2.0, rStride: 3.6 },
  sold:   { char: 'knight_sword', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: [MELEE, CHOP], death: 'Death_A', wStride: 1.7, rStride: 3.0 },
  sarch:  { char: 'rogue_xbow', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: [SHOOT], death: 'Death_A', wStride: 1.7, rStride: 3.0 },
  knight: { char: 'knight_2h', scale: 1.08, ride: true, horse: { s: 1.15, tint: [1.15, 1.12, 1.05] }, atk: [SLICE2], death: 'Death_A', rStride: 4.4 },
};
const PMAP = [
  { char: 'rogue_xbow', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: [SHOOT], death: 'Death_A', wStride: 1.7, rStride: 3.0 },
  { char: 'knight_sword', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: [MELEE, CHOP], spin: '2H_Melee_Attack_Spin', death: 'Death_A', wStride: 1.7, rStride: 3.0 },
  { char: 'knight_2h', scale: 1.05, ride: true, horse: { s: 1.18, tint: [0.75, 0.5, 0.35] }, atk: [SLICE2], death: 'Death_A', rStride: 4.4 },
  { char: 'barb_axe', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: ['Use_Item'], death: 'Death_A', wStride: 1.7, rStride: 3.0, machine: 'cata_m' },
  { char: 'rogue_xbow', scale: 1.0, walk: 'Walking_A', run: 'Running_A', atk: ['Throw'], death: 'Death_A', wStride: 1.7, rStride: 3.0, machine: 'bal_m' },
];

export function newState() {
  return { lx: NaN, lz: NaN, dist: 0, spd: 0, idleT: Math.random() * 3, spawnT: 0, atkClip: null, atkClipT: 9, prevAtk: false, deadT: -1, air: false, airT: 0, par: 0, spinT: 9, atkN: 0 };
}

export class Crowd {
  constructor(unitsR, lib, scene) {
    this.u = unitsR; this.lib = lib; this.scene = scene;
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.85, 1.05, 40).rotateX(-Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.renderOrder = 3; scene.add(m); this.rings.push(m);
    }
    this.nRing = 0;
  }
  get ok() { return !!(this.lib && this.lib.ok); }
  begin() { if (this.ok) this.lib.begin(); this.nRing = 0; }
  end() { if (this.ok) this.lib.end(); for (let i = this.nRing; i < this.rings.length; i++) this.rings[i].visible = false; }
  marker(x, y, z, color, r = 1.3) { const m = this.rings[this.nRing++]; if (!m) return; m.position.set(x, y + 0.12, z); m.scale.setScalar(r); m.material.color.set(color); m.visible = true; }

  track(st, x, z, dt) {
    if (Number.isNaN(st.lx)) { st.lx = x; st.lz = z; }
    const mv = Math.hypot(x - st.lx, z - st.lz); st.lx = x; st.lz = z;
    st.dist += mv; st.spd += (mv / Math.max(dt, 0.001) - st.spd) * Math.min(1, dt * 8);
  }

  // choisit l'animation et dessine. cfg : entrée de UMAP / PMAP. attacking : booléen (front montant = nouveau coup)
  drawChar(cfg, st, x, y, z, rot, sc, tint, flash, dt, attacking) {
    const rig = this.lib.chars[cfg.char]; if (!rig) return false;
    st.idleT += dt; st.spawnT += dt; st.atkClipT += dt; st.spinT += dt;
    if (attacking && !st.prevAtk) { st.atkN++; st.atkClip = cfg.atk[st.atkN % cfg.atk.length]; st.atkClipT = 0; }
    st.prevAtk = attacking;
    const k = sc * cfg.scale;
    let clip, t;
    const atkDur = st.atkClip ? Math.min(0.75, rig.duration(st.atkClip) * 0.7) : 0;
    if (st.deadT >= 0) { clip = cfg.death; t = st.deadT; }
    else if (cfg.spin && st.spinT < 0.9) { clip = cfg.spin; t = st.spinT * (rig.duration(cfg.spin) / 0.9); }
    else if (st.atkClip && st.atkClipT < atkDur) { clip = st.atkClip; t = st.atkClipT * (rig.duration(st.atkClip) / atkDur); }
    else if (cfg.ride) { clip = 'Sit_Chair_Idle'; t = st.idleT; }
    else if (st.air || st.fly) { clip = (st.airT < 0.25 && !st.fly) ? 'Jump_Start' : 'Jump_Idle'; t = (st.airT < 0.25 && !st.fly) ? st.airT : st.idleT; }
    else if (st.spd > 3.4) { clip = cfg.run; t = st.dist / (cfg.rStride * k) * rig.duration(clip); }
    else if (st.spd > 0.6) { clip = cfg.walk; t = st.dist / (cfg.wStride * k) * rig.duration(clip); }
    else { clip = 'Idle'; t = st.idleT; }
    const tn = cfg.tint ? this._tint.set(cfg.tint[0], cfg.tint[1], cfg.tint[2]) : tint;
    rig.add(x, y, z, rot, k, clip, t, tn, flash);
    return true;
  }
  drawHorse(cfg, st, x, y, z, rot, sc, flash) {
    const h = this.lib.horse; if (!h) return false;
    const ph = st.spd > 0.8 ? st.dist / (4.6 * cfg.horse.s * sc) : (st.spd > 0.15 ? st.dist / 3 : 0);
    h.add(x, y, z, rot, cfg.horse.s * sc, ph, this._htint.set(cfg.horse.tint[0], cfg.horse.tint[1], cfg.horse.tint[2]), flash);
    return true;
  }
  get _tint() { return this.__t || (this.__t = new THREE.Color()); }
  get _htint() { return this.__h || (this.__h = new THREE.Color()); }

  // unité PNJ ; retourne false si le modèle n'est pas disponible (repli procédural)
  unit(type, st, x, y, z, rot, sc, flash, dt, attacking) {
    if (!this.ok) return false;
    const cfg = UMAP[type]; if (!cfg) return false;
    this.track(st, x, z, dt);
    if (cfg.ride) {
      if (!this.lib.horse) return false;
      this.drawHorse(cfg, st, x, y, z, rot, sc, flash);
      this.drawChar(cfg, st, x - Math.sin(rot) * 0.12 * sc, y + 0.62 * cfg.horse.s * sc, z - Math.cos(rot) * 0.12 * sc, rot, sc, null, flash, dt, attacking);
      return true;
    }
    return this.drawChar(cfg, st, x, y, z, rot, sc, null, flash, dt, attacking);
  }
  corpse(type, st, x, y, z, rot, age, dt) {
    if (!this.ok) return false;
    const cfg = UMAP[type]; if (!cfg) return false;
    st.deadT = age; st.idleT += 0;
    const sink = Math.max(0, age - 4.8) * 0.9;
    if (cfg.ride) { this.drawHorse(cfg, { spd: 0, dist: 0 }, x, y - sink, z, rot, 1, 0); }
    return this.drawChar(cfg, st, x, y - sink - (cfg.ride ? 0.35 : 0), z, rot, 1, null, 0, dt, false);
  }
  // héros du mode triche : chevalier sans casque, cheveux blonds hérissés (Super Saiyan) et pose de lancement
  hero(st, x, y, z, rot, alive, dt, attacking, cf) {
    const rig = this.lib.chars.hero_ssj; if (!rig) return false;
    this.track(st, x, z, dt);
    st.idleT += dt; st.atkClipT += dt;
    if (attacking && !st.prevAtk) { st.atkN++; st.atkClip = ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Chop'][st.atkN % 2]; st.atkClipT = 0; }
    st.prevAtk = attacking;
    st.deadT = alive ? -1 : (st.deadT < 0 ? 0 : st.deadT + dt);
    let clip, t;
    if (st.deadT >= 0) { clip = 'Death_A'; t = st.deadT; }
    else if (cf.charging) { clip = 'Spellcast_Raise'; t = Math.min(rig.duration(clip) * 0.8, st.kT || 0); }
    else if (cf.beaming) { clip = 'Spellcast_Shoot'; t = 0.35; }
    else if (st.atkClip && st.atkClipT < 0.7) { clip = st.atkClip; t = st.atkClipT * 1.4; }
    else if (cf.fly) { clip = 'Jump_Idle'; t = st.idleT; }
    else if (st.air) { clip = 'Jump_Idle'; t = st.idleT; }
    else if (st.spd > 3.4) { clip = 'Running_A'; t = st.dist / 3.0 * rig.duration(clip); }
    else if (st.spd > 0.6) { clip = 'Walking_A'; t = st.dist / 1.7 * rig.duration(clip); }
    else { clip = 'Idle'; t = st.idleT; }
    rig.add(x, y, z, rot, 1.05, clip, t, this._gold.set(1.25, 1.1, 0.8), 0);
    if (alive) this.marker(x, y, z, '#ffd23a', 2.2);
    return true;
  }
  get _gold() { return this.__g || (this.__g = new THREE.Color()); }
  player(role, st, x, y, z, rot, alive, tint, dt, attacking, ringColor, isMe, cf) {
    if (!this.ok) return false;
    if (cf && cf.charging) st.kT = (st.kT || 0) + dt; else st.kT = 0;
    st.fly = !!(cf && cf.fly);
    if (cf && cf.ssj && this.hero(st, x, y, z, rot, alive, dt, attacking, cf)) return true;
    const cfg = PMAP[role]; if (!cfg) return false;
    this.track(st, x, z, dt);
    st.deadT = alive ? -1 : (st.deadT < 0 ? 0 : st.deadT + dt);
    if (alive) { this.marker(x, y, z, ringColor, cfg.ride ? 1.9 : 1.2); }
    if (cfg.machine) {
      // machine (catapulte / baliste) + servant à côté
      const S0 = { w: st.dist * 0.5, sp: Math.min(1, st.spd / 3), a: st.mAtk === undefined ? -1 : st.mAtk, t: 0, id: 0, d: 0, armAng: st.armAng === undefined ? 0.9 : st.armAng, ready: !!st.ready };
      if (alive) this.u.add(cfg.machine, x, y, z, rot, S0, 1, null, 0);
      const ox = 1.7, oz = -0.3, cs = Math.cos(rot), sn = Math.sin(rot);
      return this.drawChar(cfg, st, x + ox * cs + oz * sn, y, z - ox * sn + oz * cs, rot, 1, tint, 0, dt, attacking);
    }
    if (cfg.ride) {
      if (!this.lib.horse) return false;
      if (alive) this.drawHorse(cfg, st, x, y, z, rot, 1, 0); else this.drawHorse(cfg, { spd: 0, dist: 0 }, x, y - 0.2, z, rot, 1, 0);
      return this.drawChar(cfg, st, x - Math.sin(rot) * 0.12, y + 0.62 * cfg.horse.s, z - Math.cos(rot) * 0.12, rot, 1, tint, 0, dt, attacking);
    }
    return this.drawChar(cfg, st, x, y, z, rot, 1, tint, 0, dt, attacking);
  }
}
