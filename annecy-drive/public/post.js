// Annecy Drive - post-traitement : MSAA, occlusion ambiante (GTAO), halo lumineux (bloom) sur les phares et le soleil.
// WebGL ne permet pas le vrai lancer de rayons : on approche le rendu avec des effets d'image + des reflets dynamiques.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.scene = scene; this.camera = camera; this.mode = 'off'; this.composer = null;
  }
  _build() {
    const r = this.r, size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: 4 });
    const c = new EffectComposer(r, rt); c.setPixelRatio(pr); c.setSize(size.x, size.y);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = null; this.bloom = null;
    if (this.mode === 'high') {
      this.gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      this.gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.2, thickness: 1.0, scale: 0.7, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
      this.gtao.blendIntensity = 0.55;
      c.addPass(this.gtao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.32, 0.55, 0.92);
    c.addPass(this.bloom); c.addPass(new OutputPass());
    if (this.composer) this.composer.dispose();
    this.composer = c;
  }
  setMode(m) { if (m === this.mode && (this.composer || m === 'off')) return; this.mode = m; if (m === 'off') { if (this.composer) { this.composer.dispose(); this.composer = null; } } else this._build(); }
  setSize(w, h) { if (this.composer) { this.composer.setPixelRatio(this.r.getPixelRatio()); this.composer.setSize(w, h); } }
  get enabled() { return !!this.composer; }
  render(dt) { this.composer.render(dt); }
}
