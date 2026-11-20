'use strict';
// Front Arena - module partagé serveur/client : constantes de règles + génération déterministe de la carte.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FA = {};

  FA.TICK_MS = 100;           // 10 ticks par seconde
  FA.TPS = 10;

  // ------------------------------------------------------------------ Cartes
  FA.SIZES = {
    small:  { w: 160, h: 100, name: 'Petite (160×100)' },
    medium: { w: 240, h: 150, name: 'Moyenne (240×150)' },
    large:  { w: 320, h: 200, name: 'Grande (320×200)' },
    huge:   { w: 420, h: 260, name: 'Immense (420×260)' },
    giant:  { w: 640, h: 400, name: 'Géante (640×400) — conseillée' },
    colossal: { w: 900, h: 560, name: 'Colossale (900×560)' },
  };
  FA.STYLES = {
    continents: { land: 0.40, freq: 0.040, name: 'Continents' },
    archipel:   { land: 0.34, freq: 0.070, name: 'Archipel' },
    pangee:     { land: 0.56, freq: 0.030, name: 'Pangée' },
  };

  // Terrain : 0 eau, 1 plaine, 2 colline, 3 montagne
  FA.WATER = 0; FA.PLAIN = 1; FA.HILL = 2; FA.MOUNT = 3;
  FA.TERR_COST = [0, 1, 1.35, 1.9];       // multiplicateur de coût de conquête
  FA.TERR_SLOW = [0, 1, 1.25, 2.0];       // multiplicateur de lenteur de conquête

  function hash2(ix, iy, seed) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed);
    const c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  }
  function fbm(x, y, seed, oct) {
    let amp = 1, sum = 0, norm = 0, f = 1;
    for (let o = 0; o < oct; o++) {
      sum += amp * vnoise(x * f, y * f, seed + o * 101);
      norm += amp; amp *= 0.5; f *= 2;
    }
    return sum / norm;
  }
  FA.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Composantes connexes (4-voisins) d'une carte binaire (predicat sur ter)
  function components(ter, w, h, wantWater) {
    const n = w * h;
    const comp = new Uint16Array(n);
    const sizes = [0];
    const stack = new Int32Array(n);
    let id = 0;
    for (let s = 0; s < n; s++) {
      if (comp[s] || (ter[s] === 0) !== wantWater) continue;
      id++; if (id > 65000) break;
      let sp = 0, size = 0;
      stack[sp++] = s; comp[s] = id;
      while (sp) {
        const i = stack[--sp]; size++;
        const x = i % w, y = (i / w) | 0;
        if (x > 0)     { const j = i - 1; if (!comp[j] && (ter[j] === 0) === wantWater) { comp[j] = id; stack[sp++] = j; } }
        if (x < w - 1) { const j = i + 1; if (!comp[j] && (ter[j] === 0) === wantWater) { comp[j] = id; stack[sp++] = j; } }
        if (y > 0)     { const j = i - w; if (!comp[j] && (ter[j] === 0) === wantWater) { comp[j] = id; stack[sp++] = j; } }
        if (y < h - 1) { const j = i + w; if (!comp[j] && (ter[j] === 0) === wantWater) { comp[j] = id; stack[sp++] = j; } }
      }
      sizes[id] = size;
    }
    return { comp, sizes };
  }

  FA.genMap = function (seed, w, h, style) {
    const st = FA.STYLES[style] || FA.STYLES.continents;
    const n = w * h;
    const hv = new Float32Array(n);
    const sc = st.freq * 160 / Math.min(w, h) * 1.0;      // fréquence relative à la taille
    const edgeW = 0.11 * Math.min(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = fbm(x * sc, y * sc, seed, 5);
        // grande échelle : ajoute des « continents »
        v = v * 0.6 + fbm(x * sc * 0.35 + 50, y * sc * 0.35 + 50, seed ^ 0x55aa, 3) * 0.55;
        let d = Math.min(x, y, w - 1 - x, h - 1 - y) / edgeW;
        d = d < 0 ? 0 : d > 1 ? 1 : d;
        const ef = d * d * (3 - 2 * d);
        v = v * (0.35 + 0.65 * ef) + (1 - ef) * -0.15;
        hv[y * w + x] = v;
      }
    }
    const sorted = Float32Array.from(hv).sort();
    const t = sorted[Math.floor((1 - st.land) * (n - 1))];
    const minH = sorted[0], maxH = sorted[n - 1];
    // quantiles des hauteurs terrestres pour collines / montagnes
    const landStart = Math.floor((1 - st.land) * (n - 1));
    const landN = n - landStart;
    const hillT = sorted[landStart + Math.floor(landN * 0.62)];
    const mountT = sorted[landStart + Math.floor(landN * 0.91)];
    const ter = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const v = hv[i];
      ter[i] = v < t ? 0 : v >= mountT ? 3 : v >= hillT ? 2 : 1;
    }
    // supprime les îlots minuscules
    let lc = components(ter, w, h, false);
    for (let i = 0; i < n; i++) if (ter[i] && lc.sizes[lc.comp[i]] < 14) ter[i] = 0;
    lc = components(ter, w, h, false);
    const wc = components(ter, w, h, true);
    // hauteur pour l'ombrage
    const hgt = new Uint8Array(n);
    const span = maxH - minH || 1;
    const tn = (t - minH) / span;
    for (let i = 0; i < n; i++) {
      const hn = (hv[i] - minH) / span;
      hgt[i] = ter[i] === 0 ? Math.max(0, Math.min(99, Math.floor(hn / tn * 100)))
                            : Math.min(255, 100 + Math.floor((hn - tn) / (1 - tn) * 155));
    }
    // côtes
    const coast = new Uint8Array(n);
    let landCount = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!ter[i]) continue;
      landCount++;
      if ((x > 0 && !ter[i - 1]) || (x < w - 1 && !ter[i + 1]) || (y > 0 && !ter[i - w]) || (y < h - 1 && !ter[i + w])) coast[i] = 1;
    }
    // somme de contrôle
    let ck = 2166136261;
    for (let i = 0; i < n; i += 7) { ck ^= ter[i]; ck = Math.imul(ck, 16777619) >>> 0; }
    return {
      w, h, ter, hgt, coast, landCount,
      landComp: lc.comp, landSizes: lc.sizes, waterComp: wc.comp, waterSizes: wc.sizes,
      checksum: ck >>> 0,
    };
  };

  // ------------------------------------------------------------------ Règles : structures
  FA.MAX_COST_MULT = 8;
  FA.STRUCTS = {
    city:    { name: 'Ville',            base: 1000, growth: 1.30, build: 60,  icon: '🏙️', desc: 'Augmente la population max (+25 000) et rapporte un peu d\'or.' },
    port:    { name: 'Port',             base: 1500, growth: 1.25, build: 70,  icon: '⚓', desc: 'Côte uniquement. Commerce maritime, navires de guerre.' },
    defense: { name: 'Poste de défense', base: 800,  growth: 1.20, build: 40,  icon: '🛡️', desc: 'Ralentit et affaiblit les attaques ennemies à moins de 10 cases.' },
    station: { name: 'Gare',             base: 600,  growth: 1.15, build: 40,  icon: '🚉', desc: 'Relie les gares proches (à vous et vos alliés) par des rails : trains = or + recrues.' },
    silo:    { name: 'Silo à missiles',  base: 3000, growth: 1.30, build: 150, icon: '🚀', desc: 'Nécessaire pour lancer des missiles nucléaires et spéciaux.' },
    sam:     { name: 'Défense anti-missile', base: 2500, growth: 1.25, build: 100, icon: '📡', desc: 'Intercepte les missiles ennemis à moins de 13 cases (rechargement 6 s).' },
    factory: { name: 'Usine d\'armes',   base: 2000, growth: 1.40, build: 80,  icon: '🏭', desc: 'Chaque usine réduit de 8 % le coût des armes (max 4).' },
  };
  FA.STRUCT_ORDER = ['city', 'port', 'defense', 'station', 'silo', 'sam', 'factory'];
  FA.UNITS = {
    warship: { name: 'Navire de guerre', base: 1500, growth: 1.15, icon: '🚢', desc: 'Coule les transports et navires ennemis à portée. Port requis.' },
  };
  FA.MIN_SPACING = 3;            // distance min entre deux structures
  FA.DEF_RANGE = 10;
  FA.SAM_RANGE = 13;
  FA.SAM_RELOAD = 60;            // ticks
  FA.SILO_RELOAD = 150;          // ticks
  FA.RAIL_RANGE = 40;
  FA.CITY_POP = 25000;
  FA.CITY_GOLD = 1.5;

  // ------------------------------------------------------------------ Règles : armes
  // r = rayon (cases) ; speed = cases/tick ; sam = probabilité d'interception d'un SAM
  FA.WEAPONS = {
    atom:      { name: 'Bombe atomique',     base: 5000,  r: 7,  speed: 0.55, silo: true, sam: 0.78, fall: 600,  icon: '☢️', color: '#ffb02e', desc: 'Petit rayon (7). Détruit structures, tue la population, laisse des retombées.' },
    hydrogen:  { name: 'Bombe à hydrogène',  base: 20000, r: 18, speed: 0.50, silo: true, sam: 0.60, fall: 1200, icon: '💥', color: '#ff4d2e', desc: 'Dévastatrice (rayon 18). Très chère, radiations longues.' },
    mirv:      { name: 'MIRV',               base: 40000, r: 5,  speed: 0.60, silo: true, sam: 0.25, fall: 400,  icon: '🎇', color: '#ff7ad9', desc: 'Se sépare en 9 ogives sur une zone de rayon 13. Difficile à intercepter avant la séparation.', warheads: 9, spread: 13, warSam: 0.5 },
    neutron:   { name: 'Bombe à neutrons',   base: 7000,  r: 12, speed: 0.55, silo: true, sam: 0.70, fall: 0,    icon: '☣️', color: '#7dffb2', desc:'Tue 85 % des habitants dans la zone mais épargne bâtiments et terres.' },
    napalm:    { name: 'Napalm',             base: 3500,  r: 10, speed: 0.55, silo: true, sam: 0.70, fall: 700,  icon: '🔥', color: '#ff9a3c', desc: 'Détruit villes, ports, usines et économie dans la zone ; incendie durable.' },
    emp:       { name: 'Bombe EMP',          base: 4000,  r: 16, speed: 0.65, silo: true, sam: 0.70, fall: 0,    icon: '⚡', color: '#6fd6ff', desc: 'Désactive structures, silos et SAM pendant 45 s (aucun mort).' },
    artillery: { name: 'Barrage d\'artillerie', base: 1500, r: 5, speed: 1.1, silo: false, sam: 0, range: 45, fall: 0, icon: '🎯', color: '#ffd34d', desc: 'Pas de silo : 10 obus conventionnels à moins de 45 cases d\'une de vos structures. Non interceptable.', shells: 10 },
    dome:      { name: 'Dôme d\'énergie',    base: 4000,  r: 16, speed: 0, silo: false, sam: 0, fall: 0, icon: '🔰', color: '#62f0ff', desc: 'Bouclier de rayon 16 pendant 40 s : annule tout missile qui y tombe. À poser sur votre territoire.', dur: 400, instant: true, own: true },
    blitz:     { name: 'Offensive éclair',   base: 1200,  r: 0,  speed: 0, silo: false, sam: 0, fall: 0, icon: '⚔️', color: '#ff5c5c', desc: 'Pendant 20 s vos attaques avancent 2,2× plus vite et coûtent 25 % de moins.', dur: 200, instant: true, noTarget: true },
  };
  FA.WEAPON_ORDER = ['atom', 'hydrogen', 'mirv', 'neutron', 'napalm', 'emp', 'artillery', 'dome', 'blitz'];

  FA.structCost = function (type, owned) {
    const s = FA.STRUCTS[type] || FA.UNITS[type];
    return Math.round(s.base * Math.min(FA.MAX_COST_MULT, Math.pow(s.growth, owned)) / 10) * 10;
  };
  FA.weaponCost = function (type, factories) {
    const w = FA.WEAPONS[type];
    return Math.round(w.base * (1 - 0.08 * Math.min(4, factories || 0)) / 10) * 10;
  };

  // ------------------------------------------------------------------ Économie
  FA.ECO = {
    START_POP: 6000, START_GOLD: 900, START_RATIO: 0.55, SPAWN_R: 4,
    BASE_MAXPOP: 10000, TILE_POP: 2600, TILE_EXP: 0.6,
    GROWTH: 0.05, GROWTH_FLOOR: 40,
    INCOME_K: 0.055, INCOME_EXP: 0.7,
    NEUTRAL_BASE: 5, NEUTRAL_PER_TILE: 0.010,
    PVP_BASE: 2.5, PVP_DENS: 0.8, PVP_DEF: 0.45, DENS_CAP: 90,
  };

  FA.COLORS = [
    '#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#2fd3d3', '#f032e6', '#c8e000',
    '#fabed4', '#008080', '#9a6324', '#ffd23f', '#800000', '#6fdc8c', '#808080', '#b28dff',
  ];
  FA.BOT_NAMES = ['Gaulois', 'Vikings', 'Samouraïs', 'Aztèques', 'Mongols', 'Romains', 'Pharaons', 'Cosaques',
    'Mayas', 'Zoulous', 'Phéniciens', 'Spartiates', 'Ottomans', 'Incas', 'Normands', 'Hittites',
    'Carthage', 'Perses', 'Celtes', 'Khmers', 'Inuits', 'Maoris', 'Berbères', 'Thraces'];
  FA.TRIBES = { none: 0, few: 3, many: 6, huge: 10, name: { none: 'Aucune', few: 'Peu', many: 'Beaucoup', huge: 'Énormément' } };   // tribus par 1000 cases de terre
  FA.DIFFS = ['facile', 'normal', 'difficile', 'impitoyable'];

  FA.packTile = (x, y, w) => y * w + x;
  return FA;
});
