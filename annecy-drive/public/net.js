// Annecy Drive - client réseau (WebSocket) : connexion, envoi de l'état, réception des instantanés.
export class Net {
  constructor() { this.ws = null; this.connected = false; this.handlers = {}; this.id = 0; this.name = ''; this.ping = 0; this._pingT = 0; }
  on(type, fn) { this.handlers[type] = fn; return this; }
  connect(name, car, timeout = 4000) {
    return new Promise((resolve, reject) => {
      let done = false;
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      this.ws = ws;
      const to = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch {} reject(new Error('délai dépassé')); } }, timeout);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, car }));
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome' && !done) { done = true; clearTimeout(to); this.connected = true; this.id = m.id; this.name = m.name; resolve(m); }
        if (m.t === 'pong') { this.ping = Math.round(performance.now() - m.c); return; }
        const h = this.handlers[m.t]; if (h) h(m);
      };
      ws.onerror = () => { if (!done) { done = true; clearTimeout(to); reject(new Error('connexion impossible')); } };
      ws.onclose = () => { const was = this.connected; this.connected = false; if (!done) { done = true; clearTimeout(to); reject(new Error('connexion fermée')); } else if (was && this.handlers.close) this.handlers.close(); };
    });
  }
  send(o) { if (this.connected && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  tickPing() { const n = performance.now(); if (n - this._pingT > 2000) { this._pingT = n; this.send({ t: 'ping', c: n }); } }
}
