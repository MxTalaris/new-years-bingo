// Finished bingo cards: saved on this device, and packed into links as backups.
import { CELLS, COLORS, NAME_MAX, TEXT_MAX, COMMENT_MAX, TITLE_MAX, clean } from './game.js';
import { IDEAS } from './ideas.js';

export const NOTE_MAX = 300;
const STORE = 'nyb.cards';

/** The first version saved placeholder cards in English only; those get their Portuguese text back here. */
function bothLanguages(text, en, isPlaceholder) {
  const idea = !en && isPlaceholder && IDEAS.find((i) => i.en === text);
  return idea ? { text: idea.pt, en: idea.en } : { text, en };
}

/** Returns a well-formed card, or null. Everything read from a link or storage goes through here. */
function normalize(raw) {
  if (!raw || typeof raw.id !== 'string' || !/^\w{1,40}$/.test(raw.id) || !Array.isArray(raw.cells) || raw.cells.length !== CELLS) return null;
  const cells = raw.cells.map((c) => ({
    ...bothLanguages(clean(c?.text, TEXT_MAX), clean(c?.en, TEXT_MAX), !c?.by || c.surprise),
    comment: clean(c?.comment, COMMENT_MAX),
    by: clean(c?.by, NAME_MAX + 4),
    color: Number.isInteger(c?.color) && c.color >= 0 && c.color < COLORS ? c.color : -1,
    surprise: Boolean(c?.surprise),
    doneAt: Number.isFinite(c?.doneAt) && c.doneAt > 0 && c.doneAt < 8.64e15 ? c.doneAt : 0,
    note: typeof c?.note === 'string' ? c.note.slice(0, NOTE_MAX) : '',
  }));
  if (cells.some((c) => !c.text)) return null;
  return {
    id: raw.id,
    year: Number.isInteger(raw.year) ? raw.year : new Date().getFullYear(),
    owner: clean(raw.owner, NAME_MAX + 4) || '?',
    title: clean(raw.title, TITLE_MAX),
    cells,
  };
}

// --- Storage ---------------------------------------------------------------
// A stored card is a normalized card plus { mine, backedUp }.

export function loadCards() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE)) ?? [];
    return list.flatMap((raw) => {
      const card = normalize(raw);
      return card ? [{ ...card, mine: raw.mine === true, backedUp: raw.backedUp === true }] : [];
    });
  } catch {
    return [];
  }
}

export const getCard = (id) => loadCards().find((c) => c.id === id);

/** Throws when the browser refuses to store it, so callers can tell the player. */
export function saveCard(card) {
  const list = loadCards().filter((c) => c.id !== card.id);
  localStorage.setItem(STORE, JSON.stringify([card, ...list]));
  navigator.storage?.persist?.().catch(() => {});
}

export function deleteCard(id) {
  localStorage.setItem(STORE, JSON.stringify(loadCards().filter((c) => c.id !== id)));
}

/** Stores the board from a finished ceremony, without touching one that is already in use. */
export function keepBoard(view) {
  if (getCard(view.me.boardId)) return;
  const card = normalize({ id: view.me.boardId, year: view.year, owner: view.me.name, title: view.title, cells: view.board });
  if (!card) throw new Error('The card is incomplete');
  saveCard({ ...card, mine: true, backedUp: false });
}

// --- Links -----------------------------------------------------------------
// "z" + deflated JSON where the browser can compress, "j" + plain JSON where it can't.

const toB64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromB64 = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeCard(card) {
  const rows = card.cells.map((c) => [c.text, c.comment, c.by, c.color, c.surprise ? 1 : 0, c.doneAt, c.note, c.en]);
  const bytes = new TextEncoder().encode(JSON.stringify([card.id, card.year, card.owner, rows, card.title]));
  try {
    return `z${toB64(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
  } catch {
    return `j${toB64(bytes)}`;
  }
}

/** Accepts a whole message, a link, or just the packed part. Returns null when there is no card in it. */
export async function decodeCard(input) {
  const message = String(input).trim();
  const packed = (message.match(/#card=([\w-]+)/) ?? message.match(/^([zj][\w-]+)$/))?.[1];
  if (!packed || packed.length > 60000) return null;
  try {
    let bytes = fromB64(packed.slice(1));
    if (packed[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    const [id, year, owner, rows, title] = JSON.parse(new TextDecoder().decode(bytes));
    return normalize({
      id, year, owner, title,
      cells: rows.map(([text, comment, by, color, surprise, doneAt, note, en]) => ({ text, en, comment, by, color, surprise, doneAt, note })),
    });
  } catch {
    return null;
  }
}

export async function cardLink(card) {
  return `${location.origin}${location.pathname}#card=${await encodeCard(card)}`;
}
