// lang/index.js — the text port: t(key, args) turns a key into the chosen
// language's text. Lookup: chosen language, then English, then the key itself
// (so a missing key shows on screen). {name} places are filled from args.
// The choice lives only in this module (nothing on disk).
import en from "./en.js";
import bg from "./bg.js";

const LANGS = { en, bg };
let cur = en;

export const KEYS = Object.keys(en);

export function setLang(code) {
  cur = LANGS[code] || en;
}

export function t(key, args) {
  const s = cur[key] ?? en[key] ?? key;
  if (!args) return s;
  return s.replace(/\{(\w+)\}/g, (m, name) => (name in args ? String(args[name]) : m));
}
