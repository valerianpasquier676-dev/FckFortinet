'use strict';
// Cartes de mission partagées serveur + client : murs, objets, zones, graphe de navigation des PNJ, PNJ, événements.
(function (root) {
  const T = 0.4;                                  // épaisseur des murs
  const MAPS = {};

  // segments de mur le long d'un axe, avec des trous (portes)
  function hwall(walls, z, x0, x1, gaps = []) {
    let a = x0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > a) walls.push([a, z - T / 2, g0 - a, T]); a = g1; }
    if (x1 > a) walls.push([a, z - T / 2, x1 - a, T]);
  }
  function vwall(walls, x, z0, z1, gaps = []) {
    let a = z0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > a) walls.push([x - T / 2, a, T, g0 - a]); a = g1; }
    if (z1 > a) walls.push([x - T / 2, a, T, z1 - a]);
  }
  const box = (props, x, z, w, d, h, c, solid = true, y = 0) => props.push({ k: 'box', x, z, w, d, h, c, solid, y });

  // ================================================================== LYCÉE
  (function () {
    const walls = [], props = [], W = 80, D = 60;
    hwall(walls, 6, 4, 76, [[48, 51]]);
    hwall(walls, 48, 4, 76, [[14, 18], [64, 68]]);
    vwall(walls, 4, 6, 48); vwall(walls, 76, 6, 48);
    hwall(walls, 22, 4, 76, [[11.5, 14.5], [29.5, 32.5], [47.5, 50.5], [65.5, 68.5]]);
    hwall(walls, 28, 4, 76, [[15.5, 18.5], [35.5, 38.5], [47.5, 50.5], [63.5, 66.5]]);
    for (const x of [22, 40, 58]) vwall(walls, x, 6, 22);
    for (const x of [30, 44, 54]) vwall(walls, x, 28, 48);

    const areas = [
      { id: 'cour', name: 'Cour', rect: [0, 48, 80, 12], indoor: false, c: '#3d4a3a' },
      { id: 'jardin', name: 'Jardin', rect: [0, 0, 80, 6], indoor: false, c: '#2f4a33' },
      { id: 'classeA', name: 'Salle 1-A', rect: [4, 6, 18, 16], indoor: true, c: '#5a4d43' },
      { id: 'classeB', name: 'Salle 1-B', rect: [22, 6, 18, 16], indoor: true, c: '#4f4a56' },
      { id: 'biblio', name: 'Bibliothèque', rect: [40, 6, 18, 16], indoor: true, c: '#4a3b34' },
      { id: 'profs', name: 'Salle des professeurs', rect: [58, 6, 18, 16], indoor: true, c: '#434a52' },
      { id: 'couloir', name: 'Couloir', rect: [4, 22, 72, 6], indoor: true, c: '#3c3f4a' },
      { id: 'cantine', name: 'Cantine', rect: [4, 28, 26, 20], indoor: true, c: '#574a3a' },
      { id: 'infirmerie', name: 'Infirmerie', rect: [30, 28, 14, 20], indoor: true, c: '#4d5a5d' },
      { id: 'local', name: 'Local technique', rect: [44, 28, 10, 20], indoor: true, c: '#34363b' },
      { id: 'gym', name: 'Gymnase', rect: [54, 28, 22, 20], indoor: true, c: '#6a5336' },
    ];
    // salles de classe : pupitres
    for (const ax of [4, 22]) {
      for (let r = 0; r < 3; r++) for (const dx of [2.5, 5.5, 12.5, 15.5]) box(props, ax + dx, 12 + r * 3.2, 1.2, 0.7, 0.75, '#8d6e4a');
      box(props, ax + 9, 8, 2.4, 0.9, 0.85, '#6d4c2f'); box(props, ax + 9, 6.6, 6, 0.1, 1.6, '#1f3a2c', false, 0.9);   // bureau + tableau
    }
    // bibliothèque : étagères
    for (let r = 0; r < 3; r++) { box(props, 45.25, 9 + r * 4.2, 4.5, 0.8, 2.2, '#5b4030'); box(props, 52.75, 9 + r * 4.2, 4.5, 0.8, 2.2, '#5b4030'); }
    box(props, 43.5, 20.4, 3, 1, 0.8, '#7a5a3a');
    // salle des profs
    for (let i = 0; i < 4; i++) box(props, 62 + (i % 2) * 8, 10 + Math.floor(i / 2) * 6, 2, 1, 0.8, '#7a6a55');
    box(props, 74.5, 14, 1, 8, 1.8, '#3b3f46');
    // couloir : casiers
    for (let i = 0; i < 28; i++) box(props, 6 + i * 2.4, 22.55, 0.9, 0.5, 2, i % 3 ? '#3f5a7a' : '#4a6a8a', false);
    // cantine
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) { box(props, 9 + c * 11, 33 + r * 5, 4, 1.3, 0.8, '#9c7a54'); box(props, 9 + c * 11, 34.3 + r * 5, 4, 0.4, 0.45, '#6d4c2f', false); }
    box(props, 27, 30, 3, 1, 1.1, '#aaa', true);
    // infirmerie
    for (let i = 0; i < 3; i++) box(props, 34, 32 + i * 5.5, 2.2, 1, 0.6, '#dfe6e9');
    box(props, 42, 36, 0.8, 4, 1.8, '#c8d6dc');
    // local technique
    box(props, 46.5, 31, 3, 1.5, 1.2, '#6b5a3a'); box(props, 51.5, 44, 2, 2, 1.4, '#6b5a3a'); box(props, 46, 44, 1.5, 1.5, 1.0, '#7a6a45'); box(props, 52, 36, 1, 4, 2.2, '#4a4e57');
    // gymnase
    box(props, 65, 31.5, 10, 0.4, 0.15, '#2a6a8a', false); box(props, 60, 44, 6, 3, 0.2, '#8a3a3a', false); box(props, 74.6, 38, 0.3, 3, 3.2, '#ddd', false);
    // cour & jardin
    const tree = (x, z, s = 1) => props.push({ k: 'tree', x, z, s, solid: true, r: 0.5 * s });
    for (const [x, z] of [[8, 53], [24, 56], [40, 54], [56, 56], [72, 53], [14, 57], [66, 57]]) tree(x, z, 1 + ((x * z) % 7) / 14);
    for (const [x, z] of [[10, 3], [20, 2], [30, 3.5], [40, 2], [60, 3], [70, 2.5], [76, 3.5]]) tree(x, z, 0.9);
    for (const x of [18, 34, 50, 62]) box(props, x, 52, 2.2, 0.6, 0.5, '#6b5a3a');
    props.push({ k: 'cyl', x: 40, z: 49.5, r: 0.5, h: 0, c: '#000', solid: false });
    // lampes
    const lamps = [[13, 14], [31, 14], [49, 14], [67, 14], [20, 25], [40, 25], [60, 25], [17, 38], [37, 38], [49, 38], [65, 38]];
    for (const [x, z] of lamps) props.push({ k: 'lamp', x, z, y: 2.8, c: '#ffd9a0', i: 1.1, d: 14 });
    for (const [x, z] of [[16, 55], [40, 55], [64, 55]]) props.push({ k: 'lamp', x, z, y: 3.5, c: '#a0c4ff', i: 1.0, d: 22 });

    const nodes = {
      c0: [7, 25], c1: [13, 25], c2: [17, 25], c3: [31, 25], c4: [37, 25], c5: [49, 25], c6: [58, 25], c7: [65, 25], c8: [67, 25], c9: [73, 25],
      d1: [13, 22], r1: [13, 14], d2: [31, 22], r2: [31, 14], d3: [49, 22], r3: [49, 14], d4: [67, 22], r4: [67, 14],
      s1d: [17, 28], s1: [17, 38], s2d: [37, 28], s2: [37, 38], s3d: [49, 28], s3: [49, 38], s4d: [65, 28], s4: [65, 38],
      gd: [49.5, 8], g1: [49.5, 4.6], g0: [25, 4.6], g2: [70, 4.6],
      cy1: [16, 48], y1: [16, 53], y2: [30, 53], y3: [48, 53], y4: [66, 53], gy: [66, 48],
      r1b: [6, 20], r2b: [31, 10.5], r3b: [49, 19.5], r4b: [65, 18],
    };
    const edges = [['c0', 'c1'], ['c1', 'c2'], ['c2', 'c3'], ['c3', 'c4'], ['c4', 'c5'], ['c5', 'c6'], ['c6', 'c7'], ['c7', 'c8'], ['c8', 'c9'],
      ['c1', 'd1'], ['d1', 'r1'], ['r1', 'r1b'], ['c3', 'd2'], ['d2', 'r2'], ['r2', 'r2b'], ['c5', 'd3'], ['d3', 'r3'], ['r3', 'r3b'], ['c8', 'd4'], ['d4', 'r4'], ['r4', 'r4b'],
      ['c2', 's1d'], ['s1d', 's1'], ['c4', 's2d'], ['s2d', 's2'], ['c5', 's3d'], ['s3d', 's3'], ['c7', 's4d'], ['s4d', 's4'],
      ['r3', 'gd'], ['gd', 'g1'], ['g1', 'g0'], ['g1', 'g2'], ['s1', 'cy1'], ['cy1', 'y1'], ['y1', 'y2'], ['y2', 'y3'], ['y3', 'y4'], ['s4', 'gy'], ['gy', 'y4']];

    MAPS.lycee = {
      id: 'lycee', name: 'Lycée Kōdo Ikusei', blurb: 'Un lycée d\'élite où seuls les meilleurs survivent. Notes, rumeurs, expulsions.', size: [W, D], walls, props, areas, nodes, edges,
      theme: { sky: '#0a0c18', fog: 0x0a0c18, fogD: 0.012, ground: '#26302a', ambient: 0x8a98d8, ambI: 1.35, sun: 0xb4c4ff, sunI: 2.1 },
      spawns: [[16, 55], [28, 55], [40, 55], [52, 55], [64, 55], [72, 55], [10, 50], [34, 57]],
      hide: [{ id: 'local', name: 'Local technique', node: 's3' }, { id: 'jardin', name: 'Jardin', node: 'g1' }, { id: 'infirmerie', name: 'Infirmerie', node: 's2' }],
      gather: { lunch: ['s1', 'y1', 'y2'], alarm: ['c5'] },
      npcs: [
        { id: 'n1', name: 'Rin Kagami', role: 'Élève modèle', pers: 'ambitious', secret: 'falsifie ses notes avec la complicité d\'un professeur', start: 'r1', haunts: ['r1', 'r3', 's1', 'y2'], look: { hairStyle: 'long', outfit: 'uniform', gender: 'f', hair: '#2b2b44', eyes: '#74c0fc', accent: '#c1121f', skin: '#f6e0d2' } },
        { id: 'n2', name: 'Souta Minase', role: 'Élève discret', pers: 'cowardly', secret: 'est victime de harcèlement et le cache', start: 'r2', haunts: ['r2', 'r2b', 'g1', 'y1'], look: { hairStyle: 'messy', outfit: 'uniform', gender: 'm', hair: '#3b2a20', eyes: '#3b2a20', accent: '#3b5bdb', skin: '#f1d6c2' } },
        { id: 'n3', name: 'Hana Tsukishiro', role: 'Déléguée de classe', pers: 'loyal', secret: 'dénonce ses camarades à la direction', start: 'c3', haunts: ['c3', 'r1', 'r2', 's1'], look: { hairStyle: 'bob', outfit: 'uniform', gender: 'f', hair: '#17151c', eyes: '#40c057', accent: '#2f9e44', skin: '#f6e0d2' } },
        { id: 'n4', name: 'Daigo Kurosawa', role: 'Brute du fond', pers: 'paranoid', secret: 'rackette des élèves de première année', start: 'y3', haunts: ['y3', 'y4', 's4', 's3'], look: { hairStyle: 'spiky', outfit: 'uniform', gender: 'm', hair: '#e8590c', eyes: '#862e9c', accent: '#862e9c', skin: '#e9c9b0' } },
        { id: 'n5', name: 'Mio Aizawa', role: 'Élève rêveuse', pers: 'trusting', secret: 'a vu quelque chose qu\'elle n\'aurait pas dû voir', start: 'r3', haunts: ['r3', 'r3b', 'g1', 'g0'], look: { hairStyle: 'twin', outfit: 'uniform', gender: 'f', hair: '#c2255c', eyes: '#f08c00', accent: '#f08c00', skin: '#f5ddcc' } },
        { id: 'n6', name: 'Ren Takahashi', role: 'Geek', pers: 'cowardly', secret: 'a piraté le serveur des notes', start: 's3', haunts: ['s3', 'r2', 'r4b', 's2'], look: { hairStyle: 'short', outfit: 'uniform', gender: 'm', hair: '#1c7ed6', eyes: '#1c7ed6', accent: '#1c7ed6', skin: '#f1d6c2', glasses: true } },
        { id: 'n7', name: 'Yuna Fujimori', role: 'Influenceuse', pers: 'ambitious', secret: 'monnaye des rumeurs contre de l\'argent', start: 'y2', haunts: ['y2', 'y1', 's1', 'c5'], look: { hairStyle: 'long', outfit: 'uniform', gender: 'f', hair: '#f1c40f', eyes: '#e64980', accent: '#e64980', skin: '#f6e0d2' } },
        { id: 'n8', name: 'Pr Mizuno', role: 'Professeur strict', pers: 'paranoid', secret: 'est endetté et accepte des pots-de-vin', start: 'r4', haunts: ['r4', 'r4b', 'c6', 'r1'], look: { hairStyle: 'short', outfit: 'suit', gender: 'm', hair: '#555a66', eyes: '#333', accent: '#c1121f', skin: '#eac9b2' } },
        { id: 'n9', name: 'Pr Kanzaki', role: 'Professeure', pers: 'trusting', secret: 'protège un élève qui ne devrait pas être là', start: 'r2', haunts: ['r2', 'r4', 'c3', 'r3'], look: { hairStyle: 'bob', outfit: 'suit', gender: 'f', hair: '#6b4a3a', eyes: '#6b4a3a', accent: '#e8c15a', skin: '#f3d8c4' } },
        { id: 'n10', name: 'Inf. Shiraishi', role: 'Infirmière', pers: 'loyal', secret: 'falsifie des certificats médicaux', start: 's2', haunts: ['s2', 'c4', 's2d'], look: { hairStyle: 'bob', outfit: 'labcoat', gender: 'f', hair: '#17151c', eyes: '#2f9e44', accent: '#e03131', skin: '#f6e0d2' } },
        { id: 'n11', name: 'M. Ono', role: 'Cantinier', pers: 'trusting', secret: 'vend les restes de la cantine au marché noir', start: 's1', haunts: ['s1', 's1d', 'y1'], look: { hairStyle: 'short', outfit: 'apron', gender: 'm', hair: '#222', eyes: '#222', accent: '#e9ecef', skin: '#e9c9b0' } },
        { id: 'n12', name: 'Hayashi', role: 'Surveillant', pers: 'authority', secret: 'a un dossier sur chaque élève', start: 'c5', haunts: ['c0', 'c3', 'c5', 'c8', 'c9', 'y2', 'y4', 'r1', 'r2', 'r3', 'r4'], authority: true, look: { hairStyle: 'short', outfit: 'suit', gender: 'm', hair: '#111', eyes: '#c1121f', accent: '#c1121f', skin: '#e9c9b0', hat: 'cap' } },
      ],
      events: [
        { at: 0.18, id: 'locker', text: '🔦 Contrôle des casiers : le surveillant fouille le couloir.' },
        { at: 0.36, id: 'blackout', text: '⚡ Coupure de courant ! Les couloirs sont plongés dans le noir (40 s).', dur: 40 },
        { at: 0.55, id: 'lunch', text: '🍱 Pause déjeuner : tout le monde converge vers la cantine et la cour.', dur: 60 },
        { at: 0.78, id: 'inspection', text: '🕴 Inspection de la direction : tout incident non résolu sera sanctionné.' },
      ],
    };
  })();

  // ================================================================== ENTREPÔT
  (function () {
    const walls = [], props = [], W = 90, D = 64;
    hwall(walls, 8, 4, 60); vwall(walls, 4, 8, 52); hwall(walls, 52, 4, 60, [[20, 32]]);
    vwall(walls, 60, 8, 52, [[24, 28], [38, 46]]);
    vwall(walls, 16, 8, 20, [[13, 16]]); hwall(walls, 20, 4, 16);
    hwall(walls, 8, 60, 86); vwall(walls, 86, 8, 30); hwall(walls, 30, 60, 86, [[72, 75]]);
    vwall(walls, 73, 8, 20, []); hwall(walls, 20, 60, 86, [[65, 68], [77, 80]]);
    // guérite
    hwall(walls, 54, 62, 67, []); hwall(walls, 60, 62, 67, [[63.5, 65.5]]); vwall(walls, 62, 54, 60); vwall(walls, 67, 54, 60);

    const areas = [
      { id: 'halle', name: 'Halle principale', rect: [4, 8, 56, 44], indoor: true, c: '#3a3d44' },
      { id: 'froid', name: 'Chambre froide', rect: [4, 8, 12, 12], indoor: true, c: '#3d4f5a' },
      { id: 'bureau', name: 'Bureau du contremaître', rect: [60, 8, 13, 12], indoor: true, c: '#5a4a3a' },
      { id: 'compta', name: 'Comptabilité', rect: [73, 8, 13, 12], indoor: true, c: '#4a4a56' },
      { id: 'pause', name: 'Salle de pause', rect: [60, 20, 26, 10], indoor: true, c: '#4a5646' },
      { id: 'quai', name: 'Quai de chargement', rect: [4, 52, 56, 12], indoor: false, c: '#2e3238' },
      { id: 'cour', name: 'Cour des camions', rect: [60, 30, 30, 34], indoor: false, c: '#2c3034' },
    ];
    const cont = (x, z, w, d, c) => { box(props, x + w / 2, z + d / 2, w, d, 2.6, c); };
    const cc = ['#8b2e2e', '#2e5a8b', '#3b7a4a', '#b8862e', '#6a4a8b'];
    cont(22, 12, 10, 2.6, cc[0]); cont(22, 16, 10, 2.6, cc[1]); cont(38, 12, 10, 2.6, cc[2]); cont(38, 16, 10, 2.6, cc[3]);
    cont(22, 36, 10, 2.6, cc[4]); cont(22, 40, 10, 2.6, cc[0]); cont(38, 36, 10, 2.6, cc[1]); cont(38, 40, 10, 2.6, cc[2]); cont(8, 30, 2.6, 10, cc[3]);
    // piles de containers superposés (hauteur)
    box(props, 27, 13.3, 10, 2.6, 2.6, cc[2], false, 2.6);
    for (const [x, z] of [[12, 26], [44, 26], [14, 46], [54, 30], [50, 50]]) box(props, x, z, 1.4, 1.4, 1.2, '#a57f4f');
    box(props, 57, 14, 3, 8, 2.4, '#4a4e57');
    // chambre froide : étagères
    box(props, 10, 11, 8, 0.8, 2.2, '#9db4c0'); box(props, 10, 17, 8, 0.8, 2.2, '#9db4c0');
    // bureau, compta, pause
    box(props, 66, 12, 4, 1.4, 0.8, '#6d4c2f'); box(props, 70, 17, 1.6, 4, 1.7, '#3b3f46');
    for (let i = 0; i < 3; i++) box(props, 77 + i * 3, 12, 2, 1, 0.8, '#7a6a55'); box(props, 84.4, 16, 0.8, 5, 1.9, '#3b3f46');
    box(props, 70, 28.2, 6, 1.2, 0.8, '#8d6e4a'); box(props, 83, 27, 3, 1, 1.0, '#555'); box(props, 62.5, 29, 1.2, 1.2, 1.1, '#2e5a8b');
    // cour : camions, palettes
    box(props, 80, 40, 10, 3.2, 3.2, '#cfd4da'); box(props, 70.5, 40, 2.6, 3.2, 2.4, '#2e5a8b', false);
    box(props, 84, 52, 3.2, 10, 3.2, '#b8862e'); box(props, 84, 45.3, 3.2, 2.6, 2.4, '#2e5a8b', false);
    box(props, 66, 56, 0.1, 0.1, 0.1, '#000', false);
    // quai
    for (let i = 0; i < 4; i++) box(props, 10 + i * 12, 53.5, 5, 1.2, 1.1, '#555a63');
    for (const [x, z, s] of [[30, 60, 0.8], [52, 60, 0.8]]) props.push({ k: 'tree', x, z, s, solid: true, r: 0.4 });
    for (const [x, z] of [[14, 15], [34, 18], [34, 36], [52, 15], [52, 38], [20, 26], [46, 26]]) props.push({ k: 'lamp', x, z, y: 5.5, c: '#ffcf8a', i: 1.4, d: 22 });
    for (const [x, z] of [[66, 14], [80, 14], [72, 25], [10, 14]]) props.push({ k: 'lamp', x, z, y: 2.8, c: '#ffe0b0', i: 1.0, d: 14 });
    for (const [x, z] of [[24, 58], [50, 58], [70, 40], [78, 56]]) props.push({ k: 'lamp', x, z, y: 5, c: '#a0c4ff', i: 1.1, d: 24 });

    const nodes = {
      a1: [10, 24], a2: [18, 24], a3: [34, 24], a4: [52, 24], b1: [34, 30], c1: [18, 32], c2: [34, 44], c3: [52, 46], q0: [26, 50],
      h0: [19, 14.5], k0: [16, 14.5], k1: [9, 14], e1: [52, 34], e2: [54, 42], hd: [60, 42], od: [60, 26],
      q1: [14, 58], q2: [26, 58], q3: [44, 58],
      p1: [66, 26], p3: [73.5, 26], p2: [80, 26], bo: [66.5, 20], bn: [66, 14], co: [78.5, 20], cn: [80, 14], ed: [73.5, 30],
      y1: [73.5, 36], y5: [66, 42], y3: [72, 50], y4: [80, 56], y6: [70, 62], gs: [64.5, 62], sb: [64.5, 57],
    };
    const edges = [['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a2', 'h0'], ['h0', 'k0'], ['k0', 'k1'], ['a2', 'c1'], ['a3', 'b1'], ['b1', 'c2'], ['c2', 'c3'], ['a4', 'e1'], ['e1', 'e2'], ['e2', 'hd'], ['e2', 'c3'], ['c2', 'q0'], ['q0', 'q2'], ['q1', 'q2'], ['q2', 'q3'],
      ['a4', 'od'], ['od', 'p1'], ['p1', 'p3'], ['p3', 'p2'], ['p1', 'bo'], ['bo', 'bn'], ['p2', 'co'], ['co', 'cn'], ['p3', 'ed'], ['ed', 'y1'], ['y1', 'y5'], ['hd', 'y5'], ['y1', 'y3'], ['y3', 'y4'], ['y3', 'y6'], ['y6', 'gs'], ['gs', 'sb']];

    MAPS.entrepot = {
      id: 'entrepot', name: 'Entrepôt du Port Kuroshio', blurb: 'Contrebande, dettes et silence. Dans un port, les gens disparaissent sans que personne ne pose de question.', size: [W, D], walls, props, areas, nodes, edges,
      theme: { sky: '#0b1018', fog: 0x0b1018, fogD: 0.011, ground: '#25282d', ambient: 0x8aa8d8, ambI: 1.25, sun: 0xa4c0ff, sunI: 1.9 },
      spawns: [[12, 56], [26, 56], [40, 56], [52, 56], [70, 36], [76, 44], [82, 36], [66, 48]],
      hide: [{ id: 'froid', name: 'Chambre froide', node: 'k1' }, { id: 'quai', name: 'Quai arrière', node: 'q1' }, { id: 'guerite', name: 'Guérite', node: 'sb' }],
      gather: { lunch: ['p1', 'p3', 'p2'], alarm: ['a4'] },
      npcs: [
        { id: 'n1', name: 'Gorō', role: 'Contremaître', pers: 'ambitious', secret: 'vend des containers à une bande rivale', start: 'a3', haunts: ['a3', 'a4', 'bn', 'q2'], look: { hairStyle: 'short', outfit: 'vest', gender: 'm', hair: '#2a2a2a', eyes: '#333', accent: '#f08c00', skin: '#e0bc9a', hat: 'helmet' } },
        { id: 'n2', name: 'Mme Ishikawa', role: 'Comptable', pers: 'paranoid', secret: 'a falsifié les comptes de l\'entrepôt', start: 'cn', haunts: ['cn', 'co', 'p2', 'bn'], look: { hairStyle: 'bob', outfit: 'suit', gender: 'f', hair: '#444', eyes: '#333', accent: '#7048e8', skin: '#f3d8c4', glasses: true } },
        { id: 'n3', name: 'Takeshi', role: 'Docker', pers: 'loyal', secret: 'cache un blessé dans la chambre froide', start: 'q1', haunts: ['q1', 'q2', 'q3', 'a1', 'k1'], look: { hairStyle: 'spiky', outfit: 'vest', gender: 'm', hair: '#3b2a20', eyes: '#3b2a20', accent: '#f08c00', skin: '#d9b08c', hat: 'helmet' } },
        { id: 'n4', name: 'Jin', role: 'Docker', pers: 'cowardly', secret: 'doit de l\'argent à un usurier', start: 'q3', haunts: ['q3', 'c3', 'e2', 'y5'], look: { hairStyle: 'messy', outfit: 'vest', gender: 'm', hair: '#1c1c1c', eyes: '#222', accent: '#f08c00', skin: '#e0bc9a', hat: 'helmet' } },
        { id: 'n5', name: 'Shō', role: 'Chauffeur', pers: 'trusting', secret: 'transporte des colis sans les déclarer', start: 'y3', haunts: ['y3', 'y4', 'y1', 'sb'], look: { hairStyle: 'short', outfit: 'hoodie', gender: 'm', hair: '#2b2b34', eyes: '#2b2b34', accent: '#40c057', skin: '#f1d6c2', hat: 'cap' } },
        { id: 'n6', name: 'Aya', role: 'Manutentionnaire', pers: 'trusting', secret: 'est la fille cachée du gérant', start: 'c1', haunts: ['c1', 'a1', 'b1', 'p1'], look: { hairStyle: 'twin', outfit: 'vest', gender: 'f', hair: '#c2255c', eyes: '#c2255c', accent: '#f08c00', skin: '#f5ddcc', hat: 'helmet' } },
        { id: 'n7', name: '« Le Rat »', role: 'Informateur', pers: 'cowardly', secret: 'vend des informations aux deux camps', start: 'q2', haunts: ['q2', 'k1', 'y4', 'e1'], look: { hairStyle: 'hood', outfit: 'cloak', gender: 'm', hair: '#201a30', eyes: '#c05cff', accent: '#7048e8', skin: '#e0bc9a' } },
        { id: 'n8', name: 'M. Sakamoto', role: 'Gérant', pers: 'ambitious', secret: 'veut vendre l\'entrepôt en secret', start: 'bn', haunts: ['bn', 'p1', 'p3', 'a4'], look: { hairStyle: 'side', outfit: 'suit', gender: 'm', hair: '#555', eyes: '#333', accent: '#e8c15a', skin: '#e9c9b0' } },
        { id: 'n9', name: 'Bao', role: 'Électricien', pers: 'loyal', secret: 'a saboté le tableau électrique par le passé', start: 'e1', haunts: ['e1', 'a4', 'h0', 'p2'], look: { hairStyle: 'short', outfit: 'vest', gender: 'm', hair: '#222', eyes: '#222', accent: '#1c7ed6', skin: '#e0bc9a', hat: 'helmet' } },
        { id: 'n10', name: 'Kaito', role: 'Gardien', pers: 'paranoid', secret: 'dort pendant ses rondes', start: 'sb', haunts: ['sb', 'y3', 'y4', 'q3'], look: { hairStyle: 'short', outfit: 'suit', gender: 'm', hair: '#1a1a1a', eyes: '#333', accent: '#2f9e44', skin: '#e0bc9a', hat: 'cap' } },
        { id: 'n11', name: 'Rei', role: 'Stagiaire', pers: 'trusting', secret: 'est un enquêteur infiltré', start: 'p1', haunts: ['p1', 'p3', 'a2', 'c1'], look: { hairStyle: 'bob', outfit: 'hoodie', gender: 'f', hair: '#17151c', eyes: '#74c0fc', accent: '#74c0fc', skin: '#f6e0d2' } },
        { id: 'n12', name: 'Nagase', role: 'Chef de la sécurité', pers: 'authority', secret: 'a un dossier sur chaque employé', start: 'a4', haunts: ['a1', 'a3', 'a4', 'p1', 'y1', 'y4', 'q2', 'q3'], authority: true, look: { hairStyle: 'short', outfit: 'suit', gender: 'm', hair: '#111', eyes: '#c1121f', accent: '#c1121f', skin: '#e0bc9a', hat: 'cap' } },
      ],
      events: [
        { at: 0.18, id: 'locker', text: '🔦 Contrôle de sécurité : le chef inspecte la halle.' },
        { at: 0.36, id: 'blackout', text: '⚡ Panne de courant sur le port ! (40 s)', dur: 40 },
        { at: 0.55, id: 'lunch', text: '🍜 Pause : les employés se rassemblent dans la salle de pause.', dur: 60 },
        { at: 0.78, id: 'inspection', text: '🕴 Les armateurs arrivent : tout incident non résolu sera sanctionné.' },
      ],
    };
  })();

  // ================================================================== utilitaires
  const API = {
    list: () => Object.values(MAPS).map(m => ({ id: m.id, name: m.name, blurb: m.blurb })),
    get: id => MAPS[id] || MAPS.lycee,
    solids(map) {
      if (map._solids) return map._solids;
      const s = map.walls.slice();
      for (const p of map.props) {
        if (!p.solid) continue;
        if (p.k === 'box') s.push([p.x - p.w / 2, p.z - p.d / 2, p.w, p.d]);
        else if (p.k === 'tree') s.push([p.x - 0.35, p.z - 0.35, 0.7, 0.7]);
      }
      return (map._solids = s);
    },
    // repousse un cercle (x,z,r) hors des rectangles ; renvoie [x,z]
    collide(map, x, z, r = 0.4) {
      const [W, D] = map.size;
      x = Math.max(1, Math.min(W - 1, x)); z = Math.max(1, Math.min(D - 1, z));
      const S = API.solids(map);
      for (let pass = 0; pass < 3; pass++) {
        for (const [bx, bz, bw, bd] of S) {
          const cx = Math.max(bx, Math.min(bx + bw, x)), cz = Math.max(bz, Math.min(bz + bd, z));
          const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) { const d = Math.sqrt(d2); x = cx + (dx / d) * r; z = cz + (dz / d) * r; }
          else {
            const l = x - bx, rr = bx + bw - x, t = z - bz, b = bz + bd - z, m = Math.min(l, rr, t, b);
            if (m === l) x = bx - r; else if (m === rr) x = bx + bw + r; else if (m === t) z = bz - r; else z = bz + bd + r;
          }
        }
      }
      return [x, z];
    },
    areaAt(map, x, z) {
      for (const a of map.areas) { const [ax, az, aw, ad] = a.rect; if (x >= ax && x <= ax + aw && z >= az && z <= az + ad) return a; }
      return null;
    },
    // plus court chemin dans le graphe (BFS) : liste d'ids de noeuds
    path(map, from, to) {
      if (!map._adj) {
        map._adj = {};
        for (const k of Object.keys(map.nodes)) map._adj[k] = [];
        for (const [a, b] of map.edges) { map._adj[a].push(b); map._adj[b].push(a); }
      }
      if (from === to) return [from];
      const prev = { [from]: null }, q = [from];
      while (q.length) {
        const c = q.shift();
        for (const n of map._adj[c] || []) if (!(n in prev)) { prev[n] = c; if (n === to) { const p = [n]; let k = c; while (k) { p.unshift(k); k = prev[k]; } return p; } q.push(n); }
      }
      return [from];
    },
    nearestNode(map, x, z) {
      let best = null, bd = 1e9;
      for (const [k, [nx, nz]] of Object.entries(map.nodes)) { const d = (nx - x) ** 2 + (nz - z) ** 2; if (d < bd) { bd = d; best = k; } }
      return best;
    },
    validate(map) {   // vérifie que le graphe est connexe et que les noeuds ne sont pas dans des murs
      const problems = [], ids = Object.keys(map.nodes);
      const seen = new Set([ids[0]]), q = [ids[0]];
      API.path(map, ids[0], ids[0]);
      while (q.length) { const c = q.shift(); for (const n of map._adj[c]) if (!seen.has(n)) { seen.add(n); q.push(n); } }
      for (const id of ids) {
        if (!seen.has(id)) problems.push('noeud isolé ' + id);
        const [x, z] = map.nodes[id], [cx, cz] = API.collide(map, x, z, 0.3);
        if (Math.hypot(cx - x, cz - z) > 0.01) problems.push('noeud dans un obstacle ' + id);
      }
      for (const [a, b] of map.edges) {                // une arête ne doit pas traverser un mur
        const [x0, z0] = map.nodes[a], [x1, z1] = map.nodes[b];
        for (let i = 1; i < 20; i++) { const x = x0 + (x1 - x0) * i / 20, z = z0 + (z1 - z0) * i / 20; const [cx, cz] = API.collide(map, x, z, 0.25); if (Math.hypot(cx - x, cz - z) > 0.01) { problems.push(`arête ${a}-${b} bloquée vers (${x.toFixed(1)},${z.toFixed(1)})`); break; } }
      }
      return problems;
    },
  };
  root.CNMaps = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
