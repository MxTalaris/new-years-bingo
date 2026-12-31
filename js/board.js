// The 5x5 scorecard, the hat, and other pieces shared by several screens.
import { h } from './dom.js';
import { completedLines, toGrid } from './game.js';

export const paper = (color) => `--paper:var(--paper-${color < 0 ? 'blank' : color})`;

export function credit(card) {
  if (!card.by) return 'From the hat';
  return card.surprise ? `A surprise for ${card.by}` : `By ${card.by}`;
}

const size = (text) => (text.length <= 22 ? 'big' : text.length <= 46 ? 'mid' : 'small');

/** cells: 24 cards or nulls, in reading order without the middle. onPick(index) makes them buttons. */
export function board(cells, { year, onPick } = {}) {
  const won = new Set(completedLines(cells.map((c) => c ?? {})).flat());
  const squares = cells.map((card, i) => {
    const props = {
      className: `cell ${card ? size(card.text) : 'empty'}${card?.doneAt ? ' done' : ''}${won.has(toGrid(i)) ? ' won' : ''}`,
      style: card ? paper(card.color) : null,
    };
    if (!card) return h('div', props);
    if (!onPick) return h('div', props, h('span', {}, card.text));
    return h('button', { ...props, onclick: () => onPick(i), 'aria-label': `${card.text}${card.doneAt ? ', done' : ''}` }, h('span', {}, card.text));
  });
  squares.splice(12, 0, h('div', { className: `cell bonus${won.has(12) ? ' won' : ''}` }, h('b', {}, String(year)), h('span', {}, 'Bonus')));
  return h('div', { className: 'board' }, squares);
}

export function hat() {
  const el = h('div', { className: 'hat', 'aria-hidden': 'true' });
  el.innerHTML = `
    <svg class="hat-back" viewBox="0 0 200 170"><ellipse cx="100" cy="40" rx="92" ry="21" fill="#b52f1b"/><ellipse cx="100" cy="39" rx="66" ry="13" fill="#4a0f08"/></svg>
    <div class="hat-cards"></div>
    <svg class="hat-front" viewBox="0 0 200 170"><path d="M34 40A66 13 0 0 0 166 40L154 146Q100 166 46 146Z" fill="#e8452c"/><path d="M37 66Q100 88 163 66L160 92Q100 114 40 92Z" fill="#ffc93c"/><path d="M8 40A92 21 0 0 0 192 40L166 40A66 13 0 0 1 34 40Z" fill="#ff6446"/></svg>`;
  return el;
}

export function bigCard(card) {
  return h('div', { className: 'big-card', style: paper(card.color) },
    h('p', { className: 'big-text' }, card.text),
    card.comment && h('p', { className: 'big-comment' }, card.comment),
    h('p', { className: 'big-by' }, credit(card)));
}
