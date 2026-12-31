// The rules of the game. No DOM and no network in here, so it can be tested with `npm test`.

export const CELLS = 24; // 5x5 minus the bonus space in the middle
export const MAX_PLAYERS = 24;
export const TEXT_MAX = 80;
export const COMMENT_MAX = 140;
export const NAME_MAX = 20;
export const TITLE_MAX = 40;
export const COLORS = 6;

const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words

export function randomInt(n) {
  return Math.floor(Math.random() * n);
}

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newCode() {
  return Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
}

export function cleanCode(text) {
  return String(text ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('');
}

export function clean(text, max) {
  return typeof text === 'string' ? [...text.replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim() : '';
}

/** Resolutions are for the year ahead; from July on, that is the next calendar year. */
export function bingoYear(date = new Date()) {
  return date.getFullYear() + (date.getMonth() >= 6 ? 1 : 0);
}

export function maxPer(playerCount) {
  return Math.max(1, Math.floor(CELLS / Math.max(1, playerCount)));
}

export function createRoom({ code, pid, name, title = '', year = bingoYear() }) {
  const room = { code, year, title: clean(title, TITLE_MAX), phase: 'lobby', want: null, players: [], deck: [], drawn: [], total: 0, removed: [] };
  addPlayer(room, pid, name);
  return room;
}

export function perPlayer(room) {
  const max = maxPer(room.players.length);
  return room.want === null ? max : Math.min(room.want, max);
}

export function setPer(room, n) {
  const max = maxPer(room.players.length);
  const value = Math.max(1, Math.min(max, n));
  room.want = value === max ? null : value; // back at the maximum means "automatic" again
}

export function findPlayer(room, pid) {
  return room.players.find((p) => p.pid === pid);
}

/** Adds a player, or returns the existing one when they are reconnecting. */
export function addPlayer(room, pid, rawName) {
  const existing = findPlayer(room, pid);
  if (existing) return existing;
  if (room.removed.includes(pid)) return { error: 'removed' };
  if (room.players.length >= MAX_PLAYERS) return { error: 'full' };

  const base = clean(rawName, NAME_MAX) || '?';
  let name = base;
  for (let i = 2; room.players.some((p) => p.name.toLowerCase() === name.toLowerCase()); i++) name = `${base} ${i}`;

  const used = room.players.reduce((sum, p) => sum + p.quota, 0);
  const usedColors = room.players.map((p) => p.color);
  const color = Array.from({ length: COLORS }, (_, i) => i).find((c) => !usedColors.includes(c)) ?? room.players.length % COLORS;
  const player = { pid, name, color, quota: 0, cards: null, board: null, boardId: newId(), online: true, saved: false };

  // Latecomers write only as many activities as still fit on the scorecard.
  if (room.phase === 'writing') {
    player.quota = Math.min(perPlayer(room), CELLS - used);
    if (player.quota === 0) player.cards = [];
  }
  if (room.phase === 'ceremony' || room.phase === 'done') {
    player.cards = [];
    player.board = Array(CELLS).fill(null);
    const placed = room.phase === 'done' ? room.drawn : room.drawn.slice(0, -1);
    placed.forEach((card) => place(player.board, card));
  }
  room.players.push(player);
  return player;
}

export function removePlayer(room, pid, block = false) {
  room.players = room.players.filter((p) => p.pid !== pid);
  if (block) room.removed.push(pid);
}

export function startWriting(room) {
  if (room.phase !== 'lobby') return;
  const per = perPlayer(room);
  room.players.forEach((p) => { p.quota = per; p.cards = null; });
  room.phase = 'writing';
}

/** cards: [{ text, comment, surprise }]. Returns false when the submission is not acceptable. */
export function submitCards(room, pid, cards) {
  const player = findPlayer(room, pid);
  if (room.phase !== 'writing' || !player || !Array.isArray(cards) || cards.length !== player.quota) return false;
  const cleaned = cards.map((c) => (c?.surprise === true
    ? { surprise: true }
    : { text: clean(c?.text, TEXT_MAX), comment: clean(c?.comment, COMMENT_MAX) }));
  if (cleaned.some((c) => !c.surprise && !c.text)) return false;
  player.cards = cleaned;
  return true;
}

export function reopenCards(room, pid) {
  const player = findPlayer(room, pid);
  if (room.phase === 'writing' && player && player.quota > 0) player.cards = null;
}

export function allReady(room) {
  return room.phase === 'writing' && room.players.length > 0 && room.players.every((p) => p.cards !== null);
}

const key = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Ideas are { pt, en }. Cards made from them keep both, so each player reads them in their own language.
const keysOf = (card) => [card.text, card.en].filter(Boolean).map(key);
const fresh = (ideas, used) => shuffle(ideas.filter((idea) => !used.has(key(idea.pt)) && !used.has(key(idea.en))));
const fromIdea = ({ pt, en }) => ({ text: pt, en, comment: '' });

export function startCeremony(room, ideas) {
  if (!allReady(room)) return false;
  const written = new Set(room.players.flatMap((p) => p.cards.filter((c) => !c.surprise).map((c) => key(c.text))));
  const surprises = fresh(ideas, written);
  const deck = room.players.flatMap((p) => p.cards.map((c) => (c.surprise
    ? { ...fromIdea(surprises.pop()), by: p.name, surprise: true, color: p.color }
    : { text: c.text, comment: c.comment, by: p.name, surprise: false, color: p.color })));
  room.deck = shuffle(deck).map((card, i) => ({ id: i + 1, ...card }));
  room.total = room.deck.length;
  room.drawn = [];
  room.players.forEach((p) => { p.board = Array(CELLS).fill(null); });
  room.phase = 'ceremony';
  return true;
}

function place(board, card) {
  const free = board.flatMap((slot, i) => (slot ? [] : [i]));
  if (free.length) board[free[randomInt(free.length)]] = card;
}

/** The host's one button: place the card on show (if any), then draw the next one or finish. */
export function advance(room, ideas) {
  if (room.phase !== 'ceremony') return;
  const current = room.drawn.at(-1);
  if (current) room.players.forEach((p) => place(p.board, current));
  if (room.deck.length) {
    room.drawn.push(room.deck.pop());
    return;
  }
  room.players.forEach((p) => fillBoard(room, p.board, ideas));
  room.phase = 'done';
}

export function fillBoard(room, board, ideas) {
  const used = new Set(room.drawn.flatMap(keysOf));
  const pool = fresh(ideas, used);
  board.forEach((slot, i) => {
    if (!slot) board[i] = { id: `x${i}`, ...fromIdea(pool.pop()), by: '', surprise: false, color: -1 };
  });
}

/** Everything one player's screen needs, without other players' cards, boards or secret ids. */
export function viewFor(room, pid) {
  const me = findPlayer(room, pid);
  if (!me) return null;
  const per = perPlayer(room);
  const total = room.phase === 'lobby' ? per * room.players.length
    : room.phase === 'writing' ? room.players.reduce((sum, p) => sum + p.quota, 0)
      : room.total;
  return {
    code: room.code,
    year: room.year,
    title: room.title ?? '',
    phase: room.phase,
    host: room.players[0].name,
    me: { name: me.name, quota: me.quota, ready: me.cards !== null, boardId: me.boardId },
    players: room.players.map((p) => ({
      name: p.name, color: p.color, quota: p.quota, ready: p.cards !== null, online: p.online, saved: p.saved,
    })),
    per,
    max: maxPer(room.players.length),
    total,
    placeholders: CELLS - total,
    left: room.deck.length,
    drawnCount: room.drawn.length,
    current: room.phase === 'ceremony' ? room.drawn.at(-1) ?? null : null,
    board: me.board,
  };
}

// --- A finished card -------------------------------------------------------

const LINES = (() => {
  const n = [0, 1, 2, 3, 4];
  return [
    ...n.map((r) => n.map((c) => r * 5 + c)),
    ...n.map((c) => n.map((r) => r * 5 + c)),
    n.map((i) => i * 6),
    n.map((i) => (i + 1) * 4),
  ];
})();

export const toGrid = (i) => (i < 12 ? i : i + 1);

/** Completed lines, as lists of 0-24 grid positions. The bonus space (12) always counts. */
export function completedLines(cells) {
  const done = new Set([12]);
  cells.forEach((c, i) => { if (c.doneAt) done.add(toGrid(i)); });
  return LINES.filter((line) => line.every((i) => done.has(i)));
}
