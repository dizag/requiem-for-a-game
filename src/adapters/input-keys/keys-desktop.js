// input-keys/keys-desktop.js — the desktop keyboard Input (desktop mode T5), the
// same Input port as keys.js: arrows / WASD steer by compass direction (↑/W 0,
// →/D 1, ↓/S 2, ←/A 3; while I only watch, ← / → turn and ↑ / ↓ do nothing),
// Space = use, E = next, 1..9 = pick that backpack slot, Enter / R = start, and the hotkeys M / C / L / F /
// Escape call their opts callbacks directly. Text fields ignore everything
// (Escape too), Ctrl / Meta / Alt combos stay the browser's, and a held key
// repeats only for Enter / R.
// The keys are the player's: opts.bindings() (the settings port, {action:
// [keys]}, src/config/keys.js KEY_ACTIONS); without it, the defaults with
// opts.keys / opts.alertKey checked as before (resolveHotkeys / resolveAlertKey).

import { KEYS as CONFIG_KEYS, DESKTOP_FIXED, HOTKEY_TAKEN, KEY_ACTIONS, SLOT_ACTIONS, DEFAULT_BINDINGS,
  resolveAlertKey, resolveHotkeys } from "../../config/keys.js";
import { keyLookup } from "./bind-index.js";

const dir = (d, repeat = false) => ({ it: { k: "dir", d }, repeat });
const turn = (s) => ({ it: { k: "turn", s }, repeat: false });
const plain = (k, repeat = false) => ({ it: { k }, repeat });

// the actions that act the same playing or watching
// (slot1..slot9: pick that backpack slot, {k:"pick", i})
const COMMON = { use: plain("use"), next: plain("next"), start: plain("start", true),
  ...Object.fromEntries(SLOT_ACTIONS.map((a, i) => [a, { it: { k: "pick", i }, repeat: false }])) };
// action -> row {it, repeat}; an action missing from the table emits nothing
const PLAY = Object.freeze({ ...COMMON, up: dir(0), right: dir(1), down: dir(2), left: dir(3) });
const WATCH = Object.freeze({ ...COMMON, left: turn(-1), right: turn(1) });
// actions the table swallows (preventDefault) even while watching, so ↑/↓ never scroll the page
const STEER = Object.freeze(["up", "down"]);
// action -> the opts callback it calls (not an intent: the loop and the core never hear of it)
const CALLS = Object.freeze({ map: "onMap", command: "onCommand", log: "onLog",
  alertJump: "onAlertJump", escape: "onEscape" });

// no settings port: the defaults, the hotkeys from opts.keys / opts.alertKey
// (a hotkey on a fixed key or on another hotkey: M / C / L, resolveHotkeys)
const legacyBindings = (opts) => {
  const keys = { ...CONFIG_KEYS, ...((opts && opts.keys) || {}) };
  const hot = resolveHotkeys(keys, HOTKEY_TAKEN, opts && opts.warn);
  const taken = [...DESKTOP_FIXED, hot.map, hot.command, hot.log];
  const alert = resolveAlertKey((opts && opts.alertKey) || keys.alertJump, taken, opts && opts.warn);
  return Object.freeze({ ...DEFAULT_BINDINGS, map: [hot.map], command: [hot.command], log: [hot.log],
    alertJump: [alert] });
};

/** @type {import("../../ports/input.js").CreateInput} */
function createDesktopKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  const watching = (opts && opts.watching) || (() => false);
  let cb = null;
  const fixed = opts && opts.bindings ? null : legacyBindings(opts);
  const actionOf = keyLookup((opts && opts.bindings) || (() => fixed), KEY_ACTIONS);
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // Cmd/Ctrl+L, Cmd+F ... stay the browser's
    const a = actionOf(String(e.key || "").toLowerCase());
    if (a === null) return;
    if (Object.hasOwn(CALLS, a)){
      e.preventDefault();
      const f = opts && opts[CALLS[a]];
      if (f && !e.repeat) f();
      return;
    }
    const table = watching() ? WATCH : PLAY;
    const row = Object.hasOwn(table, a) ? table[a] : null;
    if (!row){
      if (STEER.includes(a)) e.preventDefault();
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
