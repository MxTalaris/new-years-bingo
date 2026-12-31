// Screens and navigation. Each screen is { el, update?(view), close?() }.
import { h, ask, toast, share, confetti } from './dom.js';
import { t, cardText, locale, getLang, setLang, getTheme, setTheme, rollLion, LANGS, THEMES } from './prefs.js';
import { paintBackground } from './background.js';
import { board, credit, hat, kind, paper } from './board.js';
import { Ceremony } from './ceremony.js';
import { cleanCode, clean, completedLines, bingoYear, NAME_MAX, TITLE_MAX, TEXT_MAX, COMMENT_MAX } from './game.js';
import { HostRoom, GuestRoom, resumeRoom, savedSession } from './room.js';
import { discover } from './net.js';
import { loadCards, getCard, saveCard, deleteCard, keepBoard, decodeCard, encodeCard, cardLink, NOTE_MAX } from './cards.js';

const root = document.getElementById('app');
const banner = document.getElementById('banner');
let screen = null;
let room = null; // HostRoom or GuestRoom while in a game
let phase = null;
let lastView = null;
const lion = rollLion();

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
const back = () => h('div', { className: 'top' }, h('a', { className: 'back', href: '#' }, t('back')), prefsButton());

function nameField() {
  const input = h('input', { id: 'name', value: savedName(), maxLength: NAME_MAX, autocomplete: 'given-name', required: true, placeholder: t('nameHint') });
  return { input, el: h('div', { className: 'field' }, h('label', { htmlFor: 'name' }, t('yourName')), input) };
}

// --- Theme and language ------------------------------------------------------

function prefsButton(withText = false) {
  const button = h('button', { type: 'button', className: `prefs${withText ? ' with-text' : ''}`, 'aria-label': t('prefs'), onclick: openPrefs }, withText && h('span', {}, t('prefs')));
  button.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>');
  return button;
}

function openPrefs() {
  const choice = (group, value, checked, onPick, ...label) => h('label', { className: `choice ${group}` },
    h('input', { type: 'radio', name: group, value, checked, onchange: () => onPick(value) }), ...label);

  const dialog = h('dialog', { className: 'prefs-dialog' },
    h('h2', {}, t('theme')),
    h('div', { className: 'themes', role: 'radiogroup', 'aria-label': t('theme') }, THEMES.map((id) => choice('theme', id, id === getTheme(), (value) => {
      setTheme(value);
      applyTheme();
    }, h('span', { className: 'swatch', 'data-theme': id, 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('b', {}, t(`theme${id[0].toUpperCase()}${id.slice(1)}`))))),
    h('h2', {}, t('language')),
    h('div', { className: 'langs', role: 'radiogroup', 'aria-label': t('language') }, LANGS.map(([id, name]) => choice('lang', id, id === getLang(), (value) => {
      setLang(value);
      refresh();
      openPrefs();
    }, h('b', { lang: id }, name)))),
    h('button', { className: 'btn primary', onclick: () => { dialog.close(); dialog.remove(); } }, t('doneButton')));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector(`[value="${getLang()}"]`).focus();
}

function applyTheme() {
  paintBackground(getTheme());
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

/** Rebuilds the current screen in the chosen language, keeping what was typed. */
function refresh() {
  const typed = [...root.querySelectorAll('input[id]')].map((el) => [el.id, el.value]);
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  document.title = t('appTitle');
  if (room && lastView) {
    phase = null;
    handlers.view(lastView, true);
  } else if (!room) route();
  typed.forEach(([id, value]) => { const el = document.getElementById(id); if (el) el.value = value; });
}

// --- Home ------------------------------------------------------------------

function homeScreen() {
  const cards = loadCards();
  const list = (title, items) => items.length > 0 && h('section', { className: 'panel' },
    h('h2', {}, title),
    h('ul', { className: 'rows' }, items.map((c) => h('li', {}, h('a', { className: 'row', href: `#my=${c.id}` },
      h('b', {}, c.title || (c.mine ? t('cardOf', c.year) : t('ownersYear', c.owner, c.year))),
      h('span', {}, `${c.title ? `${c.mine ? c.year : `${c.owner}, ${c.year}`}: ` : ''}${t('doneOf24', c.cells.filter((x) => x.doneAt).length)}`))))));

  const theHat = hat();
  theHat.classList.add('peeking');
  theHat.querySelector('.hat-cards').append(...t('sampleCards').map((text, i) => h('div', { className: `mini-card peek-${i}`, style: paper([3, 1, 5][i]) }, text)));
  const title = lion.title(t('appTitle'));
  document.title = title;
  return {
    el: h('div', { className: 'page home' },
      h('div', { className: 'top' }, h('span'), prefsButton(true)),
      h('header', { className: 'hero' }, theHat, h('h1', {}, title), h('p', {}, t('intro', bingoYear()))),
      h('div', { className: 'stack' },
        h('a', { className: 'btn primary', href: '#join' }, t('joinBingo')),
        h('a', { className: 'btn', href: '#host' }, t('hostBingo'))),
      list(t('yourCards'), cards.filter((c) => c.mine)),
      list(t('friendCards'), cards.filter((c) => !c.mine)),
      h('button', { className: 'link', onclick: restorePrompt }, t('restoreLink'))),
  };
}

async function restorePrompt() {
  const input = h('textarea', { rows: 4, 'aria-label': t('backupLink'), placeholder: t('pasteHere') });
  if (await ask({ title: t('restoreTitle'), body: input, actions: [[t('continue'), true, 'primary'], [t('cancel'), null]] })) {
    const card = await decodeCard(input.value);
    if (card) go(`#card=${await encodeCard(card)}`);
    else toast(t('noCardInText'));
  }
}

// --- Host and join ---------------------------------------------------------

function hostScreen() {
  const name = nameField();
  const title = h('input', { id: 'title', maxLength: TITLE_MAX, autocomplete: 'off', placeholder: t('bingoNameHint') });
  return {
    el: h('form', {
      className: 'page',
      onsubmit: (e) => {
        e.preventDefault();
        const value = clean(name.input.value, NAME_MAX);
        if (!value) { name.input.focus(); return; }
        localStorage.setItem('nyb.name', value);
        enter((on) => new HostRoom(on, { name: value, title: title.value }));
      },
    }, back(), h('h1', {}, t('hostBingo')),
    h('p', {}, t('hostIntro')), name.el,
    h('div', { className: 'field' }, h('label', { htmlFor: 'title' }, t('bingoName')), title),
    h('button', { className: 'btn primary' }, t('openRoom'))),
  };
}

function joinScreen(preset = '') {
  const name = nameField();
  const code = h('input', { id: 'code', className: 'code-input', value: cleanCode(preset), maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, placeholder: 'ABCD', oninput: () => { code.value = cleanCode(code.value); } });
  const problem = h('p', { className: 'problem', role: 'alert' });
  const button = h('button', { className: 'btn primary' }, t('join'));
  const found = new Map();
  const nearby = h('div', { className: 'nearby', 'aria-live': 'polite' }, h('p', { className: 'note' }, t('looking')));
  let attempt = null;
  let slow = null;

  const stop = (message) => {
    clearTimeout(slow);
    attempt?.leave(false);
    attempt = null;
    button.disabled = false;
    button.textContent = t('join');
    problem.textContent = message;
  };

  const join = () => {
    if (attempt) return;
    const who = clean(name.input.value, NAME_MAX);
    if (!who) { problem.textContent = t('needName'); name.input.focus(); return; }
    if (code.value.length !== 4) { problem.textContent = t('needCode'); code.focus(); return; }
    localStorage.setItem('nyb.name', who);
    problem.textContent = '';
    button.disabled = true;
    button.textContent = t('joining');
    slow = setTimeout(() => { problem.textContent = t('slowJoin'); }, 15000);
    const mine = new GuestRoom({
      view: (view) => {
        if (attempt === mine) { attempt = null; clearTimeout(slow); enter(() => mine); }
        handlers.view(view);
      },
      status: (s) => {
        if (attempt !== mine) handlers.status(s);
        else if (s === 'missing') stop(t('noRoom', code.value));
      },
      ended: (why) => {
        if (attempt === mine) stop(t(ENDINGS[why] ?? ENDINGS.closed));
        else handlers.ended(why);
      },
    }, code.value, who);
    attempt = mine;
  };

  const stopLooking = discover((hit) => {
    if (found.has(hit.code)) return;
    found.set(hit.code, hit);
    nearby.replaceChildren(h('p', { className: 'note' }, t('onWifi')), ...[...found.values()].map((r) => h('button', {
      type: 'button', className: 'btn', onclick: () => { code.value = r.code; join(); },
    }, t('joinHost', r.host, r.code))));
  });

  return {
    el: h('form', { className: 'page', noValidate: true, onsubmit: (e) => { e.preventDefault(); join(); } },
      back(), h('h1', {}, t('joinBingo')), name.el, nearby,
      h('div', { className: 'field' }, h('label', { htmlFor: 'code' }, t('roomCode')), code), problem, button),
    close: () => { stopLooking(); clearTimeout(slow); attempt?.leave(false); attempt = null; },
  };
}

// --- In a room -------------------------------------------------------------

const ENDINGS = {
  closed: 'endClosed',
  removed: 'endRemoved',
  full: 'endFull',
  invalid: 'endInvalid',
};

let bannerTimer;
const handlers = {
  view(view, quiet = false) {
    if (!room) return;
    lastView = view;
    if (phase !== view.phase && !(phase === 'ceremony' && view.phase === 'done')) {
      show(view.phase === 'lobby' ? lobbyScreen() : view.phase === 'writing' ? writingScreen(view) : ceremonyScreen(quiet));
    }
    phase = view.phase;
    if (view.phase === 'done') {
      const me = view.players.find((p) => p.name === view.me.name);
      try {
        keepBoard(view);
        if (!me.saved) { const r = room; queueMicrotask(() => r.saved()); }
      } catch {
        toast(t('noSave'));
      }
    }
    screen.update(view);
  },
  status(status) {
    clearTimeout(bannerTimer);
    if (status === 'open' || !room) { banner.hidden = true; return; }
    const text = t(room.isHost ? 'offlineHost' : 'reconnecting');
    bannerTimer = setTimeout(() => { banner.textContent = text; banner.hidden = false; }, 2500);
  },
  ended(why) {
    if (phase === 'done') { exitRoom(`#my=${screen.latest.me.boardId}`); return; }
    exitRoom();
    ask({ title: t('leftTitle'), body: t(ENDINGS[why] ?? ENDINGS.closed), actions: [[t('ok'), null, 'primary']] });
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
  lastView = null;
  clearTimeout(bannerTimer);
  banner.hidden = true;
  wakeLock?.release().catch(() => {});
  history.replaceState(null, '', target || location.pathname);
  route();
}

async function leaveRoom() {
  const { isHost } = room;
  const sure = await ask({
    title: t(isHost ? 'closeRoomAsk' : 'leaveRoomAsk'),
    body: t(isHost ? 'closeRoomBody' : 'leaveRoomBody'),
    actions: [[t(isHost ? 'closeRoom' : 'leave'), true, 'danger'], [t('stay'), null]],
  });
  if (sure && room) { room.leave(); exitRoom(); }
}

const leaveButton = () => h('button', { type: 'button', className: 'link', onclick: leaveRoom }, t(room.isHost ? 'closeRoom' : 'leaveRoom'));

const tag = (isHost, isMe) => (isHost || isMe) && h('small', {}, ` (${[isHost && t('tagHost'), isMe && t('tagYou')].filter(Boolean).join(', ')})`);

function playerList(view, { showReady = false } = {}) {
  return h('ul', { className: 'players' }, view.players.map((p, i) => h('li', { style: paper(p.color), className: p.online ? '' : 'offline' },
    h('span', { className: 'who' }, p.name, tag(i === 0, p.name === view.me.name)),
    !p.online ? h('small', {}, t('disconnected')) : showReady && h('small', {}, t(p.ready ? 'isReady' : 'isWriting')),
    room.isHost && i > 0 && h('button', {
      type: 'button', className: 'remove', 'aria-label': t('removeWho', p.name),
      onclick: async () => {
        const sure = await ask({ title: t('removeAsk', p.name), body: t('removeBody'), actions: [[t('remove'), true, 'danger'], [t('cancel'), null]] });
        if (sure && room) room.remove(p.name);
      },
    }, '×'))));
}

const roomTop = (view) => h('div', { className: 'top' }, h('p', { className: 'bingo-title' }, view.title), prefsButton());

function lobbyScreen() {
  const el = h('div', { className: 'page' });
  let invite = null; // built once: the QR code never changes unless the room code does

  const makeInvite = (view) => {
    const url = `${location.origin}${location.pathname}#join=${view.code}`;
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const pic = h('div', { className: 'qr', role: 'img', 'aria-label': t('qrLabel') });
    pic.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
    return {
      code: view.code,
      el: h('section', { className: 'invite' }, h('div', {}, h('p', { className: 'note' }, t('roomCode')), h('p', { className: 'code' }, view.code),
        h('button', { className: 'link', onclick: () => share(t('shareTitle'), url) }, t('shareLink'))), pic),
    };
  };

  return {
    el,
    update(view) {
      if (invite?.code !== view.code) invite = makeInvite(view);
      const step = (by, label, off) => h('button', { className: 'step', 'aria-label': label, disabled: off, onclick: () => room.setPer(view.per + by) }, by > 0 ? '+' : '−');
      const settings = room.isHost
        ? h('section', { className: 'panel' }, h('h2', {}, t('spaces')),
          h('div', { className: 'setting' }, h('span', {}, t('perPlayer')),
            h('div', { className: 'stepper' }, step(-1, t('fewer'), view.per <= 1), h('output', {}, String(view.per)), step(1, t('more'), view.per >= view.max))),
          h('div', { className: 'setting' }, h('span', {}, t('placeholders')), h('output', {}, String(view.placeholders))),
          h('p', { className: 'note' }, view.per === view.max ? t('autoAdjust') : t('upTo', view.max, view.players.length)))
        : h('p', {}, t('guestWait', view.per, view.host));
      el.replaceChildren(
        roomTop(view),
        h('h1', {}, room.isHost ? t('roomOpen') : t('inRoomOf', view.host)),
        invite.el,
        h('section', {}, h('h2', {}, t('players', view.players.length)), playerList(view)),
        settings,
        ...(room.isHost ? [h('button', { className: 'btn primary', onclick: () => room.startWriting() }, t('startWriting'))] : []),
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
  const done = h('button', { className: 'btn primary' }, t('imReady'));
  const keep = () => {
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* only a draft */ }
    const left = cards.filter((c) => !c.surprise && !c.text.trim()).length;
    count.textContent = left ? t('toGo', left) : t('allFilled');
    done.disabled = left > 0;
  };

  const editor = (card, i) => {
    const box = h('fieldset', { className: 'write', style: paper(first.players.find((p) => p.name === first.me.name).color) });
    const draw = () => box.replaceChildren(h('legend', { className: 'sr-only' }, t('activityN', i + 1)), ...(card.surprise
      ? [h('p', { className: 'write-surprise' }, t('hatChooses')),
        h('button', { type: 'button', className: 'link dark', onclick: () => { card.surprise = false; keep(); draw(); } }, t('writeMyself'))]
      : [h('textarea', { rows: 3, maxLength: TEXT_MAX, value: card.text, 'aria-label': t('activityN', i + 1), placeholder: t('activityHint'), oninput: (e) => { card.text = e.target.value; keep(); } }),
        h('input', { maxLength: COMMENT_MAX, value: card.comment, 'aria-label': t('commentN', i + 1), placeholder: t('commentHint'), oninput: (e) => { card.comment = e.target.value; keep(); } }),
        h('button', { type: 'button', className: 'link dark', onclick: () => { card.surprise = true; keep(); draw(); } }, t('surpriseMe'))]));
    draw();
    return box;
  };

  const form = h('form', { className: 'stack wide', onsubmit: (e) => { e.preventDefault(); room.submit(cards); } },
    h('p', {}, t('writeIntro', first.year)),
    cards.map(editor), count, done);
  const status = h('div', { className: 'stack wide' });
  const title = h('h1');
  keep();
  let wasReady = null;

  return {
    el: h('div', { className: 'page' }, roomTop(first), title, form, status),
    update(view) {
      form.hidden = view.me.ready;
      title.textContent = view.me.ready ? t('youreReady') : t('yourActivities', cards.length);
      if (view.me.ready && wasReady === false) scrollTo(0, 0);
      wasReady = view.me.ready;
      const waiting = view.players.filter((p) => !p.ready);
      status.replaceChildren(
        h('section', {}, h('h2', {}, waiting.length ? t('waitingFor', waiting.length) : t('everyoneReady')), playerList(view, { showReady: true })),
        ...(room.isHost ? [h('button', { className: 'btn primary', disabled: waiting.length > 0, onclick: () => room.startCeremony() }, t('startCeremony'))] : []),
        ...(!room.isHost && !waiting.length ? [h('p', {}, t('hostCanStart', view.host))] : []),
        ...(view.me.ready && view.me.quota ? [h('button', { className: 'link', onclick: () => room.reopen() }, t('changeMine'))] : []),
        leaveButton());
    },
  };
}

function ceremonyScreen(quiet) {
  return new Ceremony({
    isHost: room.isHost,
    quiet,
    prefsButton: prefsButton(),
    onAdvance: () => room.advance(),
    onFinish: async (missing) => {
      if (room.isHost && missing.length) {
        const sure = await ask({
          title: t('closeNowAsk'),
          body: t('closeNowBody', missing.map((p) => p.name).join(', ')),
          actions: [[t('waitThem'), null, 'primary'], [t('closeAnyway'), true, 'danger']],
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

/** The bingo's name when it has one, with whose scorecard it is underneath. */
function heading(card) {
  const whose = card.mine ? t('my', card.year) : t('ownersYear', card.owner, card.year);
  return card.title ? h('div', {}, h('h1', {}, card.title), h('p', { className: 'bingo-title' }, whose)) : h('h1', {}, whose);
}

function cardScreen(id) {
  const el = h('div', { className: 'page' });

  const store = (card) => {
    try { saveCard(card); return true; } catch { toast(t('cantSave')); return false; }
  };

  const details = (index) => {
    const card = getCard(id);
    const cell = card.cells[index];
    const note = h('textarea', { id: 'note', rows: 3, maxLength: NOTE_MAX, value: cell.note, placeholder: t('commentsHint') });
    const dialog = h('dialog', { className: `details ${kind(cell)}`, style: paper(cell.color) },
      h('p', { className: 'big-by' }, credit(cell)),
      h('h2', {}, cardText(cell)),
      cell.comment && h('p', { className: 'big-comment' }, cell.comment),
      cell.doneAt > 0 && h('p', { className: 'stamp' }, t('doneOn', new Date(cell.doneAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }))),
      card.mine ? h('div', { className: 'field' }, h('label', { htmlFor: 'note' }, t('yourComments')), note) : cell.note && h('p', {}, cell.note),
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
            if (card.cells.every((c) => c.doneAt)) { confetti(160); toast(t('fullCard')); } else if (after > before) { confetti(); toast(t('bingo')); }
          },
        }, t(cell.doneAt ? 'notDone' : 'madeIt')),
        h('button', { className: 'btn', onclick: () => finish() }, t('close'))));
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
    if (await share(t('backupTitle', card.owner, card.year), await cardLink(card)) && card.mine) { store({ ...card, backedUp: true }); draw(); }
  };

  const remove = async () => {
    const sure = await ask({ title: t('deleteAsk'), body: t('deleteBody'), actions: [[t('delete'), true, 'danger'], [t('keepIt'), null, 'primary']] });
    if (sure) { deleteCard(id); go(''); }
  };

  const draw = () => {
    const card = getCard(id);
    if (!card) return;
    const doneCount = card.cells.filter((c) => c.doneAt).length;
    const lines = completedLines(card.cells).length;
    el.replaceChildren(back(),
      heading(card),
      h('p', {}, `${t('progress', doneCount, lines)} ${card.mine ? t('tapWhenDone') : ''}`),
      board(card.cells, { year: card.year, onPick: details }),
      h('section', { className: 'panel' },
        h('h2', {}, card.mine ? t('keepSafe') : t('keptFor', card.owner)),
        h('p', {}, card.mine
          ? t(card.backedUp ? 'safeAgain' : 'safeNew')
          : t('safeFriend', card.owner)),
        h('button', { className: `btn ${card.mine && !card.backedUp ? 'primary' : ''}`, onclick: backUp }, card.mine ? t('sendBackup') : t('sendBack', card.owner))),
      h('button', { className: 'link', onclick: remove }, t('deleteCard')));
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
    } catch { toast(t('cantSave')); }
  };
  return {
    el: h('div', { className: 'page' }, back(),
      heading({ ...card, mine: false }),
      h('p', {}, t('backupHas', count(card))),
      existing && h('p', { className: 'problem' }, t('alreadyHere', count(existing))),
      board(card.cells, { year: card.year }),
      h('div', { className: 'stack' },
        h('button', { className: 'btn primary', onclick: () => keepAs(true) }, t('restoreMine', card.owner)),
        h('button', { className: 'btn', onclick: () => keepAs(false) }, t('keepFor', card.owner)))),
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
    const hint = h('p', { 'aria-live': 'polite' }, t('reconnectingRoom'));
    const slow = setTimeout(() => { hint.textContent = t('hostSilent'); }, 10000);
    show({
      el: h('div', { className: 'page' }, h('h1', {}, t('backToBingo')), hint, h('button', { className: 'link', onclick: leaveRoom }, t('leaveRoom'))),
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
    toast(t('brokenLink'));
  } else show(homeScreen());
}

document.title = t('appTitle');
applyTheme();
window.addEventListener('hashchange', route);
// PeerJS is loaded with `defer`, which runs before modules, so it is ready here.
route();
