// Constantes et données de jeu partagées client / serveur (ES module)
export const TICK = 60;
export const DT = 1 / TICK;
export const SNAP_RATE = 20;

export const PLAYER = {
  r: 0.3, h: 1.8, hc: 1.2, eye: 1.62, eyec: 1.1,
  speed: 4.3, crouchSpeed: 2.0, adsSpeed: 0.62, accel: 38, jump: 5.7, g: 15, step: 0.36,
  hp: 100,
};

export const PHASE = { LOBBY: 'lobby', PREP: 'prep', ACTION: 'action', END: 'end', MATCH: 'match' };

export const RULES = {
  prepTime: 40, actionTime: 150, endTime: 6, matchEndTime: 12,
  plantTime: 4, defuseTime: 5, fuseTime: 30,
  winRounds: 3, rounds: 5, swapAfter: 2,
  headMult: 4.5, limbMult: 0.8, legMult: 0.7,
  respawnNever: true,
};

export const WEAPONS = {
  px9: { id: 'px9', name: 'PX-9', cls: 'Pistolet', dmg: 30, rpm: 420, auto: false, mag: 15, reserve: 60, reload: 1.5, spread: 0.010, adsSpread: 0.003, recoil: 1.0, adsFov: 0.88, range: [14, 40], minDmg: 0.55, pellets: 1, wallDmg: 0.5, len: 0.28 },
  ar4: { id: 'ar4', name: 'AR-4 Aigle', cls: "Fusil d'assaut", dmg: 33, rpm: 640, auto: true, mag: 30, reserve: 120, reload: 2.3, spread: 0.016, adsSpread: 0.005, recoil: 0.85, adsFov: 0.72, range: [20, 55], minDmg: 0.6, pellets: 1, wallDmg: 0.6, len: 0.7 },
  sm9: { id: 'sm9', name: 'SM-9 Frelon', cls: 'Pistolet-mitrailleur', dmg: 25, rpm: 900, auto: true, mag: 32, reserve: 128, reload: 1.9, spread: 0.020, adsSpread: 0.006, recoil: 0.6, adsFov: 0.78, range: [10, 30], minDmg: 0.5, pellets: 1, wallDmg: 0.5, len: 0.5 },
  pm12: { id: 'pm12', name: 'PM-12 Marteau', cls: 'Fusil à pompe', dmg: 12, rpm: 75, auto: false, mag: 6, reserve: 24, reload: 0.5, shellReload: true, spread: 0.065, adsSpread: 0.045, recoil: 3.2, adsFov: 0.85, range: [5, 16], minDmg: 0.15, pellets: 9, headMult: 1.8, wallDmg: 0.9, len: 0.75 },
  lx7: { id: 'lx7', name: 'LX-7 Lynx', cls: 'Fusil de précision', dmg: 64, rpm: 160, auto: false, mag: 10, reserve: 30, reload: 2.6, spread: 0.018, adsSpread: 0.0004, recoil: 2.2, adsFov: 0.38, range: [50, 100], minDmg: 0.8, pellets: 1, wallDmg: 0.8, len: 0.85 },
};

export const GADGETS = {
  breach: { name: 'Charge de brèche', n: 2, desc: 'Se fixe sur un mur/trappe, explose après 1,8 s (renforcés compris).', icon: '💥' },
  sonar: { name: 'Impulsion sonar', n: 3, desc: 'Révèle les ennemis proches à travers les murs pendant 4 s.', icon: '📡' },
  shield: { name: 'Bouclier déployable', n: 1, desc: 'Pose un bouclier pare-balles devant toi.', icon: '🛡' },
  reinforce: { name: 'Renfort de mur', n: 3, desc: 'Transforme un mur ordinaire en mur renforcé.', icon: '🧱' },
  mine: { name: 'Mine à clous', n: 3, desc: 'Piège invisible pour les attaquants : dégâts + ralentissement + repérage.', icon: '☢' },
  heal: { name: 'Injecteur de soin', n: 3, desc: '+40 PV à toi ou à un allié visé.', icon: '✚' },
  flash: { name: 'Flash', n: 1, desc: 'Aveugle ceux qui regardent vers elle.', icon: '✦' },
  smoke: { name: 'Fumigène', n: 1, desc: 'Nuage opaque pendant 12 s.', icon: '☁' },
};

export const OPS = {
  marteau: { id: 'marteau', side: 'atk', name: 'Marteau', role: 'Brèche renforcée', gadget: 'breach', primaries: ['ar4', 'pm12'], color: '#e8742c', hp: 100, speed: 0.95, blurb: "Charge de brèche capable de percer les murs renforcés." },
  faucon: { id: 'faucon', side: 'atk', name: 'Faucon', role: 'Renseignement', gadget: 'sonar', primaries: ['sm9', 'lx7'], color: '#3fb4ff', hp: 100, speed: 1.05, blurb: "Impulsions sonar : voit les défenseurs à travers les murs." },
  rempart: { id: 'rempart', side: 'atk', name: 'Rempart', role: 'Soutien', gadget: 'shield', primaries: ['ar4', 'sm9'], color: '#6fd36f', hp: 115, speed: 0.92, blurb: "Déploie un bouclier pour avancer à couvert." },
  bastion: { id: 'bastion', side: 'def', name: 'Bastion', role: 'Fortification', gadget: 'reinforce', primaries: ['ar4', 'pm12'], color: '#c9b037', hp: 115, speed: 0.92, blurb: "Renforce les murs ordinaires." },
  piege: { id: 'piege', side: 'def', name: 'Piège', role: 'Contrôle de zone', gadget: 'mine', primaries: ['sm9', 'pm12'], color: '#ff4d6d', hp: 100, speed: 1.0, blurb: "Mines à clous dissimulées." },
  doc: { id: 'doc', side: 'def', name: 'Doc', role: 'Soigneur', gadget: 'heal', primaries: ['sm9', 'lx7'], color: '#b57bff', hp: 100, speed: 1.05, blurb: "Injecteurs de soin pour toute l'équipe." },
};
export const OP_LIST = Object.keys(OPS);

export const TEAMS = { atk: { name: 'Attaquants', short: 'ATQ', color: '#ff7a3d' }, def: { name: 'Défenseurs', short: 'DÉF', color: '#3db8ff' } };

export const BOT_NAMES = ['Kévin', 'Lola', 'Mehdi', 'Jade', 'Théo', 'Inès', 'Noah', 'Léa', 'Axel', 'Manon'];

export function dmgFalloff(w, dist) {
  const [a, b] = w.range;
  if (dist <= a) return 1;
  if (dist >= b) return w.minDmg;
  return 1 - (1 - w.minDmg) * (dist - a) / (b - a);
}
