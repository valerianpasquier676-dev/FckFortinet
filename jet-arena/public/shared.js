'use strict';
// Code partagé serveur + client : constantes du monde et générateur de carte déterministe.
// Mêmes entrées (graine, biome, taille) => même relief et mêmes bases côté serveur et navigateur.
(function (root) {
  const S = {};
  S.KILL_LIMIT = 20;
  S.BIOMES = ['islands', 'mountains', 'desert', 'snow', 'archipelago'];
  S.SIZES = { small: 0.7, medium: 1, large: 1.4 };
  S.MAP = { seed: 1, biome: 'islands', size: 'medium' };
  S.HALF = 6500;        // demi-taille de la carte (m)
  S.BOUND = 5200;       // limite jouable (rayon, m)
  S.bases = [];

  let K = 1, OX = 0, OZ = 0, SALT = 0;

  function hash(ix, iz) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + SALT) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  S.hash = hash;

  function vnoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function fbm(x, z, oct) {
    let sum = 0, amp = 0.5, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += vnoise(x, z) * amp; norm += amp;
      x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; amp *= 0.5;
    }
    return sum / norm;
  }
  S.fbm = fbm;

  const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  S.smooth = smooth;

  // Relief brut (avant aplanissement des bases). Coordonnées normalisées par la taille de la carte.
  function rawHeight(x, z) {
    const a = x / K, b = z / K;
    const r = Math.sqrt(a * a + b * b);
    const u = a + OX, v = b + OZ;
    const n = fbm(u / 2700 + 7.3, v / 2700 - 3.1, 5);
    const m = fbm(u / 800 + 1.7, v / 800 + 9.2, 4);
    let ridge = 1 - Math.abs(2 * fbm(u / 1500 - 4.4, v / 1500 + 2.2, 5) - 1);
    ridge *= ridge;
    let h, mask, sea;
    switch (S.MAP.biome) {
      case 'mountains':
        mask = 1 - smooth(3800, 5800, r);
        h = (n - 0.28) * 1500 + ridge * smooth(0.3, 0.55, n) * 1500 + (m - 0.5) * 120; break;
      case 'snow':
        mask = 1 - smooth(3700, 5700, r);
        h = (n - 0.30) * 1400 + ridge * smooth(0.32, 0.58, n) * 1350 + (m - 0.5) * 100; break;
      case 'desert': {
        mask = 1 - smooth(3600, 5600, r);
        const dunes = (fbm(u / 420, v / 420, 3) - 0.5) * 90 + (fbm(u / 140, v / 140, 2) - 0.5) * 14;
        const mesa = smooth(0.58, 0.62, fbm(u / 1800 + 3, v / 1800, 3)) * 170;
        h = 30 + (n - 0.5) * 300 + dunes + mesa + ridge * smooth(0.55, 0.75, n) * 700; break;
      }
      case 'archipelago': {
        mask = 1 - smooth(3500, 5600, r);
        const n2 = fbm(u / 1100 + 5, v / 1100 - 2, 5);
        h = (n2 - 0.56) * 1100 + (m - 0.5) * 80 + ridge * smooth(0.6, 0.78, n2) * 260; break;
      }
      default: // islands
        mask = 1 - smooth(3300, 5600, r);
        h = (n - 0.43) * 1300 + ridge * smooth(0.48, 0.68, n) * 1000 + (m - 0.5) * 90;
    }
    sea = -160 + (m - 0.5) * 60;
    return h * mask + (1 - mask) * sea;
  }

  function findBases() {
    S.bases = [];
    const want = S.MAP.size === 'small' ? 4 : S.MAP.size === 'large' ? 9 : 6;
    for (let i = 0; i < 400 && S.bases.length < want; i++) {
      const x = (hash(i, 77) - 0.5) * 2 * S.BOUND * 0.8, z = (hash(i, 78) - 0.5) * 2 * S.BOUND * 0.8;
      if (Math.sqrt(x * x + z * z) > S.BOUND * 0.8) continue;
      const h = rawHeight(x, z);
      if (h < 14 || h > 260) continue;
      let flat = true;
      for (const [dx, dz] of [[200, 0], [-200, 0], [0, 200], [0, -200], [140, 140], [-140, -140]]) {
        if (Math.abs(rawHeight(x + dx, z + dz) - h) > 55) { flat = false; break; }
      }
      if (!flat) continue;
      if (S.bases.some(b => Math.hypot(b.x - x, b.z - z) < 1300)) continue;
      S.bases.push({ x, z, y: h, ang: hash(i, 79) * Math.PI });
    }
  }

  // Applique une carte {seed, biome, size}. Renvoie la carte normalisée.
  S.setMap = function (m) {
    m = m || {};
    const seed = Math.max(0, Math.min(999999, Math.floor(Number(m.seed) || 0)));
    const biome = S.BIOMES.includes(m.biome) ? m.biome : 'islands';
    const size = S.SIZES[m.size] ? m.size : 'medium';
    S.MAP = { seed, biome, size };
    K = S.SIZES[size];
    SALT = Math.imul(seed + 1, 2654435761) | 0;
    OX = ((seed * 0.6180339887) % 1) * 1000; OZ = ((seed * 0.7548776662) % 1) * 1000;
    S.HALF = 6500 * K; S.BOUND = 5200 * K;
    S.bases = [];           // le relief brut ne doit pas dépendre d'anciennes bases
    findBases();
    return S.MAP;
  };

  // Altitude du terrain (m). Négatif = fond marin (la mer est à y = 0). Bases aplanies.
  S.terrainHeight = function (x, z) {
    let h = rawHeight(x, z);
    for (const b of S.bases) {
      const dx = x - b.x, dz = z - b.z;
      if (dx > 520 || dx < -520 || dz > 520 || dz < -520) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 520) h += (b.y - h) * (1 - smooth(300, 520, d));
    }
    return h;
  };
  S.groundHeight = (x, z) => Math.max(0, S.terrainHeight(x, z));

  S.setMap(S.MAP);
  root.Shared = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
