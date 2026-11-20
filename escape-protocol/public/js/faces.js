// Extrusion 3D d'une photo détourée (PNG avec alpha) -> maillage fermé "buste".
//  1. masque = canal alpha  ->  transformée de distance  ->  profil gonflé (bords arrondis comme un ballon)
//  2. relief fin = luminance passe-haut (yeux, narines, bouche, plis se creusent)
//  3. une bosse gaussienne pour le nez / le milieu du visage
//  4. surface avant (texturée), dos plat (plus sombre) et parois latérales fermant le volume
import * as THREE from 'three';

const cache = new Map();

export function loadImage(url) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image introuvable: ' + url)); i.src = url; });
}

function blur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let acc = 0, n = 0; for (let x = -r; x <= r; x++) { if (x >= 0 && x < w) { acc += src[y * w + x]; n++; } } for (let x = 0; x < w; x++) { tmp[y * w + x] = acc / n; const a = x - r, b = x + r + 1; if (a >= 0) { acc -= src[y * w + a]; n--; } if (b < w) { acc += src[y * w + b]; n++; } } }
  for (let x = 0; x < w; x++) { let acc = 0, n = 0; for (let y = -r; y <= r; y++) { if (y >= 0 && y < h) { acc += tmp[y * w + x]; n++; } } for (let y = 0; y < h; y++) { out[y * w + x] = acc / n; const a = y - r, b = y + r + 1; if (a >= 0) { acc -= tmp[a * w + x]; n--; } if (b < h) { acc += tmp[b * w + x]; n++; } } }
  return out;
}

function distanceTransform(mask, w, h) {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const get = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : d[y * w + x];
  const S2 = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    d[y * w + x] = Math.min(d[y * w + x], get(x - 1, y) + 1, get(x, y - 1) + 1, get(x - 1, y - 1) + S2, get(x + 1, y - 1) + S2);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    if (!mask[y * w + x]) continue;
    d[y * w + x] = Math.min(d[y * w + x], get(x + 1, y) + 1, get(x, y + 1) + 1, get(x + 1, y + 1) + S2, get(x - 1, y + 1) + S2);
  }
  return d;
}

function largestComponent(mask, w, h) {
  const lab = new Int32Array(w * h).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s] !== -1) continue;
    const q = [s]; lab[s] = id; let n = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k]; n++; const x = c % w, y = (c / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx; if (mask[ni] && lab[ni] === -1) { lab[ni] = id; q.push(ni); }
      }
    }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  const out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = lab[i] === best ? 1 : 0; return out;
}

/**
 * @param {string} url  PNG avec alpha
 * @param {{height?:number, depth?:number, res?:number}} opts
 * @returns {Promise<{group:THREE.Group, width:number, height:number}>}
 */
export async function buildFace(url, opts = {}) {
  const key = url + JSON.stringify(opts);
  if (cache.has(key)) { const c = cache.get(key); return { group: c.group.clone(), width: c.width, height: c.height }; }
  const { height = 2.4, depth = 0.7, res = 120 } = opts;
  const img = await loadImage(url);
  const aspect = img.width / img.height;
  const gh = res, gw = Math.max(32, Math.round(res * aspect));
  const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0, gw, gh);
  const px = cx.getImageData(0, 0, gw, gh).data;

  let mask = new Uint8Array(gw * gh), lum = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) { mask[i] = px[i * 4 + 3] > 140 ? 1 : 0; lum[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255; }
  // érosion 1 pixel (supprime le liseré) puis plus grande composante
  const er = new Uint8Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; er[i] = mask[i] && mask[i - 1] && mask[i + 1] && mask[i - gw] && mask[i + gw] ? 1 : 0; }
  mask = largestComponent(er, gw, gh);

  const dist = distanceTransform(mask, gw, gh);
  let maxD = 1, minX = gw, maxX = 0, minY = gh, maxY = 0;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; if (!mask[i]) continue; maxD = Math.max(maxD, dist[i]); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const R = Math.max(4, maxD * 0.75);
  const hp = new Float32Array(gw * gh);
  const b1 = blur(lum, gw, gh, 1), b2 = blur(lum, gw, gh, 6);
  for (let i = 0; i < hp.length; i++) hp[i] = b1[i] - b2[i];

  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const fx = (minX + maxX) / 2, fy = minY + bh * 0.46, sig = Math.max(3, bw * 0.2);
  let z = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x; if (!mask[i]) continue;
    const t = Math.min(1, dist[i] / R), prof = Math.sqrt(1 - (1 - t) * (1 - t));
    const nose = Math.exp(-(((x - fx) ** 2) / (2 * sig * sig) + ((y - fy) ** 2) / (2 * (sig * 1.25) ** 2)));
    z[i] = depth * (0.06 + 0.64 * prof + 0.26 * nose * prof) + hp[i] * depth * 0.8;
  }
  z = blur(z, gw, gh, 1);
  for (let i = 0; i < z.length; i++) z[i] = Math.max(0.03, Math.min(depth * 1.15, z[i]));

  // ------- maillage
  const W = height * aspect, H = height;
  const nodePos = (i, j) => [(i / (gw - 1) - 0.5) * W, (0.5 - j / (gh - 1)) * H];
  const quadOK = (i, j) => i >= 0 && j >= 0 && i < gw - 1 && j < gh - 1 && mask[j * gw + i] && mask[j * gw + i + 1] && mask[(j + 1) * gw + i] && mask[(j + 1) * gw + i + 1];
  const pos = [], uv = [], idxF = [], idxB = [], idxS = [];
  const fv = new Int32Array(gw * gh).fill(-1), bv = new Int32Array(gw * gh).fill(-1);
  const zc = -depth * 0.35;                   // recentre le buste en profondeur
  const useNode = (i, j) => {
    const n = j * gw + i;
    if (fv[n] === -1) {
      const [x, y] = nodePos(i, j);
      fv[n] = pos.length / 3; pos.push(x, y, z[n] + zc); uv.push(i / (gw - 1), 1 - j / (gh - 1));
      bv[n] = pos.length / 3; pos.push(x, y, zc); uv.push(i / (gw - 1), 1 - j / (gh - 1));
    }
    return n;
  };
  for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
    if (!quadOK(i, j)) continue;
    const a = useNode(i, j), b = useNode(i + 1, j), c = useNode(i, j + 1), d = useNode(i + 1, j + 1);
    idxF.push(fv[a], fv[c], fv[b], fv[b], fv[c], fv[d]);
    idxB.push(bv[a], bv[b], bv[c], bv[b], bv[d], bv[c]);
  }
  // parois : arêtes qui n'appartiennent qu'à un seul quad
  const side = (i0, j0, i1, j1, nx, ny) => {
    let [ax, ay] = nodePos(i0, j0), [bx, by] = nodePos(i1, j1);
    let A = [i0, j0], B = [i1, j1];
    const ux = bx - ax, uy = by - ay;
    if (-uy * nx + ux * ny < 0) { A = [i1, j1]; B = [i0, j0]; }
    const na = A[1] * gw + A[0], nb = B[1] * gw + B[0];
    const base = pos.length / 3;
    const [pxA, pyA] = nodePos(...A), [pxB, pyB] = nodePos(...B);
    pos.push(pxA, pyA, z[na] + zc, pxB, pyB, z[nb] + zc, pxB, pyB, zc, pxA, pyA, zc);
    const uA = [A[0] / (gw - 1), 1 - A[1] / (gh - 1)], uB = [B[0] / (gw - 1), 1 - B[1] / (gh - 1)];
    uv.push(...uA, ...uB, ...uB, ...uA);
    idxS.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw - 1; i++) {      // arêtes horizontales
    const up = quadOK(i, j - 1), dn = quadOK(i, j);
    if (up !== dn) side(i, j, i + 1, j, 0, dn ? 1 : -1);               // quad en dessous => normale vers le haut (+y)
  }
  for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw; i++) {      // arêtes verticales
    const lf = quadOK(i - 1, j), rt = quadOK(i, j);
    if (lf !== rt) side(i, j, i, j + 1, rt ? -1 : 1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const all = [...idxF, ...idxB, ...idxS];
  geo.setIndex(all);
  geo.addGroup(0, idxF.length, 0); geo.addGroup(idxF.length, idxB.length, 1); geo.addGroup(idxF.length + idxB.length, idxS.length, 2);
  geo.computeVertexNormals();

  const map = new THREE.Texture(img); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.needsUpdate = true;
  const base = { map, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide, emissiveMap: map };
  const mats = [
    new THREE.MeshStandardMaterial({ ...base, emissive: 0xffffff, emissiveIntensity: 0.22 }),                  // avant : légèrement auto-éclairé pour rester lisible dans le noir
    new THREE.MeshStandardMaterial({ ...base, color: 0x666666, emissive: 0xffffff, emissiveIntensity: 0.08 }), // dos
    new THREE.MeshStandardMaterial({ ...base, color: 0x888888, emissive: 0xffffff, emissiveIntensity: 0.1 }), // tranche
  ];
  const mesh = new THREE.Mesh(geo, mats);
  mesh.castShadow = false;
  const group = new THREE.Group(); group.add(mesh);
  group.userData = { width: W, height: H, depth };
  cache.set(key, { group, width: W, height: H });
  return { group: group.clone(), width: W, height: H };
}
