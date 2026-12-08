// src/adapters/hud-dom/key-label.js — a bound key (e.key in lower case) -> the
// text the Settings panel shows for it: named keys through the language file
// (KEY_TEXT, a table), a letter or sign upper-cased, any other name with a
// capital first letter, an empty slot as settings.none.
//   keyLabel(key, t) -> string
const KEY_TEXT = Object.freeze({
  " ": "key.space", arrowup: "key.up", arrowdown: "key.down", arrowleft: "key.left",
  arrowright: "key.right", enter: "key.enter", escape: "key.escape", "": "settings.none",
});

export function keyLabel(key, t){
  if (Object.hasOwn(KEY_TEXT, key)) return t(KEY_TEXT[key]);
  return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
}
