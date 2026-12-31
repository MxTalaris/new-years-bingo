// How a card shows itself when it leaves the hat. Each theme has its own way.
import { h, animate } from './dom.js';
import { paper } from './board.js';
import { getTheme } from './prefs.js';

const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** The card while it is still a secret, peeking out of the hat. */
export function hiddenCard(card) {
  const theme = getTheme();
  if (theme === 'elegant') return h('div', { className: 'mini-card card-back' });
  return h('div', { className: 'mini-card', style: paper(card.color) }, theme === 'prototype' ? '?' : '');
}

/** card is already in its final place; from is where the hidden card was. */
export async function reveal(stage, card, from) {
  const theme = getTheme();
  if (theme === 'revolution') await unfold(stage, card, from);
  else if (theme === 'elegant') await turn(stage, card, from);
  else await pop(card, from);
}

/** How placeholders land on the scorecard at the end. */
export function fillFrames() {
  return {
    revolution: [{ transform: 'scale(.1)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }],
    elegant: [{ transform: 'perspective(400px) rotateY(-180deg)', filter: 'brightness(4) sepia(1)' }, { transform: 'none', filter: 'none' }],
    prototype: [{ transform: 'translateY(-60vh) rotate(40deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  }[getTheme()];
}

// Prototype: grows out of the hat with a spin.
function pop(card, from) {
  const to = card.getBoundingClientRect();
  const a = centre(from);
  const b = centre(to);
  return animate(card, [
    { transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${from.width / to.width}) rotateY(180deg)` },
    { transform: 'none' },
  ], { duration: 700 });
}

/** A 3D space over the stage, with a copy-sized object exactly where the card is. */
function space(stage, card, object) {
  const box = h('div', { className: 'space', 'aria-hidden': 'true' }, object);
  Object.assign(object.style, {
    left: `${card.offsetLeft}px`, top: `${card.offsetTop}px`, width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px`,
  });
  card.style.visibility = 'hidden';
  stage.append(box);
  return () => { card.style.visibility = ''; box.remove(); };
}

function copyOf(card) {
  const copy = card.cloneNode(true);
  copy.style.cssText += `;position:absolute;left:0;top:0;transform:none;margin:0;visibility:visible;width:${card.offsetWidth}px;height:${card.offsetHeight}px`;
  return copy;
}

// Elegant: comes out with its golden back to everyone, waits a moment, then turns around.
async function turn(stage, card, from) {
  const a = centre(from);
  const b = centre(card.getBoundingClientRect());
  const scale = from.width / card.offsetWidth;
  const flipper = h('div', { className: 'flipper' }, copyOf(card), h('div', { className: 'card-back' }));
  const done = space(stage, card, flipper);
  const start = `translate3d(${a.x - b.x}px, ${a.y - b.y}px, 0) scale(${scale}) rotateY(-180deg)`;
  flipper.style.transform = start;
  await animate(flipper, [{ transform: start }, { transform: 'translate3d(0, 0, 0) scale(1) rotateY(-180deg)' }], { duration: 650, hold: true });
  await animate(flipper, [
    { transform: 'translate3d(0, 0, 0) scale(1) rotateY(-180deg)' },
    { transform: 'translate3d(0, 0, 60px) scale(1) rotateY(-90deg)', offset: 0.5, easing: 'ease-out' },
    { transform: 'translate3d(0, 0, 0) scale(1) rotateY(0deg)' },
  ], { duration: 1000, delay: 550, easing: 'ease-in', hold: true });
  done();
}

// Revolution: a note folded in four. It opens like a book, then downwards.
async function unfold(stage, card, from) {
  const w = card.offsetWidth;
  const height = card.offsetHeight;
  const quarter = (x, y) => {
    const copy = copyOf(card);
    copy.style.left = `${-x * w / 2}px`;
    copy.style.top = `${-y * height / 2}px`;
    return h('div', { className: 'quarter', style: `width:${w / 2}px;height:${height / 2}px;top:${y * height / 2}px` },
      h('div', { className: 'face' }, copy), h('div', { className: 'face reverse', style: card.getAttribute('style') }));
  };
  const lower = [quarter(0, 1), quarter(1, 1)];
  const halves = [0, 1].map((x) => h('div', { className: 'half', style: `width:${w / 2}px;height:${height}px;left:${x * w / 2}px` }, quarter(x, 0), lower[x]));
  const note = h('div', { className: 'note-paper' }, halves);
  const done = space(stage, card, note);

  // Folded flat is 180 degrees; stopping just short keeps the layers from flickering through each other.
  const book = { shut: 'rotateY(-178deg)', open: 'rotateY(0deg)' };
  const flap = { shut: 'rotateX(179deg)', open: 'rotateX(0deg)' };
  halves[1].style.transform = book.shut;
  lower.forEach((el) => { el.style.transform = flap.shut; });

  const a = centre(from);
  const b = centre(card.getBoundingClientRect());
  const s = from.width / (w / 2);
  // While folded, only the top left quarter is there, so it is that quarter that has to sit in the middle.
  const inHat = `translate3d(${a.x - b.x + s * w / 4}px, ${a.y - b.y + s * height / 4}px, 0) scale(${s}) rotateZ(-6deg)`;
  const folded = `translate3d(${w / 4}px, ${height / 4}px, 0) scale(1) rotateZ(0deg)`;
  const opened = `translate3d(0px, ${height / 4}px, 0) scale(1) rotateZ(0deg)`;
  const flat = 'translate3d(0px, 0px, 0) scale(1) rotateZ(0deg)';
  note.style.transform = inHat;

  await animate(note, [{ transform: inHat }, { transform: folded }], { duration: 600, hold: true });
  const ease = 'cubic-bezier(.5,0,.25,1)';
  await Promise.all([
    animate(note, [{ transform: folded }, { transform: opened }], { duration: 750, delay: 200, easing: ease, hold: true }),
    animate(halves[1], [{ transform: book.shut }, { transform: book.open }], { duration: 750, delay: 200, easing: ease, hold: true }),
  ]);
  await Promise.all([
    animate(note, [{ transform: opened }, { transform: flat }], { duration: 750, delay: 80, easing: ease, hold: true }),
    ...lower.map((el) => animate(el, [{ transform: flap.shut }, { transform: flap.open }], { duration: 750, delay: 80, easing: ease, hold: true })),
  ]);
  done();
}
