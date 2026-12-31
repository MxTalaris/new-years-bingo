// The ceremony screen: the hat and the drawn card on top, this player's scorecard below.
import { h, animate, calm, confetti } from './dom.js';
import { board, bigCard, hat, paper } from './board.js';
import { toGrid } from './game.js';
import { t, cardText, getTheme } from './prefs.js';
import { hiddenCard, reveal, fillFrames } from './reveal.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, calm() || document.hidden ? 0 : ms); });

function nextLabel(view) {
  if (!view.current) return t('pick');
  if (view.left > 0) return t('placeNext');
  return t(view.placeholders > 0 ? 'fillSpaces' : 'placeLast');
}

export class Ceremony {
  constructor({ isHost, onAdvance, onFinish, prefsButton, quiet }) {
    this.prefsButton = prefsButton;
    this.quiet = quiet; // rebuilt after a language change: skip the opening
    this.isHost = isHost;
    this.onAdvance = onAdvance;
    this.onFinish = onFinish;
    this.queue = Promise.resolve();
    this.waiting = 0;
    this.stage = h('div', { className: 'stage' });
    this.boardBox = h('div', { className: 'board-box' });
    this.bar = h('div', { className: 'ceremony-bar' });
    this.live = h('p', { className: 'sr-only', 'aria-live': 'polite' });
    this.el = h('div', { className: 'ceremony' }, this.stage, this.boardBox, this.bar, this.live);
  }

  update(view) {
    this.latest = view;
    this.waiting++;
    this.queue = this.queue.then(() => this.step(view)).catch((err) => console.error(err)).then(() => {
      this.waiting--;
      if (!this.waiting) this.renderBar(this.latest);
    });
  }

  async step(view) {
    const prev = this.view;
    this.view = view;
    const drew = prev && view.drawnCount === prev.drawnCount + 1;
    const finished = prev && prev.phase === 'ceremony' && view.phase === 'done';
    const opening = !prev && !this.quiet && view.phase === 'ceremony' && view.drawnCount === 0;

    if (opening) {
      this.renderBar(view, true);
      await this.intro(view);
    } else if ((drew || finished) && this.waiting === 1) {
      this.renderBar(view, true);
      if (prev.current) await this.placeCard(prev.current, view);
      if (finished) await this.fill(prev, view);
      else await this.draw(view);
    }
    this.render(view);
    if (finished) confetti();
    if (drew || (!prev && view.current)) this.live.textContent = `${cardText(view.current)}. ${view.current.by}`;
  }

  /** The resting state. Always drawn after animations, so a skipped animation can never leave things out of place. */
  render(view) {
    this.renderBoard(view.board, view);
    if (view.phase === 'done') {
      this.stage.replaceChildren(h('div', { className: 'stage-text' },
        h('h1', {}, t('hello', view.year)),
        view.title && h('p', { className: 'bingo-title' }, view.title),
        h('p', {}, t('cardSaved'))));
    } else if (view.current) {
      this.stage.replaceChildren();
      this.showCard(view.current);
    } else {
      this.stage.replaceChildren(hat(), h('p', { className: 'stage-note' }, t('inHat', view.total)));
    }
  }

  showCard(data) {
    const card = bigCard(data);
    this.stage.append(card);
    if (card.offsetHeight > this.stage.clientHeight) card.classList.add('tight'); // long texts on small phones
    return card;
  }

  renderBoard(cells, view) {
    this.boardBox.replaceChildren(board(cells, { year: view.year }));
  }

  renderBar(view, busy = false) {
    const items = [];
    const note = (text) => h('div', { className: 'note-row' }, h('p', { className: 'note' }, text), this.prefsButton);
    const { host } = view;
    if (view.phase === 'done') {
      const missing = view.players.filter((p) => !p.saved);
      items.push(note(this.isHost && missing.length ? t('keepOpen', missing.map((p) => p.name).join(', ')) : ''));
      items.push(h('button', { className: 'btn primary', disabled: busy, onclick: () => this.onFinish(missing) }, t('openCard')));
    } else {
      items.push(note(view.current ? t('leftInHat', view.left) : t('together')));
      if (this.isHost) items.push(h('button', { className: 'btn primary', disabled: busy, onclick: () => { this.renderBar(view, true); this.onAdvance(); } }, nextLabel(view)));
      else items.push(h('p', { className: 'note strong' }, t('hostDraws', host)));
    }
    this.bar.replaceChildren(...items);
  }

  cell(i) { return this.boardBox.querySelector('.board').children[toGrid(i)]; }

  async intro(view) {
    this.renderBoard(view.board, view);
    this.boardBox.style.visibility = this.bar.style.visibility = 'hidden';
    const theHat = hat();
    this.stage.replaceChildren(theHat, h('p', { className: 'stage-note' }, t('intoHat')));
    theHat.classList.add('center');
    const slot = theHat.querySelector('.hat-cards');
    const names = view.players.flatMap((p) => Array(p.quota).fill(p)).slice(0, view.total);
    const width = Math.min(innerWidth, 560);
    const drop = innerHeight * 0.6;
    await Promise.all(names.map((player, i) => {
      const card = h('div', { className: `mini-card${getTheme() === 'elegant' ? ' card-back' : ''}`, style: paper(player.color) }, player.name);
      slot.append(card);
      const x = ((i % 6) / 5 - 0.5) * width * 0.8;
      const y = drop * (0.62 + Math.floor(i / 6) * 0.13);
      const tilt = (i * 47) % 30 - 15;
      return animate(card, [
        { transform: `translate(${x}px, ${y + 300}px) rotate(${tilt}deg)`, zIndex: 5 },
        { transform: `translate(${x}px, ${y}px) rotate(${tilt}deg)`, zIndex: 5, offset: 0.3 },
        { transform: `translate(${x}px, ${y}px) rotate(${tilt}deg)`, zIndex: 5, offset: 0.55, easing: 'cubic-bezier(.4,0,.6,1)' },
        { transform: `translate(${x * 0.2}px, -150px) rotate(${-tilt}deg) scale(.8)`, zIndex: 5, offset: 0.85 },
        // From the top of the arc on, the card is behind the front of the hat, so it drops inside.
        { transform: `translate(${x * 0.2}px, -150px) rotate(${-tilt}deg) scale(.8)`, zIndex: 0, offset: 0.85, easing: 'ease-in' },
        { transform: 'translate(0, 40px) scale(.5)', zIndex: 0 },
      ], { duration: 2100, delay: i * 90, hold: true });
    }));
    slot.replaceChildren();
    await this.shake(theHat);
    this.boardBox.style.visibility = this.bar.style.visibility = '';
    await animate(this.boardBox, [{ transform: 'translateY(110%)' }, { transform: 'none' }], { duration: 600 });
  }

  shake(theHat) {
    return animate(theHat, [
      { transform: 'none' }, { transform: 'rotate(-9deg) translateY(-8px)' }, { transform: 'rotate(8deg)' },
      { transform: 'rotate(-7deg) translateY(-6px)' }, { transform: 'rotate(5deg)' }, { transform: 'none' },
    ], { duration: 750, easing: 'ease-in-out' });
  }

  async draw(view) {
    const theHat = hat();
    this.stage.replaceChildren(theHat);
    await animate(theHat, [{ transform: 'translateX(-100vw) rotate(-25deg)' }, { transform: 'none' }], { duration: 500 });
    await this.shake(theHat);
    const mini = hiddenCard(view.current);
    theHat.querySelector('.hat-cards').append(mini);
    await animate(mini, [{ transform: 'translateY(50px) scale(.8)' }, { transform: 'translateY(-46px) rotate(-6deg)' }], { duration: 650, hold: true });
    await wait(250);
    const from = mini.getBoundingClientRect();
    mini.remove();
    const card = this.showCard(view.current);
    animate(theHat, [{ transform: 'none' }, { transform: 'translateX(100vw) rotate(25deg)' }], { duration: 600, hold: true });
    await reveal(this.stage, card, from);
  }

  async placeCard(card, view) {
    const index = view.board.findIndex((c) => c?.id === card.id);
    const big = this.stage.querySelector('.big-card');
    if (index < 0 || !big) return;
    const from = big.getBoundingClientRect();
    const target = this.cell(index);
    const to = target.getBoundingClientRect();
    target.classList.add('target');
    await wait(200);
    await animate(big, [
      { transform: 'none', opacity: 1 },
      { transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${to.width / from.width}, ${to.height / from.height})`, opacity: 0.9 },
    ], { duration: 650, easing: 'cubic-bezier(.5,0,.3,1)', hold: true });
    big.remove();
    const cells = view.phase === 'done' ? view.board.map((c) => (String(c.id).startsWith('x') ? null : c)) : view.board;
    this.renderBoard(cells, view);
    await animate(this.cell(index), [{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 250 });
  }

  async fill(prev, view) {
    this.renderBoard(view.board, view);
    const fresh = view.board.flatMap((c, i) => (String(c.id).startsWith('x') ? [i] : []));
    await Promise.all(fresh.map((i, n) => animate(this.cell(i), fillFrames(), { duration: 600, delay: n * 110 })));
  }
}
