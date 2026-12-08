// input-keys/keys-desktop.js — the desktop keyboard Input (desktop mode T5), the
// same Input port as keys.js: arrows / WASD steer by compass direction (↑/W 0,
// →/D 1, ↓/S 2, ←/A 3; while I only watch, ← / → turn and ↑ / ↓ do nothing),
// Space = use, E = next, Enter / R = start, and the hotkeys M / C / L / F /
// Escape call their opts callbacks directly. Text fields ignore everything
// (Escape too), Ctrl / Meta / Alt combos stay the browser's, and a held key
// repeats only for Enter / R.

import { KEYS as CONFIG_KEYS, DESKTOP_FIXED, HOTKEY_TAKEN, resolveAlertKey, resolveHotkeys } from "../../config/keys.js";

const dir = (d, repeat = false) => ({ it: { k: "dir", d }, repeat });
const turn = (s) => ({ it: { k: "turn", s }, repeat: false });
const plain = (k, repeat = false) => ({ it: { k }, repeat });

// the keys that act the same playing or watching
const COMMON = {
  " ": plain("use"),
  e: plain("next"),
  enter: plain("start", true),
  r: plain("start", true),
};
// e.key (lower case) -> row {it, repeat}; a key missing from the table emits nothing
const PLAY = Object.freeze({
  ...COMMON,
  arrowup: dir(0), w: dir(0), arrowright: dir(1), d: dir(1),
  arrowdown: dir(2), s: dir(2), arrowleft: dir(3), a: dir(3),
});
const WATCH = Object.freeze({
  ...COMMON,
  arrowleft: turn(-1), a: turn(-1), arrowright: turn(1), d: turn(1),
});
// keys the table swallows (preventDefault) even while watching, so ↑/↓ never scroll the page
const STEER = Object.freeze(["arrowup", "arrowdown", "w", "s"]);

// the configurable keys (src/config/keys.js, or opts.keys / opts.alertKey) -> the opts callback they call;
// a hotkey on a fixed key or on another hotkey: M / C / L (resolveHotkeys)
const callsFor = (opts) => {
  const keys = { ...CONFIG_KEYS, ...((opts && opts.keys) || {}) };
  const hot = resolveHotkeys(keys, HOTKEY_TAKEN, opts && opts.warn);
  const taken = [...DESKTOP_FIXED, hot.map, hot.command, hot.log];
  const alert = resolveAlertKey((opts && opts.alertKey) || keys.alertJump, taken, opts && opts.warn);
  return {
    [hot.map]: "onMap",
    [hot.command]: "onCommand",
    [hot.log]: "onLog",
    [alert]: "onAlertJump",
    escape: "onEscape",
  };
};

/** @type {import("../../ports/input.js").CreateInput} */
function createDesktopKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  const watching = (opts && opts.watching) || (() => false);
  let cb = null;
  const CALLS = callsFor(opts);
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // Cmd/Ctrl+L, Cmd+F ... stay the browser's
    const k = String(e.key || "").toLowerCase();
    if (Object.hasOwn(CALLS, k)){
      e.preventDefault();
      const f = opts && opts[CALLS[k]];
      if (f && !e.repeat) f();
      return;
    }
    const table = watching() ? WATCH : PLAY;
    const row = Object.hasOwn(table, k) ? table[k] : null;
    if (!row){
      if (STEER.includes(k)) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (e.repeat && !row.repeat) return;
    cb({ ...row.it });
  }
  target.addEventListener("keydown", onKey);
  return {
    onIntent(f){ cb = f; },
    dispose(){ target.removeEventListener("keydown", onKey); cb = null; },
  };
}

export { createDesktopKeys };
