// Phone-to-phone connections (WebRTC). The host's browser is the server.
// The free PeerJS broker only introduces the phones to each other; game data never goes through it.

const roomPeerId = (code) => `nybingo-room-${code}`;
const PING_EVERY = 4000;
const SILENT_AFTER = 14000;
const DIAL_FOR = 7000; // a handshake that takes longer is usually stuck; trying again is quicker

const send = (conn, msg) => { if (conn?.open) conn.send(JSON.stringify(msg)); };
const parse = (data) => { try { return JSON.parse(data) ?? {}; } catch { return {}; } };

/**
 * Host side.
 * on.hello(msg) returns the player id to accept, or { error }.
 * on.message(pid, msg), on.gone(pid), on.online(bool), on.taken() when the room code is in use.
 */
export class HostLink {
  constructor(code, on) {
    this.code = code;
    this.on = on;
    this.conns = new Map(); // pid -> { conn, seen }
    this.start();
    this.timer = setInterval(() => this.sweep(), PING_EVERY);
    this.wake = () => { if (!document.hidden) this.reconnect(); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
  }

  start() {
    if (this.closed) return;
    const peer = new window.Peer(roomPeerId(this.code), { debug: 0 });
    this.peer = peer;
    peer.on('open', () => { this.opened = true; this.on.online(true); });
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => { this.on.online(false); this.retrySoon(); });
    peer.on('close', () => this.retrySoon());
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') this.on.taken();
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id'].includes(err.type)) this.retrySoon();
    });
  }

  retrySoon() {
    if (this.closed) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.reconnect(), 3000);
  }

  // Losing the broker does not drop connected players, so only rebuild the peer when there is no choice.
  reconnect() {
    if (this.closed || (this.peer.open && !this.peer.disconnected && !this.peer.destroyed)) return;
    if (!this.peer.destroyed && this.opened) {
      if (this.peer.disconnected) this.peer.reconnect();
      return;
    }
    if (!this.peer.destroyed && !this.peer.disconnected) return; // still connecting
    const old = this.peer;
    this.opened = false;
    this.start();
    if (!old.destroyed) old.destroy();
  }

  accept(conn) {
    let pid = null;
    conn.on('data', (data) => {
      const msg = parse(data);
      if (msg.t === 'hello' && !pid) {
        const result = this.on.hello(msg);
        if (typeof result !== 'string') {
          send(conn, { t: 'refused', reason: result.error });
          setTimeout(() => conn.close(), 1000);
          return;
        }
        pid = result;
        const old = this.conns.get(pid);
        this.conns.set(pid, { conn, seen: Date.now() });
        old?.conn.close();
        this.on.joined(pid);
        return;
      }
      const entry = this.conns.get(pid);
      if (entry?.conn !== conn) return;
      entry.seen = Date.now();
      if (msg.t === 'ping') send(conn, { t: 'pong' });
      else this.on.message(pid, msg);
    });
    const gone = () => { if (pid && this.conns.get(pid)?.conn === conn) { this.conns.delete(pid); this.on.gone(pid); } };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  sweep() {
    for (const [pid, { conn, seen }] of this.conns) {
      if (Date.now() - seen < SILENT_AFTER) continue;
      this.conns.delete(pid);
      conn.close();
      this.on.gone(pid);
    }
  }

  send(pid, msg) { send(this.conns.get(pid)?.conn, msg); }

  drop(pid, msg) {
    const entry = this.conns.get(pid);
    if (!entry) return;
    this.conns.delete(pid);
    send(entry.conn, msg);
    setTimeout(() => entry.conn.close(), 1000);
  }

  close(msg) {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    for (const pid of [...this.conns.keys()]) this.drop(pid, msg);
    setTimeout(() => this.peer.destroy(), 1200);
  }
}

/**
 * Player side: keeps trying until closed, because phones drop connections whenever the screen locks.
 * on.message(msg), on.status('connecting' | 'open' | 'missing' | 'lost')
 */
export class GuestLink {
  constructor(code, hello, on) {
    this.code = code;
    this.hello = hello;
    this.on = on;
    this.seen = Date.now();
    queueMicrotask(() => this.connect()); // never call back before the caller has this object
    this.timer = setInterval(() => this.check(), PING_EVERY);
    this.wake = () => { if (!document.hidden && Date.now() - this.seen > PING_EVERY * 1.5) this.again(0); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
  }

  connect() {
    if (this.closed) return;
    this.on.status('connecting');
    this.seen = Date.now();
    const peer = new window.Peer({ debug: 0 });
    this.peer = peer;
    const current = () => this.peer === peer && !this.closed;
    peer.on('open', () => {
      if (!current() || this.conn) return;
      const conn = peer.connect(roomPeerId(this.code), { reliable: true });
      this.conn = conn;
      conn.on('open', () => {
        if (!current()) return;
        this.seen = Date.now();
        send(conn, { t: 'hello', ...this.hello });
        this.on.status('open');
      });
      conn.on('data', (data) => {
        if (!current()) return;
        this.seen = Date.now();
        const msg = parse(data);
        if (msg.t !== 'pong') this.on.message(msg);
      });
      conn.on('close', () => { if (current()) { this.on.status('lost'); this.again(1500); } });
    });
    peer.on('error', (err) => {
      if (!current() || this.conn?.open) return; // losing only the broker is harmless once connected
      this.on.status(err.type === 'peer-unavailable' ? 'missing' : 'lost');
      this.again(2500);
    });
  }

  again(delay) {
    if (this.closed) return;
    clearTimeout(this.retry);
    this.teardown();
    this.retry = setTimeout(() => this.connect(), delay);
    this.seen = Date.now() + delay;
  }

  check() {
    const limit = this.conn?.open ? SILENT_AFTER : DIAL_FOR;
    if (Date.now() - this.seen > limit) { this.on.status('lost'); this.again(0); } else send(this.conn, { t: 'ping' });
  }

  send(msg) { send(this.conn, msg); }

  teardown() {
    const old = this.peer;
    this.peer = null;
    this.conn = null;
    old?.destroy();
  }

  close(msg) {
    if (msg) this.send(msg);
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    setTimeout(() => this.teardown(), msg ? 500 : 0);
  }
}

// --- Same Wi-Fi ------------------------------------------------------------
// Web pages may not scan the local network. Phones on one Wi-Fi do share a public address though,
// so the host leaves a "beacon" under a hash of that address, and joining phones look there.

const SLOTS = [0, 1, 2]; // a few, in case of leftovers or several rooms on one network

async function publicAddress() {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] });
  try {
    return await new Promise((resolve) => {
      let v6 = null;
      const finish = () => resolve(v6);
      setTimeout(finish, 5000);
      pc.onicecandidate = ({ candidate }) => {
        if (!candidate) return finish();
        const parts = candidate.candidate.split(' ');
        if (parts[7] !== 'srflx') return undefined;
        if (!parts[4].includes(':')) return resolve(parts[4]);
        v6 = parts[4].split(':').slice(0, 4).join(':'); // the part shared by the whole network
        return undefined;
      };
      pc.createDataChannel('x');
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(finish);
    });
  } finally {
    pc.close();
  }
}

async function beaconIds() {
  const address = await publicAddress();
  if (!address) return [];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`new-years-bingo ${address}`));
  const hex = Array.from(new Uint8Array(hash).slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join('');
  return SLOTS.map((slot) => `nybingo-wifi-${hex}-${slot}`);
}

/** Announces a room to phones on the same Wi-Fi. info() is asked again for every phone. Returns stop(). */
export function announce(info) {
  let stopped = false;
  let peer = null;
  let timer = null;

  const claim = (ids, slot) => {
    if (stopped || slot >= ids.length) return;
    const mine = new window.Peer(ids[slot], { debug: 0 });
    peer = mine;
    mine.on('connection', (conn) => conn.on('open', () => {
      send(conn, { t: 'room', ...info() });
      setTimeout(() => conn.close(), 4000);
    }));
    mine.on('error', (err) => { if (err.type === 'unavailable-id') claim(ids, slot + 1); });
    mine.on('disconnected', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!stopped && peer === mine && !mine.destroyed && mine.disconnected) mine.reconnect(); }, 5000);
    });
  };
  beaconIds().then((ids) => claim(ids, 0)).catch(() => {});

  return () => { stopped = true; clearTimeout(timer); peer?.destroy(); };
}

/** Looks for rooms on the same Wi-Fi until stopped. onFound({ code, host }) may fire repeatedly. */
export function discover(onFound) {
  let stopped = false;
  let peer = null;
  let timer = null;

  beaconIds().then((ids) => {
    if (stopped || !ids.length) return;
    const look = () => {
      if (stopped || !peer.open) return;
      ids.forEach((id) => {
        const conn = peer.connect(id, { reliable: true });
        conn?.on('data', (data) => {
          const msg = parse(data);
          if (!stopped && msg.t === 'room' && /^[A-Z]{4}$/.test(msg.code)) onFound({ code: msg.code, host: String(msg.host).slice(0, 24) });
          conn.close();
        });
        setTimeout(() => conn?.close(), 7000);
      });
    };
    peer = new window.Peer({ debug: 0 });
    peer.on('open', () => { look(); timer = setInterval(look, 8000); });
    peer.on('error', () => {}); // an empty slot reports "peer-unavailable", which is the normal case
  }).catch(() => {});

  return () => { stopped = true; clearInterval(timer); peer?.destroy(); };
}
