// The 5x5 scorecard, the hat, and other pieces shared by several screens.
import { h } from './dom.js';
import { t, cardText } from './prefs.js';
import { completedLines, toGrid } from './game.js';

export const paper = (color) => `--paper:var(--paper-${color < 0 ? 'blank' : color})`;

export function credit(card) {
  if (!card.by) return t('fromHat');
  return t(card.surprise ? 'surpriseFor' : 'by', card.by);
}

/** Themes may tell friends' activities apart from the placeholders. */
export const kind = (card) => (card.color < 0 ? 'blank' : 'made');

const size = (text) => (text.length <= 22 ? 'big' : text.length <= 46 ? 'mid' : 'small');

/** cells: 24 cards or nulls, in reading order without the middle. onPick(index) makes them buttons. */
export function board(cells, { year, onPick } = {}) {
  const won = new Set(completedLines(cells.map((c) => c ?? {})).flat());
  const squares = cells.map((card, i) => {
    const props = {
      className: `cell ${card ? `${size(cardText(card))} ${kind(card)}` : 'empty'}${card?.doneAt ? ' done' : ''}${won.has(toGrid(i)) ? ' won' : ''}`,
      style: card ? paper(card.color) : null,
    };
    if (!card) return h('div', props);
    if (!onPick) return h('div', props, h('span', {}, cardText(card)));
    return h('button', { ...props, onclick: () => onPick(i), 'aria-label': `${cardText(card)}${card.doneAt ? `, ${t('isDone')}` : ''}` }, h('span', {}, cardText(card)));
  });
  squares.splice(12, 0, h('div', { className: `cell bonus${won.has(12) ? ' won' : ''}` }, h('b', {}, String(year)), h('span', {}, t('bonus'))));
  return h('div', { className: 'board' }, squares);
}

export function hat() {
  const el = h('div', { className: 'hat', 'aria-hidden': 'true' });
  // The gradients live in index.html and take their colours from the theme.
  el.innerHTML = `
    <svg class="hat-back" viewBox="0 0 200 170"><ellipse class="hat-rim" cx="100" cy="40" rx="92" ry="21" fill="url(#hat-rim-back)"/><ellipse cx="100" cy="39" rx="66" ry="13" fill="var(--hat-hole)"/></svg>
    <div class="hat-cards"></div>
    <svg class="hat-front" viewBox="0 0 200 170"><path d="M34 40A66 13 0 0 0 166 40L154 146Q100 166 46 146Z" fill="url(#hat-body)"/><path d="M37 66Q100 88 163 66L160 92Q100 114 40 92Z" fill="url(#hat-band)"/><path class="hat-rim" d="M8 40A92 21 0 0 0 192 40L166 40A66 13 0 0 1 34 40Z" fill="url(#hat-rim)"/></svg>`;
  return el;
}

export function bigCard(card) {
  return h('div', { className: `big-card ${kind(card)}`, style: paper(card.color) },
    h('p', { className: 'big-text' }, cardText(card)),
    card.comment && h('p', { className: 'big-comment' }, card.comment),
    h('p', { className: 'big-by' }, credit(card)));
}
