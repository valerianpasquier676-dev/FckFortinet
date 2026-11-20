/* Utilitaires partagés (namespace global LL) */
(function () {
  const LL = (window.LL = window.LL || {});
  LL.W = 1080; LL.H = 1920; LL.HORIZON = 1010;
  LL.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  LL.lerp = (a, b, t) => a + (b - a) * t;
  LL.rnd = (a, b) => a + Math.random() * (b - a);
  LL.pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  LL.ease = (t) => t * t * (3 - 2 * t);
  LL.mix = (c1, c2, t) => [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
  LL.rgb = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a === undefined ? 1 : a) + ')';
  LL.hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  LL.hue = (s) => LL.hash(String(s)) % 360;

  // sprite de halo lumineux mis en cache (couleur CSS, taille px)
  const cache = {};
  LL.glow = (color, size) => {
    const k = color + '|' + size;
    if (cache[k]) return cache[k];
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, color.replace('A', '1')); g.addColorStop(0.25, color.replace('A', '0.55')); g.addColorStop(1, color.replace('A', '0'));
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    return (cache[k] = c);
  };
  LL.q = (() => { const p = new URLSearchParams(location.search); return (k, d) => (p.has(k) ? p.get(k) : d); })();
})();
