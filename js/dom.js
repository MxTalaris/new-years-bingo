// Small DOM helpers. Text always goes in as text nodes, never as HTML: names and activities come from other phones.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'style') el.style.cssText = value;
    else if (name in el && name !== 'list' && !name.includes('-')) el[name] = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Shows a dialog; resolves with the pressed action's value, or null when dismissed. */
export function ask({ title, body, actions }) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { className: 'ask' },
      h('h2', {}, title),
      body && h('p', {}, body),
      h('div', { className: 'stack' }, actions.map(([label, value, style = '']) => h('button', {
        className: `btn ${style}`, onclick: () => { resolve(value); dialog.close(); dialog.remove(); },
      }, label))));
    dialog.addEventListener('close', () => { dialog.remove(); resolve(null); });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let toastTimer;
export function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { className: 'toast', role: 'status' }, text);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Opens the phone's share sheet, or copies the link where there is none. Returns whether it went out. */
export async function share(title, url) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  if (await copy(url)) { toast('Link copied. Paste it in a chat.'); return true; }
  await ask({ title: 'Copy this link', body: h('textarea', { value: url, readOnly: true, rows: 4, 'aria-label': 'Link', onfocus: (e) => e.target.select() }), actions: [['Done', null]] });
  return true;
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Web Animations with a safety net: hidden tabs pause animations, and the game must not wait for them. */
export async function animate(el, frames, options) {
  if (calm() || document.hidden) return;
  const animation = el.animate(frames, { fill: 'both', easing: 'cubic-bezier(.3,.7,.3,1)', ...options });
  const wait = (options.duration ?? 0) + (options.delay ?? 0) + 300;
  await Promise.race([animation.finished.catch(() => {}), new Promise((r) => { setTimeout(r, wait); })]);
  if (!options.hold) animation.cancel();
}

export function confetti(count = 70) {
  if (calm()) return;
  const layer = h('div', { className: 'confetti', 'aria-hidden': 'true' });
  document.body.append(layer);
  for (let i = 0; i < count; i++) {
    const bit = h('i', { style: `left:${Math.random() * 100}%;background:var(--paper-${i % 6})` });
    layer.append(bit);
    bit.animate([
      { transform: 'translateY(-10vh) rotate(0)' },
      { transform: `translate(${Math.random() * 30 - 15}vw, 110vh) rotate(${Math.random() * 1440 - 720}deg)` },
    ], { duration: 2200 + Math.random() * 1800, delay: Math.random() * 500, easing: 'cubic-bezier(.3,.2,.7,.9)', fill: 'both' });
  }
  setTimeout(() => layer.remove(), 4800);
}
