'use strict';
// Génère une démo STATIQUE (aucun serveur) : le moteur du live tourne dans le navigateur avec un public simulé.
// Usage : node tools/build-demo.js [dossier-de-sortie]     (défaut : dist-demo/)
// Héberge ensuite le dossier n'importe où (GitHub Pages, Netlify...) ou ouvre index.html via un petit serveur statique.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist-demo'));
fs.rmSync(out, { recursive: true, force: true });
const cp = (from, to) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(ROOT, from), path.join(out, to)); };

let html = fs.readFileSync(path.join(ROOT, 'public', 'overlay.html'), 'utf8');
html = html.replace('<script src="js/util.js"></script>', '<script>window.LL_DEMO=true;</script>\n<script src="js/util.js"></script>')
  .replace('<title>Lac de Lumière</title>', '<title>Starlight Stage · démo</title>');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
for (const f of ['overlay.css', 'js/util.js', 'js/studio.js', 'js/fx.js', 'js/audio.js', 'js/ui.js', 'js/stage3d.js', 'js/vrm-avatar.js', 'js/main.js', 'vendor/three/three.module.min.js', 'vendor/three/LICENSE', 'vendor/three/jsm/loaders/GLTFLoader.js', 'vendor/three/jsm/utils/BufferGeometryUtils.js', 'vendor/three-vrm/three-vrm.module.min.js', 'vendor/three-vrm/LICENSE']) cp('public/' + f, f);
cp('core/brain.js', 'core/brain.js'); cp('core/roster.js', 'core/roster.js'); cp('config/girls.json', 'config/girls.json'); cp('config/dances.json', 'config/dances.json'); cp('core/engine.js', 'core/engine.js'); cp('config/gifts.json', 'config/gifts.json'); cp('config/content.json', 'config/content.json');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'config.json'), 'utf8'));
delete cfg.tiktok; delete cfg.server; delete cfg.outputs;
fs.mkdirSync(path.join(out, 'config'), { recursive: true });
fs.writeFileSync(path.join(out, 'config', 'engine.json'), JSON.stringify(cfg));
console.log('Démo générée dans ' + out);
