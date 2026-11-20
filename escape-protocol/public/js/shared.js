// Définitions partagées entre le serveur (Node) et le client (navigateur).
// Pour renommer un ennemi / changer ses stats : tout se passe ici.

export const TILE = 4;          // taille d'une case en unités monde
export const WALL_H = 4.5;      // hauteur des murs
export const MAX_PLAYERS = 6;

export const PLAYER = {
  walk: 7.2, run: 12.5, crouch: 3.6,
  height: 1.7, crouchH: 0.85,
  radius: 0.45,
  maxHp: 100, maxStamina: 100,
};

// Couleurs des joueurs (assignées dans l'ordre d'arrivée)
export const PLAYER_COLORS = ['#ff5d5d', '#4da3ff', '#5dff8a', '#ffd84d', '#d65dff', '#ff9a4d'];

// ---- ENNEMIS -----------------------------------------------------------
// role : comportement de l'IA (voir server/ai.js)
//  hunter      : chasseur classique, ne lâche pas la piste (cherche intelligemment)
//  interceptor : prédit où tu vas et te coupe la route
//  stalker     : ne bouge QUE quand personne ne le regarde, approche par derrière
//  sprinter    : charge en ligne droite dès qu'il te voit, puis s'épuise
//  guardian    : garde les leviers, très bonne ouïe, alerte les autres par radio
//  tracker     : suit ta piste (tes pas), costaud, ne se fatigue jamais
export const ENEMIES = {
  valer:     { key:'valer',     name:'VALER',     role:'hunter',      img:'valer.png',     color:'#ff3b3b', speed:8.8,  dmg:30, size:1.0,  crop:[0,0,1,1],
               tag:'Le Chasseur — il flaire ta trace et ne lâche rien.' },
  midas:     { key:'midas',     name:'MIDAS',     role:'interceptor', img:'midas.png',     color:'#ffd02b', speed:8.4,  dmg:30, size:1.0,  crop:[0,0,1,1],
               tag:'L\'Intercepteur — il anticipe ta route et te coupe le chemin.' },
  goutier:   { key:'goutier',   name:'GOUTIER',   role:'stalker',     img:'goutier.png',   color:'#4d7bff', speed:13.5, dmg:40, size:1.0,  crop:[0,0,1,1],
               tag:'Le Rôdeur — il ne bouge que quand tu ne le regardes pas.' },
  bouclette: { key:'bouclette', name:'BOUCLETTE', role:'sprinter',    img:'bouclette.png',color:'#ff8a3d', speed:7.6,  dmg:45, size:1.05, crop:[0,0,1,1],
               tag:'Le Sprinteur — il charge en ligne droite puis s\'écroule.' },
  twist:     { key:'twist',     name:'TWIST',     role:'guardian',    img:'twist.png',    color:'#b84dff', speed:8.0,  dmg:35, size:1.05, crop:[0,0,1,1],
               tag:'Le Gardien — il surveille les leviers et prévient les autres.' },
  hoodie:    { key:'hoodie',    name:'HOODIE',    role:'tracker',     img:'hoodie.png',   color:'#3dffb0', speed:7.0,  dmg:50, size:1.2,  crop:[0,0,1,1],
               tag:'Le Pisteur — costaud, suit tes pas à la trace.' },
};
export const ENEMY_ORDER = ['valer', 'midas', 'goutier', 'bouclette', 'twist', 'hoodie'];

// ---- BUTIN (REPO-like) -------------------------------------------------
// shape : box | cyl | sphere | cone  — dims : [x,y,z] ou [r,h]
export const LOOT = [
  { id:'chaussette',  name:'Chaussette en or',        value:150, weight:0.0,  shape:'box',    dims:[0.25,0.5,0.25],  color:'#ffcf3a', rot:[0,0,0.5] },
  { id:'baguette',    name:'Baguette dorée',          value:250, weight:0.05, shape:'cyl',    dims:[0.12,1.1],       color:'#e0a44a', rot:[0,0,1.2] },
  { id:'nutella',     name:'Pot de Nutella géant',    value:300, weight:0.10, shape:'cyl',    dims:[0.38,0.6],       color:'#5a2a12', rot:[0,0,0] , cap:'#ffffff'},
  { id:'peluche',     name:'Peluche de Goutier',      value:350, weight:0.10, shape:'sphere', dims:[0.42],           color:'#6aa0ff', rot:[0,0,0] },
  { id:'manette',     name:'Manette de PS5',          value:400, weight:0.12, shape:'box',    dims:[0.7,0.18,0.4],   color:'#eeeeee', rot:[0,0.5,0] },
  { id:'nokia',       name:'Nokia 3310 indestructible',value:500,weight:0.15, shape:'box',    dims:[0.25,0.5,0.1],   color:'#2a4a8a', rot:[0,0.3,0] },
  { id:'trottinette', name:'Trottinette électrique',  value:800, weight:0.28, shape:'box',    dims:[1.2,0.15,0.2],   color:'#222222', rot:[0,0.4,0], handle:true },
  { id:'statue',      name:'Statue de Midas (massive)',value:1200,weight:0.38, shape:'cone',   dims:[0.45,1.3],       color:'#ffd700', rot:[0,0,0] },
  // butin rare : très lourd, planqué au fond du labyrinthe (apparaît surtout à partir du niveau 2)
  { id:'coffre',      name:'Coffre-fort ambulant',    value:1800, weight:0.46, shape:'box',    dims:[0.8,0.6,0.6],    color:'#8a8f99', rot:[0,0.2,0] },
  { id:'couronne',    name:'Couronne du Boss',        value:2600, weight:0.52, shape:'cyl',    dims:[0.5,0.45],       color:'#ff4fd8', rot:[0,0,0] },
];

// ---- OBJETS UTILES -----------------------------------------------------
export const PICKUPS = {
  battery: { name:'Pile',            color:'#ffee55', msg:'+Batterie lampe' },
  medkit:  { name:'Trousse de soin', color:'#ff4a4a', msg:'+Soin' },
  soda:    { name:'Boisson énergie', color:'#37e6ff', msg:'+Endurance & vitesse (12s)' },
  boombox: { name:'Enceinte leurre', color:'#ff55ff', msg:'Enceinte leurre prête (R pour poser)' },
  flashbang: { name:'Grenade flash', color:'#ffffff', msg:'Grenade flash (R) : étourdit les ennemis en vue' },
  pistol:  { name:'Pistolet',       color:'#ff9a3d', msg:'Pistolet : 6 balles (clic gauche)' },
};

// ---- AMÉLIORATIONS DE LA BOUTIQUE (partagées par l'équipe) ------------------
// Prix du niveau N d'une amélioration : base * (1 + niveau actuel). L'argent vient du butin revendu au camion,
// des contrats, des KO d'ennemis et du bonus d'équipe. Plus on monte, plus on devient une bête.
export const UPGRADES = {
  stamina: { name:'Endurance',          desc:'+25% d\'endurance max',                              base:400, max:4 },
  health:  { name:'Santé',              desc:'+20 PV max',                                         base:500, max:4 },
  battery: { name:'Lampe longue durée', desc:'-25% de conso batterie',                             base:350, max:3 },
  shoes:   { name:'Chaussures feutrées',desc:'-20% de bruit de pas',                               base:450, max:3 },
  speed:   { name:'Jambes de feu',      desc:'+5% de vitesse (marche, course, accroupi)',          base:600, max:4 },
  strength:{ name:'Gants de force',     desc:'-30% de ralentissement quand tu portes du butin',    base:450, max:3 },
  armor:   { name:'Gilet renforcé',     desc:'-10% de dégâts reçus',                               base:650, max:4 },
  regen:   { name:'Régénération',       desc:'Tu regagnes des PV si on ne te frappe pas',          base:550, max:3 },
  medic:   { name:'Secouriste',         desc:'Réanimation 35% plus rapide, revenants à +15% PV',   base:500, max:3 },
  arsenal: { name:'Arsenal',            desc:'Pistolet de départ ; 8 / 10 / 12 balles selon le niveau', base:700, max:3 },
  flashkit:{ name:'Kit anti-monstres',  desc:'Grenade flash de départ ; étourdissements +0,8 s',   base:600, max:3 },
  dealer:  { name:'Négociateur',        desc:'+10% sur la revente du butin',                       base:800, max:4 },
  secondwind:{ name:'Second souffle',   desc:'Une fois par niveau, un coup fatal te laisse à 35% PV', base:1200, max:2 },
};
export const UPGRADE_KEYS = Object.keys(UPGRADES);
export const emptyUpgrades = () => Object.fromEntries(UPGRADE_KEYS.map(k => [k, 0]));

// Économie : le quota (butin à revendre au camion pour ouvrir la sortie) grimpe avec les niveaux et le nombre de joueurs.
export const ECONOMY = {
  quotaShare: (level) => Math.min(0.62, 0.40 + 0.03 * (level - 1)),   // part du butin total du niveau à rapporter
  surplusBonus: 0.25,                                                // le butin vendu AU-DELÀ du quota rapporte +25%
  levelBonus: 150, aliveBonus: 75,
  koBounty: (level) => 120 + 20 * (level - 1),
};

export const DIFFICULTY = {
  facile:    { name:'Facile',    botSpeed:0.88, botCount:-1, dmg:0.7,  alarm:1.0 },
  normal:    { name:'Normal',    botSpeed:1.0,  botCount:0,  dmg:1.0,  alarm:1.0 },
  cauchemar: { name:'Cauchemar', botSpeed:1.12, botCount:+1, dmg:1.3,  alarm:1.4 },
};

// Taille du labyrinthe selon le niveau (toujours impair)
export function mapSizeForLevel(level, nPlayers) {
  const base = 21 + 4 * Math.min(level - 1, 5) + (nPlayers > 3 ? 4 : 0);
  return Math.min(base, 45) | 1;
}
