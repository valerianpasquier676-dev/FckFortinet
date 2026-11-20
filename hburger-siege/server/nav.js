// Grille de navigation multi-étages pour les bots (A* sur cases de 0,7 m)
import { PLAYER } from '../public/shared/defs.js';

const CS = 0.5;

export class Nav {
  constructor(world) {
    this.w = world;
    const Z = world.zone;
    this.x0 = Z.x0 + 0.5; this.z0 = Z.z0 + 0.5;
    this.nx = Math.floor((Z.x1 - Z.x0 - 1) / CS); this.nz = Math.floor((Z.z1 - Z.z0 - 1) / CS);
    this.cells = new Array(this.nx * this.nz); // liste d'étages par case
    this.nodes = []; // {x,y,z,i,j,adj:[]}
    this.build();
  }

  build() {
    const w = this.w;
    this.nodes.length = 0;
    for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) {
      const x = this.x0 + i * CS, z = this.z0 + j * CS;
      const tops = new Set([0]);
      const a = w.grid.get(Math.floor(x / 4) * 4096 + Math.floor(z / 4));
      if (a) for (const b of a) if (b.alive && b.move && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 < 8) tops.add(+b.y1.toFixed(3));
      const list = [];
      for (const y of [...tops].sort((p, q) => p - q)) {
        if (w.collide(x, y + 0.37, z, PLAYER.h - 0.37, 0.3)) continue;
        if (list.length && y - list[list.length - 1].y < 0.05) continue;
        const n = { id: this.nodes.length, x, y, z, i, j, adj: [] };
        this.nodes.push(n); list.push(n);
      }
      this.cells[i * this.nz + j] = list;
    }
    for (const n of this.nodes) {
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = n.i + di, nj = n.j + dj;
        if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.nz) continue;
        for (const m of this.cells[ni * this.nz + nj]) {
          if (Math.abs(m.y - n.y) > 0.62) continue;
          const mx = (n.x + m.x) / 2, mz = (n.z + m.z) / 2, my = Math.max(n.y, m.y);
          if (w.collide(mx, my + 0.37, mz, PLAYER.h - 0.37, 0.3)) continue;
          if (di && dj) { // diagonale : les deux cases latérales doivent exister au même niveau
            const c1 = this.cells[(n.i + di) * this.nz + n.j].some(q => Math.abs(q.y - n.y) <= 0.62);
            const c2 = this.cells[n.i * this.nz + n.j + dj].some(q => Math.abs(q.y - n.y) <= 0.62);
            if (!c1 || !c2) continue;
          }
          n.adj.push(m);
        }
      }
    }
  }

  nearest(x, y, z) {
    const i = Math.round((x - this.x0) / CS), j = Math.round((z - this.z0) / CS);
    let best = null, bd = 1e9;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.nz) continue;
      for (const n of this.cells[ni * this.nz + nj]) {
        const d = (n.x - x) ** 2 + (n.z - z) ** 2 + (n.y - y) ** 2 * 4;
        if (d < bd) { bd = d; best = n; }
      }
    }
    return best;
  }

  // A* : renvoie une liste de points {x,y,z} ou null
  path(sx, sy, sz, gx, gy, gz) {
    const s = this.nearest(sx, sy, sz), g = this.nearest(gx, gy, gz);
    if (!s || !g) return null;
    const open = new MinHeap(); const came = new Map(); const gs = new Map();
    gs.set(s.id, 0); open.push(s, 0);
    let it = 0;
    while (open.size) {
      const cur = open.pop();
      if (cur === g) {
        const out = []; let n = g;
        while (n) { out.push({ x: n.x, y: n.y, z: n.z }); n = came.get(n.id); }
        return out.reverse();
      }
      if (++it > 60000) return null;
      const cg = gs.get(cur.id);
      for (const m of cur.adj) {
        const ng = cg + Math.hypot(m.x - cur.x, m.z - cur.z) + Math.abs(m.y - cur.y) * 0.5;
        if (ng < (gs.get(m.id) ?? 1e9)) {
          gs.set(m.id, ng); came.set(m.id, cur);
          open.push(m, ng + Math.hypot(m.x - g.x, m.z - g.z) + Math.abs(m.y - g.y) * 1.5);
        }
      }
    }
    return null;
  }

  randomNear(x, y, z, r) {
    const out = [];
    const i0 = Math.round((x - this.x0) / CS), j0 = Math.round((z - this.z0) / CS), k = Math.ceil(r / CS);
    for (let i = i0 - k; i <= i0 + k; i++) for (let j = j0 - k; j <= j0 + k; j++) {
      if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
      for (const n of this.cells[i * this.nz + j]) if (Math.abs(n.y - y) < 1 && Math.hypot(n.x - x, n.z - z) <= r) out.push(n);
    }
    return out.length ? out[Math.floor(Math.random() * out.length)] : null;
  }
}

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(v, p) { const a = this.a; a.push([v, p]); let i = a.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (a[q][1] <= a[i][1]) break; [a[q], a[i]] = [a[i], a[q]]; i = q; } }
  pop() { const a = this.a; const top = a[0][0]; const last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < a.length && a[l][1] < a[m][1]) m = l; if (r < a.length && a[r][1] < a[m][1]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
}
