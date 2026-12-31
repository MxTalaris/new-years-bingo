// What each person picks for their own phone: language and theme. Plus one small surprise.
import { TEXTS } from './texts.js';

export const LANGS = [['pt', 'Português'], ['en', 'English']]; // the first one is the default
export const THEMES = ['revolution', 'elegant', 'prototype'];

const read = (key, options) => {
  const value = globalThis.localStorage?.getItem?.(key);
  return options.includes(value) ? value : options[0];
};

let lang = read('nyb.lang', LANGS.map(([id]) => id));
let theme = read('nyb.theme', THEMES);

export const getLang = () => lang;
export const getTheme = () => theme;
export const locale = () => (lang === 'pt' ? 'pt-BR' : 'en');

export function t(name, ...args) {
  const text = TEXTS[name][lang];
  return typeof text === 'function' ? text(...args) : text;
}

/** Placeholder cards carry both languages; what players wrote is shown as they wrote it. */
export const cardText = (card) => (lang === 'en' && card.en) || card.text;

export function setLang(value) {
  lang = value;
  localStorage.setItem('nyb.lang', value);
  document.documentElement.lang = locale();
}

export function setTheme(value) {
  theme = value;
  localStorage.setItem('nyb.theme', value);
  document.documentElement.dataset.theme = value;
}

// "Reveillon" sometimes comes out as "Rei Leão": a 5% chance that grows by 5 points
// each time the app is opened, and starts over once somebody has actually seen it.
const LION_STEP = 5;

export function rollLion(store = window.localStorage, random = Math.random) {
  const chance = Math.min(100, Math.max(LION_STEP, Number(store.getItem('nyb.lion')) || LION_STEP));
  const roars = random() * 100 < chance;
  store.setItem('nyb.lion', String(chance + LION_STEP));
  return {
    roars,
    /** Call when the title is on screen. */
    title(text) {
      if (!roars || !text.includes('Reveillon')) return text;
      store.setItem('nyb.lion', String(LION_STEP));
      return text.replace('Reveillon', 'Rei Leão');
    },
  };
}
