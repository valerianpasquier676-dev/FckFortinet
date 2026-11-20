// Chat vocal de PROXIMITÉ (comme REPO) : WebRTC en maillage, signalisation passée par le serveur de jeu.
//  - volume selon la distance, voix étouffée à travers les murs, panoramique 3D
//  - les morts s'entendent entre eux (et entendent les vivants), les vivants n'entendent pas les morts
//  - le niveau du micro est mesuré : crier attire les ennemis (option de l'hôte)
const MAX_DIST = 26;

export class Voice {
  constructor({ send, sfx, hasLOS }) {
    this.send = send; this.sfx = sfx; this.hasLOS = hasLOS;
    this.peers = new Map();       // id -> { pc, graph, pendingIce, initiator, remote }
    this.stream = null; this.myId = null;
    this.status = 'off';          // off | ok | denied | insecure | unsupported
    this.micOn = true; this.speaking = false;
    this._buf = null;
  }

  async init() {
    if (!window.isSecureContext) { this.status = 'insecure'; return this.status; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this.status = 'unsupported'; return this.status; }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      this.status = 'ok';
      const c = this.sfx.ctx;
      if (c) {
        const src = c.createMediaStreamSource(this.stream);
        this.analyser = c.createAnalyser(); this.analyser.fftSize = 1024; src.connect(this.analyser);
        this._buf = new Float32Array(this.analyser.fftSize);
      }
    } catch (e) { this.status = 'denied'; }
    return this.status;
  }

  setMic(on) { this.micOn = on; if (this.stream) this.stream.getAudioTracks().forEach(t => t.enabled = on); }

  /** niveau 0..1 du micro (RMS) */
  level() {
    if (!this.analyser || !this.micOn) return 0;
    this.analyser.getFloatTimeDomainData(this._buf);
    let s = 0; for (let i = 0; i < this._buf.length; i++) s += this._buf[i] * this._buf[i];
    return Math.min(1, Math.sqrt(s / this._buf.length) * 6);
  }

  // ---------------------------------------------------------- connexions
  sync(roster, myId) {
    this.myId = myId;
    const ids = new Set(roster.map(p => p.id).filter(id => id !== myId));
    for (const id of ids) if (!this.peers.has(id)) this.connect(id);
    for (const id of [...this.peers.keys()]) if (!ids.has(id)) this.drop(id);
  }

  connect(id) {
    const initiator = this.myId > id;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const peer = { pc, graph: null, pendingIce: [], initiator, remote: false };
    this.peers.set(id, peer);
    if (this.stream) this.stream.getAudioTracks().forEach(t => pc.addTrack(t, this.stream));
    else pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ t: 'rtc', to: id, data: { ice: e.candidate } }); };
    pc.ontrack = (e) => this.attach(id, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { /* le serveur nous resynchronisera */ } };
    if (initiator) {
      pc.onnegotiationneeded = async () => {
        try { await pc.setLocalDescription(await pc.createOffer()); this.send({ t: 'rtc', to: id, data: { sdp: pc.localDescription } }); } catch (e) { console.warn('offer', e); }
      };
    }
  }

  async onSignal(from, data) {
    let peer = this.peers.get(from);
    if (!peer) { this.connect(from); peer = this.peers.get(from); }
    const pc = peer.pc;
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp); peer.remote = true;
        for (const c of peer.pendingIce) await pc.addIceCandidate(c).catch(() => {});
        peer.pendingIce = [];
        if (data.sdp.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          this.send({ t: 'rtc', to: from, data: { sdp: pc.localDescription } });
        }
      } else if (data.ice) {
        if (peer.remote) await pc.addIceCandidate(data.ice).catch(() => {}); else peer.pendingIce.push(data.ice);
      }
    } catch (e) { console.warn('rtc', e); }
  }

  attach(id, stream) {
    const peer = this.peers.get(id); const c = this.sfx.ctx; if (!peer || !c || peer.graph) return;
    // Chrome ne diffuse un flux WebRTC dans WebAudio que s'il est aussi attaché à un élément média
    const el = new Audio(); el.srcObject = stream; el.muted = true; el.play().catch(() => {});
    const src = c.createMediaStreamSource(stream);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 12000;
    const gain = c.createGain(); gain.gain.value = 0;
    const pan = c.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'linear'; pan.refDistance = 2; pan.maxDistance = MAX_DIST; pan.rolloffFactor = 1;
    src.connect(hp); hp.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(c.destination);
    peer.graph = { el, src, lp, gain, pan };
  }

  drop(id) {
    const p = this.peers.get(id); if (!p) return;
    try { p.pc.close(); } catch {}
    if (p.graph) { try { p.graph.gain.disconnect(); p.graph.pan.disconnect(); p.graph.el.srcObject = null; } catch {} }
    this.peers.delete(id);
  }

  dropAll() { for (const id of [...this.peers.keys()]) this.drop(id); }

  /** appelée à chaque frame : positions des voix selon les avatars */
  update(listener, listenerAlive, playersState) {
    const c = this.sfx.ctx; if (!c) return;
    const t = c.currentTime;
    for (const [id, peer] of this.peers) {
      const g = peer.graph; if (!g) continue;
      const st = playersState.get(id);
      let vol = 0, global = false, muffled = false;
      if (st) {
        if (listenerAlive) {
          if (st.alive) { const d = Math.hypot(st.x - listener.x, st.z - listener.z); vol = d < MAX_DIST ? 1 : 0; muffled = !this.hasLOS(listener.x, listener.z, st.x, st.z); }
        } else if (st.alive) { const d = Math.hypot(st.x - listener.x, st.z - listener.z); vol = d < MAX_DIST ? 0.9 : 0; muffled = !this.hasLOS(listener.x, listener.z, st.x, st.z); }
        else { vol = 0.9; global = true; }                  // fantômes : voix globale
      }
      g.gain.gain.setTargetAtTime(vol, t, 0.08);
      g.lp.frequency.setTargetAtTime(muffled ? 650 : 12000, t, 0.1);
      const px = st && !global ? st.x : listener.x, pz = st && !global ? st.z : listener.z;
      if (g.pan.positionX) { g.pan.positionX.value = px; g.pan.positionY.value = 1.6; g.pan.positionZ.value = pz; } else g.pan.setPosition(px, 1.6, pz);
    }
  }
}
