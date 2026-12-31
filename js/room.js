// A room as seen from this device. HostRoom and GuestRoom offer the same interface to the screens:
//   onView(view), onStatus(status), submit(cards), reopen(), saved(), leave()
// HostRoom adds the host's controls.
import * as game from './game.js';
import { IDEAS } from './ideas.js';
import { HostLink, GuestLink, announce } from './net.js';

const SESSION = 'nyb.session';
const RESUME_WITHIN = 12 * 60 * 60 * 1000;

const store = (value) => { try { localStorage.setItem(SESSION, JSON.stringify({ ...value, at: Date.now() })); } catch { /* storage full or blocked: the game still works */ } };
const forget = () => localStorage.removeItem(SESSION);

function deviceId() {
  let id = localStorage.getItem('nyb.pid');
  if (!id) localStorage.setItem('nyb.pid', id = game.newId());
  return id;
}

export function savedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION));
    return s && Date.now() - s.at < RESUME_WITHIN ? s : null;
  } catch {
    return null;
  }
}

export function resumeRoom(session, on) {
  return session.role === 'host' ? new HostRoom(on, { room: session.room }) : new GuestRoom(on, session.code, session.name);
}

export class HostRoom {
  isHost = true;

  constructor(on, { name, title, room }) {
    this.on = on;
    this.pid = room ? room.players[0].pid : deviceId();
    this.fresh = !room;
    this.room = room ?? game.createRoom({ code: game.newCode(), pid: this.pid, name, title });
    this.room.players.forEach((p) => { p.online = p.pid === this.pid; });
    this.open();
    this.stopBeacon = announce(() => ({ code: this.room.code, host: this.room.players[0].name }));
    queueMicrotask(() => this.changed());
  }

  open() {
    this.link = new HostLink(this.room.code, {
      online: (ok) => { if (ok) this.fresh = false; this.on.status(ok ? 'open' : 'lost'); },
      // A brand-new room can simply pick another code. A resumed one waits for the broker to release its own.
      taken: () => {
        if (!this.fresh) { this.on.status('lost'); return; }
        this.link.close();
        this.room.code = game.newCode();
        this.open();
        this.changed();
      },
      hello: (msg) => {
        if (typeof msg.pid !== 'string' || !/^\w{10,40}$/.test(msg.pid) || msg.pid === this.pid) return { error: 'invalid' };
        const player = game.addPlayer(this.room, msg.pid, msg.name);
        if (player.error) return player;
        if (this.room.phase === 'done') game.fillBoard(this.room, player.board, IDEAS);
        player.online = true;
        return player.pid;
      },
      joined: () => this.changed(),
      gone: (pid) => {
        const player = game.findPlayer(this.room, pid);
        if (player) player.online = false;
        this.changed();
      },
      message: (pid, msg) => {
        if (msg.t === 'cards') game.submitCards(this.room, pid, msg.cards);
        else if (msg.t === 'reopen') game.reopenCards(this.room, pid);
        else if (msg.t === 'saved') { const p = game.findPlayer(this.room, pid); if (p) p.saved = true; } else if (msg.t === 'leave') {
          // Before the ceremony a player who leaves takes their activities along.
          if (['lobby', 'writing'].includes(this.room.phase)) game.removePlayer(this.room, pid);
          this.link.drop(pid, { t: 'bye' });
        } else return;
        this.changed();
      },
    });
  }

  changed() {
    if (this.over) return;
    store({ role: 'host', room: this.room });
    this.room.players.forEach((p) => {
      const view = game.viewFor(this.room, p.pid);
      if (p.pid === this.pid) this.on.view(view);
      else this.link.send(p.pid, { t: 'view', view });
    });
  }

  submit(cards) { game.submitCards(this.room, this.pid, cards); this.changed(); }
  reopen() { game.reopenCards(this.room, this.pid); this.changed(); }
  saved() { this.room.players[0].saved = true; this.changed(); }

  setPer(n) { game.setPer(this.room, n); this.changed(); }
  startWriting() { game.startWriting(this.room); this.changed(); }
  startCeremony() { game.startCeremony(this.room, IDEAS); this.changed(); }
  advance() { game.advance(this.room, IDEAS); this.changed(); }
  remove(name) { // names are unique within a room
    const player = this.room.players.find((p) => p.name === name);
    if (!player || player.pid === this.pid) return;
    game.removePlayer(this.room, player.pid, true);
    this.link.drop(player.pid, { t: 'refused', reason: 'removed' });
    this.changed();
  }

  leave() {
    this.over = true;
    forget();
    this.stopBeacon();
    this.link.close({ t: 'closed' });
  }
}

export class GuestRoom {
  isHost = false;

  constructor(on, code, name) {
    this.on = on;
    this.link = new GuestLink(code, { pid: deviceId(), name }, {
      status: (status) => on.status(status),
      message: (msg) => {
        if (msg.t === 'view') {
          if (!this.known) { this.known = true; store({ role: 'guest', code, name }); }
          on.view(msg.view);
        } else if (msg.t === 'refused' || msg.t === 'closed') {
          this.leave(false);
          on.ended(msg.t === 'closed' ? 'closed' : msg.reason);
        }
      },
    });
  }

  submit(cards) { this.link.send({ t: 'cards', cards }); }
  reopen() { this.link.send({ t: 'reopen' }); }
  saved() {
    this.link.send({ t: 'saved' });
    forget(); // the scorecard is on this device now, so a reload has no reason to look for the room
  }
  leave(tell = true) {
    forget();
    this.link.close(tell ? { t: 'leave' } : null);
  }
}
