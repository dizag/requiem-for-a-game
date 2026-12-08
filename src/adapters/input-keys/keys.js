// input-keys/keys.js — the keyboard Input (B0 T14), pac-keys.js's keydown:
// ArrowLeft / A = turn left, ArrowRight / D = turn right, Space = use (a
// bomb today: bombs Task 6, Ruling 15; outside play the loop makes it a
// start), E = next (the next backpack slot, artifacts Task 3), 1..9 = pick
// that backpack slot ({k:"pick", i}), Enter / R =
// start (or the menu once the round is over). Keys typed into a text field
// (the nick) are not controls, nor is anything while opts.enabled() says no
// (the lobby is open).
// The keys are the player's: opts.bindings() (the settings port, {action:
// [keys]}, src/config/keys.js KEY_ACTIONS); without it, the defaults with
// opts.alertKey checked as before (resolveAlertKey).

import { KEYS as CONFIG_KEYS, KEY_ACTIONS, SLOT_ACTIONS, DEFAULT_BINDINGS, resolveAlertKey } from "../../config/keys.js";
import { keyLookup } from "./bind-index.js";

// action -> the intent it emits; repeat: false = the key's
// auto-repeat (held down) is ignored (a held Space must not drop, or turn
// back with no stock, on every tick — review fix round 1; a held E must
// not spin the selection; owner 2026-12-06: a held arrow / A / D turned on
// every repeat, and two same-way turns within the double tap are a U-turn,
// so the hero spun by itself — a turn is a real press only)
const ROWS = Object.freeze({
  left: { it: { k: "turn", s: -1 }, repeat: false },
  right: { it: { k: "turn", s: 1 }, repeat: false },
  use: { it: { k: "use" }, repeat: false },
  next: { it: { k: "next" }, repeat: false },
  // 1..9: pick that backpack slot directly
  ...Object.fromEntries(SLOT_ACTIONS.map((a, i) => [a, { it: { k: "pick", i }, repeat: false }])),
  start: { it: { k: "start" }, repeat: true },
});
// action -> the opts callback it calls directly: not an intent, the loop and the core never hear of it
const CALLS = Object.freeze({ alertJump: "onAlertJump" });

// no settings port: the defaults, the alert key from opts.alertKey (never a taken one)
const legacyBindings = (opts) => {
  const taken = Object.keys(ROWS).flatMap((a) => DEFAULT_BINDINGS[a]).filter(Boolean);
  const alert = resolveAlertKey((opts && opts.alertKey) || CONFIG_KEYS.alertJump, taken, opts && opts.warn);
  return Object.freeze({ ...DEFAULT_BINDINGS, alertJump: [alert] });
};

/** @type {import("../../ports/input.js").CreateInput} */
function createKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  let cb = null;
  const fixed = opts && opts.bindings ? null : legacyBindings(opts);
  const actionOf = keyLookup((opts && opts.bindings) || (() => fixed), KEY_ACTIONS);
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    const a = actionOf(String(e.key || "").toLowerCase());
    if (a === null) return;
    if (Object.hasOwn(CALLS, a)){
      if (e.ctrlKey || e.metaKey || e.altKey) return;   // Cmd/Ctrl+F stays the browser's Find
      e.preventDefault();
      const f = opts && opts[CALLS[a]];
      if (f && !e.repeat) f();
      return;
    }
    const row = Object.hasOwn(ROWS, a) ? ROWS[a] : null;
    if (!row) return;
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

export { createKeys };
