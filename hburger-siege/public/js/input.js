// Entrées : clavier / souris (pointer lock) / tactile
export const isTouch = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && matchMedia('(pointer:coarse)').matches;

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set(); this.dx = 0; this.dy = 0;
    this.fire = false; this.ads = false; this.adsToggle = false;
    this.joy = { x: 0, y: 0 };
    this.locked = false; this.on = {}; this.touchCrouch = false; this.touchJump = false;
    this.enabled = false;
    addEventListener('keydown', (e) => this.kd(e)); addEventListener('keyup', (e) => this.ku(e));
    addEventListener('blur', () => { this.keys.clear(); this.fire = false; this.ads = false; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.on.lock && this.on.lock(this.locked); });
    addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } });
    addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button === 0) this.fire = true; if (e.button === 2) this.ads = true; e.preventDefault(); });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fire = false; if (e.button === 2) this.ads = false; });
    addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); });
    addEventListener('wheel', (e) => { if (this.locked) this.on.act && this.on.act('wheel', e.deltaY > 0 ? 1 : -1); }, { passive: true });
    if (isTouch) this.initTouch();
  }
  lock() { if (isTouch) return; try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  kd(e) {
    if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    if (e.repeat) { if (this.locked && /^(Space|Tab)$/.test(e.code)) e.preventDefault(); return; }
    this.keys.add(e.code);
    if (e.code === 'Tab') { e.preventDefault(); this.on.act && this.on.act('score', 1); }
    if (!this.enabled) return;
    const a = this.on.act; if (!a) return;
    switch (e.code) {
      case 'KeyR': a('reload'); break;
      case 'Digit1': a('slot', 0); break; case 'Digit2': a('slot', 1); break;
      case 'KeyQ': case 'KeyE': a('gad'); break;
      case 'KeyG': a('flash'); break; case 'KeyT': a('smoke'); break;
      case 'KeyF': a('use'); break; case 'KeyB': a('bar'); break; case 'KeyV': a('melee'); break; case 'KeyX': a('drone'); break;
      case 'KeyO': a('loadout'); break;
      case 'Space': if (this.locked) e.preventDefault(); a('space'); break;
    }
    if (/^(Space|ArrowUp|ArrowDown)$/.test(e.code) && this.locked) e.preventDefault();
  }
  ku(e) {
    this.keys.delete(e.code);
    if (e.code === 'Tab') { this.on.act && this.on.act('score', 0); }
    if (e.code === 'KeyF') this.on.act && this.on.act('useUp');
  }
  // axes de déplacement (clavier AZERTY + QWERTY + flèches ; Q/E réservés au pouvoir → Z/S/Q/D en AZERTY via KeyW/KeyA)
  axes() {
    const k = this.keys; let mx = 0, mz = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1; if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1; if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    mx += this.joy.x; mz += -this.joy.y;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    return [mx, mz];
  }
  get jump() { return this.keys.has('Space') || this.touchJump; }
  get crouch() { return this.keys.has('ControlLeft') || this.keys.has('KeyC') || this.touchCrouch; }
  take() { const d = [this.dx, this.dy]; this.dx = this.dy = 0; return d; }

  initTouch() {
    const $ = (id) => document.getElementById(id);
    const joy = $('joy'), knob = $('joy-knob'); let jid = null, jc = null;
    const jm = (t) => { const dx = t.clientX - jc[0], dy = t.clientY - jc[1], l = Math.hypot(dx, dy), m = 50, k = Math.min(1, l / m); this.joy.x = dx / (l || 1) * k; this.joy.y = dy / (l || 1) * k; knob.style.transform = `translate(${this.joy.x * 40}px,${this.joy.y * 40}px)`; };
    joy.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; jid = t.identifier; const r = joy.getBoundingClientRect(); jc = [r.left + r.width / 2, r.top + r.height / 2]; jm(t); e.preventDefault(); }, { passive: false });
    joy.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === jid) jm(t); e.preventDefault(); }, { passive: false });
    const je = (e) => { for (const t of e.changedTouches) if (t.identifier === jid) { jid = null; this.joy.x = this.joy.y = 0; knob.style.transform = ''; } };
    joy.addEventListener('touchend', je); joy.addEventListener('touchcancel', je);
    const lz = $('look-zone'); let lid = null, lp = null;
    lz.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lid = t.identifier; lp = [t.clientX, t.clientY]; e.preventDefault(); }, { passive: false });
    lz.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === lid) { this.dx += (t.clientX - lp[0]) * 1.6; this.dy += (t.clientY - lp[1]) * 1.6; lp = [t.clientX, t.clientY]; } e.preventDefault(); }, { passive: false });
    const le = (e) => { for (const t of e.changedTouches) if (t.identifier === lid) lid = null; };
    lz.addEventListener('touchend', le); lz.addEventListener('touchcancel', le);
    const hold = (id, down, up) => { const el = $(id); el.addEventListener('touchstart', (e) => { down(); e.preventDefault(); }, { passive: false }); const u = (e) => { up && up(); e.preventDefault(); }; el.addEventListener('touchend', u, { passive: false }); el.addEventListener('touchcancel', u, { passive: false }); };
    const act = (...a) => this.on.act && this.on.act(...a);
    hold('tb-fire', () => { this.fire = true; }, () => { this.fire = false; });
    hold('tb-ads', () => { this.adsToggle = !this.adsToggle; this.ads = this.adsToggle; });
    hold('tb-jump', () => { this.touchJump = true; }, () => { this.touchJump = false; });
    hold('tb-crouch', () => { this.touchCrouch = !this.touchCrouch; });
    hold('tb-reload', () => act('reload')); hold('tb-gad', () => act('gad')); hold('tb-flash', () => act('flash')); hold('tb-smoke', () => act('smoke'));
    hold('tb-use', () => act('use'), () => act('useUp')); hold('tb-bar', () => act('bar')); hold('tb-wep', () => act('wheel', 1)); hold('tb-menu', () => act('menu'));
  }
}
