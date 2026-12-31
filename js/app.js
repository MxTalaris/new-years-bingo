// Screens and navigation. Each screen is { el, update?(view), close?() }.
import { h, ask, toast, share, confetti, plural } from './dom.js';
import { board, credit, hat, paper } from './board.js';
import { Ceremony } from './ceremony.js';
import { cleanCode, clean, completedLines, bingoYear, NAME_MAX, TEXT_MAX, COMMENT_MAX } from './game.js';
import { HostRoom, GuestRoom, resumeRoom, savedSession } from './room.js';
import { discover } from './net.js';
import { loadCards, getCard, saveCard, deleteCard, keepBoard, decodeCard, cardLink, NOTE_MAX } from './cards.js';

const root = document.getElementById('app');
const banner = document.getElementById('banner');
let screen = null;
let room = null; // HostRoom or GuestRoom while in a game
let phase = null;

function show(next) {
  screen?.close?.();
  document.querySelectorAll('dialog').forEach((d) => d.close());
  screen = next;
  root.replaceChildren(next.el);
  scrollTo(0, 0);
}

function go(hash) {
  if (location.hash === hash || (!hash && !location.hash)) route();
  else location.hash = hash;
}

const savedName = () => localStorage.getItem('nyb.name') ?? '';
const back = () => h('a', { className: 'back', href: '#' }, 'Back');

function nameField() {
  const input = h('input', { id: 'name', value: savedName(), maxLength: NAME_MAX, autocomplete: 'given-name', required: true, placeholder: 'What your friends call you' });
  return { input, el: h('div', { className: 'field' }, h('label', { htmlFor: 'name' }, 'Your name'), input) };
}

// --- Home ------------------------------------------------------------------

function homeScreen() {
  const cards = loadCards();
  const list = (title, items) => items.length > 0 && h('section', { className: 'panel' },
    h('h2', {}, title),
    h('ul', { className: 'rows' }, items.map((c) => h('li', {}, h('a', { className: 'row', href: `#my=${c.id}` },
      h('b', {}, c.mine ? `${c.year} scorecard` : `${c.owner}, ${c.year}`),
      h('span', {}, `${c.cells.filter((x) => x.doneAt).length} of 24 done`))))));

  const theHat = hat();
  theHat.querySelector('.hat-cards').append(...['Swim', 'Sing', 'Bake'].map((t, i) => h('div', { className: `mini-card peek-${i}`, style: paper([3, 1, 5][i]) }, t)));
  return {
    el: h('div', { className: 'page home' },
      h('header', { className: 'hero' }, theHat, h('h1', {}, 'New Years Bingo'),
        h('p', {}, `Everyone writes down things to do in ${bingoYear()}. Draw them from the hat together, then tick them off all year.`)),
      h('div', { className: 'stack' },
        h('a', { className: 'btn primary', href: '#join' }, 'Join a bingo'),
        h('a', { className: 'btn', href: '#host' }, 'Host a bingo')),
      list('Your scorecards', cards.filter((c) => c.mine)),
      list('Kept for friends', cards.filter((c) => !c.mine)),
      h('button', { className: 'link', onclick: restorePrompt }, 'Restore a scorecard from a link')),
  };
}

async function restorePrompt() {
  const input = h('textarea', { rows: 4, 'aria-label': 'Backup link', placeholder: 'Paste the backup link here' });
  if (await ask({ title: 'Restore a scorecard', body: input, actions: [['Continue', true, 'primary'], ['Cancel', null]] })) {
    const card = await decodeCard(input.value);
    if (card) show(importScreen(card));
    else toast('There is no scorecard in that text. Copy the whole link and try again.');
  }
}

// --- Host and join ---------------------------------------------------------

function hostScreen() {
  const name = nameField();
  return {
    el: h('form', {
      className: 'page',
      onsubmit: (e) => {
        e.preventDefault();
        const value = clean(name.input.value, NAME_MAX);
        if (!value) { name.input.focus(); return; }
        localStorage.setItem('nyb.name', value);
        enter((on) => new HostRoom(on, { name: value }));
      },
    }, back(), h('h1', {}, 'Host a bingo'),
    h('p', {}, 'You play too. Your phone runs the room, so keep this page open until everyone has their scorecard.'),
    name.el, h('button', { className: 'btn primary' }, 'Open the room')),
  };
}

function joinScreen(preset = '') {
  const name = nameField();
  const code = h('input', { id: 'code', className: 'code-input', value: cleanCode(preset), maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, placeholder: 'ABCD', oninput: () => { code.value = cleanCode(code.value); } });
  const problem = h('p', { className: 'problem', role: 'alert' });
  const button = h('button', { className: 'btn primary' }, 'Join');
  const found = new Map();
  const nearby = h('div', { className: 'nearby', 'aria-live': 'polite' }, h('p', { className: 'note' }, 'Looking for a bingo on your Wi-Fi…'));
  let attempt = null;
  let slow = null;

  const stop = (message) => {
    clearTimeout(slow);
    attempt?.leave(false);
    attempt = null;
    button.disabled = false;
    button.textContent = 'Join';
    problem.textContent = message;
  };

  const join = () => {
    if (attempt) return;
    const who = clean(name.input.value, NAME_MAX);
    if (!who) { problem.textContent = 'Write your name first.'; name.input.focus(); return; }
    if (code.value.length !== 4) { problem.textContent = 'The code has four letters.'; code.focus(); return; }
    localStorage.setItem('nyb.name', who);
    problem.textContent = '';
    button.disabled = true;
    button.textContent = 'Joining…';
    slow = setTimeout(() => { problem.textContent = 'This is taking long. Check that you are on the same Wi-Fi as the host, and that the host has the page open.'; }, 15000);
    const mine = new GuestRoom({
      view: (view) => {
        if (attempt === mine) { attempt = null; clearTimeout(slow); enter(() => mine); }
        handlers.view(view);
      },
      status: (s) => {
        if (attempt !== mine) handlers.status(s);
        else if (s === 'missing') stop(`There is no open room with the code ${code.value}.`);
      },
      ended: (why) => {
        if (attempt === mine) stop(ENDINGS[why] ?? ENDINGS.closed);
        else handlers.ended(why);
      },
    }, code.value, who);
    attempt = mine;
  };

  const stopLooking = discover((hit) => {
    if (found.has(hit.code)) return;
    found.set(hit.code, hit);
    nearby.replaceChildren(h('p', { className: 'note' }, 'On your Wi-Fi'), ...[...found.values()].map((r) => h('button', {
      type: 'button', className: 'btn', onclick: () => { code.value = r.code; join(); },
    }, `Join ${r.host}'s bingo (${r.code})`)));
  });

  return {
    el: h('form', { className: 'page', noValidate: true, onsubmit: (e) => { e.preventDefault(); join(); } },
      back(), h('h1', {}, 'Join a bingo'), name.el, nearby,
      h('div', { className: 'field' }, h('label', { htmlFor: 'code' }, 'Room code'), code), problem, button),
    close: () => { stopLooking(); clearTimeout(slow); attempt?.leave(false); attempt = null; },
  };
}

// --- In a room -------------------------------------------------------------

const ENDINGS = {
  closed: 'The host closed the room.',
  removed: 'The host removed you from this room.',
  full: 'This room is full.',
  invalid: 'This room did not accept you. If you are the host, join from another phone.',
};

let bannerTimer;
const handlers = {
  view(view) {
    if (!room) return;
    if (phase !== view.phase && !(phase === 'ceremony' && view.phase === 'done')) {
      show(view.phase === 'lobby' ? lobbyScreen() : view.phase === 'writing' ? writingScreen(view) : ceremonyScreen());
    }
    phase = view.phase;
    if (view.phase === 'done') {
      const me = view.players.find((p) => p.name === view.me.name);
      try {
        keepBoard(view);
        if (!me.saved) { const r = room; queueMicrotask(() => r.saved()); }
      } catch {
        toast('This browser could not save your scorecard. Take a screenshot!');
      }
    }
    screen.update(view);
  },
  status(status) {
    clearTimeout(bannerTimer);
    if (status === 'open' || !room) { banner.hidden = true; return; }
    const text = room.isHost ? 'Offline: new players can’t join until the connection is back.' : 'Reconnecting to the host…';
    bannerTimer = setTimeout(() => { banner.textContent = text; banner.hidden = false; }, 2500);
  },
  ended(why) {
    if (phase === 'done') { exitRoom(`#my=${screen.latest.me.boardId}`); return; }
    exitRoom();
    ask({ title: 'You left the room', body: ENDINGS[why] ?? ENDINGS.closed, actions: [['OK', null, 'primary']] });
  },
};

let wakeLock = null;
async function stayAwake() {
  if (!room || document.hidden) return;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: the screen may dim */ }
}
document.addEventListener('visibilitychange', stayAwake);

function enter(open) {
  phase = null;
  room = open(handlers);
  history.replaceState(null, '', '#room');
  stayAwake();
}

function exitRoom(target = '') {
  room = null;
  phase = null;
  clearTimeout(bannerTimer);
  banner.hidden = true;
  wakeLock?.release().catch(() => {});
  history.replaceState(null, '', target || location.pathname);
  route();
}

async function leaveRoom() {
  const { isHost } = room;
  const sure = await ask({
    title: isHost ? 'Close the room?' : 'Leave the room?',
    body: isHost ? 'This ends the bingo for everyone.' : 'Anything you wrote here is taken out of the bingo.',
    actions: [[isHost ? 'Close the room' : 'Leave', true, 'danger'], ['Stay', null]],
  });
  if (sure && room) { room.leave(); exitRoom(); }
}

const leaveButton = () => h('button', { type: 'button', className: 'link', onclick: leaveRoom }, room.isHost ? 'Close the room' : 'Leave the room');

const tag = (isHost, isMe) => (isHost || isMe) && h('small', {}, ` (${[isHost && 'host', isMe && 'you'].filter(Boolean).join(', ')})`);

function playerList(view, { showReady = false } = {}) {
  return h('ul', { className: 'players' }, view.players.map((p, i) => h('li', { style: paper(p.color), className: p.online ? '' : 'offline' },
    h('span', { className: 'who' }, p.name, tag(i === 0, p.name === view.me.name)),
    !p.online ? h('small', {}, 'disconnected') : showReady && h('small', {}, p.ready ? 'ready' : 'writing…'),
    room.isHost && i > 0 && h('button', {
      type: 'button', className: 'remove', 'aria-label': `Remove ${p.name}`,
      onclick: async () => {
        const sure = await ask({ title: `Remove ${p.name}?`, body: 'Their activities go too, and they can’t rejoin this room.', actions: [['Remove', true, 'danger'], ['Cancel', null]] });
        if (sure && room) room.remove(p.name);
      },
    }, '×'))));
}

function lobbyScreen() {
  const el = h('div', { className: 'page' });
  let invite = null; // built once: the QR code never changes unless the room code does

  const makeInvite = (view) => {
    const url = `${location.origin}${location.pathname}#join=${view.code}`;
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const pic = h('div', { className: 'qr', role: 'img', 'aria-label': 'QR code to join this room' });
    pic.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
    return {
      code: view.code,
      el: h('section', { className: 'invite' }, h('div', {}, h('p', { className: 'note' }, 'Room code'), h('p', { className: 'code' }, view.code),
        h('button', { className: 'link', onclick: () => share('Join my New Years Bingo', url) }, 'Share the link')), pic),
    };
  };

  return {
    el,
    update(view) {
      if (invite?.code !== view.code) invite = makeInvite(view);
      const step = (by, label, off) => h('button', { className: 'step', 'aria-label': label, disabled: off, onclick: () => room.setPer(view.per + by) }, by > 0 ? '+' : '−');
      const settings = room.isHost
        ? h('section', { className: 'panel' }, h('h2', {}, 'The 24 spaces'),
          h('div', { className: 'setting' }, h('span', {}, 'Activities each player writes'),
            h('div', { className: 'stepper' }, step(-1, 'Fewer activities', view.per <= 1), h('output', {}, String(view.per)), step(1, 'More activities', view.per >= view.max))),
          h('div', { className: 'setting' }, h('span', {}, 'Placeholder activities'), h('output', {}, String(view.placeholders))),
          h('p', { className: 'note' }, view.per === view.max ? 'Adjusts by itself as people join.' : `Up to ${view.max} each with ${plural(view.players.length, 'player')}.`))
        : h('p', {}, `Everyone will write ${plural(view.per, 'activity', 'activities')}. ${view.host} starts when the group is complete.`);
      el.replaceChildren(
        h('h1', {}, room.isHost ? 'Your room is open' : `You’re in ${view.host}’s bingo`),
        invite.el,
        h('section', {}, h('h2', {}, plural(view.players.length, 'player')), playerList(view)),
        settings,
        ...(room.isHost ? [h('button', { className: 'btn primary', onclick: () => room.startWriting() }, 'Start writing')] : []),
        leaveButton());
    },
  };
}

function writingScreen(first) {
  const draftKey = 'nyb.draft';
  let draft;
  try { draft = JSON.parse(localStorage.getItem(draftKey)); } catch { /* start clean */ }
  if (draft?.board !== first.me.boardId || draft.cards?.length !== first.me.quota) {
    draft = { board: first.me.boardId, cards: Array.from({ length: first.me.quota }, () => ({ text: '', comment: '', surprise: false })) };
  }
  const { cards } = draft;
  const count = h('p', { className: 'note' });
  const done = h('button', { className: 'btn primary' }, 'I’m ready');
  const keep = () => {
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* only a draft */ }
    const left = cards.filter((c) => !c.surprise && !c.text.trim()).length;
    count.textContent = left ? `${plural(left, 'card')} to go` : 'All cards are filled in';
    done.disabled = left > 0;
  };

  const editor = (card, i) => {
    const box = h('fieldset', { className: 'write', style: paper(first.players.find((p) => p.name === first.me.name).color) });
    const draw = () => box.replaceChildren(h('legend', { className: 'sr-only' }, `Activity ${i + 1}`), ...(card.surprise
      ? [h('p', { className: 'write-surprise' }, 'The hat will choose this one for you.'),
        h('button', { type: 'button', className: 'link dark', onclick: () => { card.surprise = false; keep(); draw(); } }, 'I’ll write it myself')]
      : [h('textarea', { rows: 3, maxLength: TEXT_MAX, value: card.text, 'aria-label': `Activity ${i + 1}`, placeholder: 'Something you’d like to do', oninput: (e) => { card.text = e.target.value; keep(); } }),
        h('input', { maxLength: COMMENT_MAX, value: card.comment, 'aria-label': `Comment for activity ${i + 1}`, placeholder: 'Add a comment (optional)', oninput: (e) => { card.comment = e.target.value; keep(); } }),
        h('button', { type: 'button', className: 'link dark', onclick: () => { card.surprise = true; keep(); draw(); } }, 'Surprise me!')]));
    draw();
    return box;
  };

  const form = h('form', { className: 'stack wide', onsubmit: (e) => { e.preventDefault(); room.submit(cards); } },
    h('p', {}, `Write reasonable things to do in ${first.year}. Everyone gets them on their scorecard, so pick things your friends can do too.`),
    cards.map(editor), count, done);
  const status = h('div', { className: 'stack wide' });
  const title = h('h1');
  keep();
  let wasReady = null;

  return {
    el: h('div', { className: 'page' }, title, form, status),
    update(view) {
      form.hidden = view.me.ready;
      title.textContent = view.me.ready ? 'You’re ready' : `Your ${plural(cards.length, 'activity', 'activities')}`;
      if (view.me.ready && wasReady === false) scrollTo(0, 0);
      wasReady = view.me.ready;
      const waiting = view.players.filter((p) => !p.ready);
      status.replaceChildren(
        h('section', {}, h('h2', {}, waiting.length ? `Waiting for ${plural(waiting.length, 'player')}` : 'Everyone is ready'), playerList(view, { showReady: true })),
        ...(room.isHost ? [h('button', { className: 'btn primary', disabled: waiting.length > 0, onclick: () => room.startCeremony() }, 'Start ceremony')] : []),
        ...(!room.isHost && !waiting.length ? [h('p', {}, `${view.host} can start the ceremony now.`)] : []),
        ...(view.me.ready && view.me.quota ? [h('button', { className: 'link', onclick: () => room.reopen() }, 'Change my activities')] : []),
        leaveButton());
    },
  };
}

function ceremonyScreen() {
  return new Ceremony({
    isHost: room.isHost,
    onAdvance: () => room.advance(),
    onFinish: async (missing) => {
      if (room.isHost && missing.length) {
        const sure = await ask({
          title: 'Close the room now?',
          body: `${missing.map((p) => p.name).join(', ')} did not receive a scorecard yet, and can’t get it once you leave.`,
          actions: [['Wait for them', null, 'primary'], ['Close anyway', true, 'danger']],
        });
        if (!sure || !room) return;
      }
      const id = screen.latest.me.boardId;
      room.leave();
      exitRoom(`#my=${id}`);
    },
  });
}

// --- A finished scorecard ----------------------------------------------------

function cardScreen(id) {
  const el = h('div', { className: 'page' });

  const store = (card) => {
    try { saveCard(card); return true; } catch { toast('This browser could not save the change.'); return false; }
  };

  const details = (index) => {
    const card = getCard(id);
    const cell = card.cells[index];
    const note = h('textarea', { id: 'note', rows: 3, maxLength: NOTE_MAX, value: cell.note, placeholder: 'When, where, with whom?' });
    const dialog = h('dialog', { className: 'details', style: paper(cell.color) },
      h('p', { className: 'big-by' }, credit(cell)),
      h('h2', {}, cell.text),
      cell.comment && h('p', { className: 'big-comment' }, cell.comment),
      cell.doneAt > 0 && h('p', { className: 'stamp' }, `Done on ${new Date(cell.doneAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`),
      card.mine ? h('div', { className: 'field' }, h('label', { htmlFor: 'note' }, 'Your comments'), note) : cell.note && h('p', {}, cell.note),
      h('div', { className: 'stack' },
        card.mine && h('button', {
          className: `btn ${cell.doneAt ? '' : 'ink'}`,
          onclick: () => {
            const before = completedLines(card.cells).length;
            cell.doneAt = cell.doneAt ? 0 : Date.now();
            cell.note = note.value;
            if (!store(card)) return;
            finish();
            const after = completedLines(card.cells).length;
            if (card.cells.every((c) => c.doneAt)) { confetti(160); toast('A full scorecard. What a year!'); } else if (after > before) { confetti(); toast('Bingo!'); }
          },
        }, cell.doneAt ? 'Not done after all' : 'I’ve made it!'),
        h('button', { className: 'btn', onclick: () => finish() }, 'Close')));
    dialog.addEventListener('click', (e) => { if (e.target === dialog) finish(); });
    // Also runs on the browser's own "close" (Escape, back gesture), which arrives a little later than our buttons.
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (card.mine && note.value !== cell.note) { cell.note = note.value; store(card); }
      dialog.remove();
      draw();
    };
    dialog.addEventListener('close', finish);
    document.body.append(dialog);
    dialog.showModal();
  };

  const backUp = async () => {
    const card = getCard(id);
    if (await share(`${card.owner}’s ${card.year} bingo scorecard`, await cardLink(card)) && card.mine) { store({ ...card, backedUp: true }); draw(); }
  };

  const remove = async () => {
    const sure = await ask({ title: 'Delete this scorecard?', body: 'It is only stored on this device. Without a backup link it can’t be recovered.', actions: [['Delete', true, 'danger'], ['Keep it', null, 'primary']] });
    if (sure) { deleteCard(id); go(''); }
  };

  const draw = () => {
    const card = getCard(id);
    if (!card) return;
    const doneCount = card.cells.filter((c) => c.doneAt).length;
    const lines = completedLines(card.cells).length;
    el.replaceChildren(back(),
      h('h1', {}, card.mine ? `My ${card.year}` : `${card.owner}’s ${card.year}`),
      h('p', {}, `${doneCount} of 24 done${lines ? `, ${plural(lines, 'bingo')}` : ''}. ${card.mine ? 'Tap an activity when you’ve done it.' : ''}`),
      board(card.cells, { year: card.year, onPick: details }),
      h('section', { className: 'panel' },
        h('h2', {}, card.mine ? 'Keep it safe' : `Kept for ${card.owner}`),
        h('p', {}, card.mine
          ? `${card.backedUp ? 'You have shared a backup. Send a new one now and then to include your progress.' : 'Your scorecard lives only in this browser, and phones sometimes clear that.'} Send a friend the backup link: opening it brings everything back.`
          : `If ${card.owner} loses their scorecard, send this back to them.`),
        h('button', { className: `btn ${card.mine && !card.backedUp ? 'primary' : ''}`, onclick: backUp }, card.mine ? 'Send a backup to a friend' : `Send it back to ${card.owner}`)),
      h('button', { className: 'link', onclick: remove }, 'Delete this scorecard'));
  };
  draw();
  return { el };
}

function importScreen(card) {
  const existing = getCard(card.id);
  const count = (c) => c.cells.filter((x) => x.doneAt).length;
  const keepAs = (mine) => {
    try {
      saveCard({ ...card, mine, backedUp: false });
      history.replaceState(null, '', location.pathname);
      go(`#my=${card.id}`);
    } catch { toast('This browser could not save the scorecard.'); }
  };
  return {
    el: h('div', { className: 'page' }, back(),
      h('h1', {}, `${card.owner}’s ${card.year}`),
      h('p', {}, `This backup has ${count(card)} of 24 activities done.`),
      existing && h('p', { className: 'problem' }, `You already have this scorecard here, with ${count(existing)} done. Saving replaces it with the backup.`),
      board(card.cells, { year: card.year }),
      h('div', { className: 'stack' },
        h('button', { className: 'btn primary', onclick: () => keepAs(true) }, `I’m ${card.owner}: restore it`),
        h('button', { className: 'btn', onclick: () => keepAs(false) }, `Keep it safe for ${card.owner}`))),
  };
}

// --- Navigation --------------------------------------------------------------

async function route() {
  if (room) { // the phone's back button must not drop anyone out of the game
    if (location.hash !== '#room') history.replaceState(null, '', '#room');
    return;
  }
  const [name, value = ''] = location.hash.slice(1).split('=');
  const session = savedSession();
  const joiningOther = name === 'join' && value && cleanCode(value) !== (session?.code ?? session?.room?.code);
  if (session && !joiningOther && !['card', 'my'].includes(name)) {
    const hint = h('p', { 'aria-live': 'polite' }, 'Reconnecting to the room.');
    const slow = setTimeout(() => { hint.textContent = 'The host is not answering. Ask them to open the page again, or leave the room if the bingo is over.'; }, 10000);
    show({
      el: h('div', { className: 'page' }, h('h1', {}, 'Back to the bingo…'), hint, h('button', { className: 'link', onclick: leaveRoom }, 'Leave the room')),
      close: () => clearTimeout(slow),
    });
    enter((on) => resumeRoom(session, on));
    return;
  }
  if (name === 'host') show(hostScreen());
  else if (name === 'join') show(joinScreen(value));
  else if (name === 'my' && getCard(value)) show(cardScreen(value));
  else if (name === 'card') {
    const card = await decodeCard(location.hash);
    if (card) { show(importScreen(card)); return; }
    show(homeScreen());
    toast('That backup link is incomplete. Ask your friend to send it again.');
  } else show(homeScreen());
}

window.addEventListener('hashchange', route);
// PeerJS is loaded with `defer`, which runs before modules, so it is ready here.
route();
