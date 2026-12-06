// input-keys/keys.js — the keyboard Input (B0 T14), pac-keys.js's keydown:
// ArrowLeft / A = turn left, ArrowRight / D = turn right, Space = use (a
// bomb today: bombs Task 6, Ruling 15; outside play the loop makes it a
// start), E = next (the next backpack slot, artifacts Task 3), Enter / R =
// start (or the menu once the round is over). Keys typed into a text field
// (the nick) are not controls, nor is anything while opts.enabled() says no
// (the lobby is open).

import { KEYS as CONFIG_KEYS, resolveAlertKey } from "../../config/keys.js";

// e.key (lower case) -> the intent it emits; repeat: false = the key's
// auto-repeat (held down) is ignored (a held Space must not drop, or turn
// back with no stock, on every tick — review fix round 1; a held E must
// not spin the selection)
const KEYS = Object.freeze({
  arrowleft: { it: { k: "turn", s: -1 }, repeat: true },
  a: { it: { k: "turn", s: -1 }, repeat: true },
  arrowright: { it: { k: "turn", s: 1 }, repeat: true },
  d: { it: { k: "turn", s: 1 }, repeat: true },
  " ": { it: { k: "use" }, repeat: false },
  e: { it: { k: "next" }, repeat: false },
  enter: { it: { k: "start" }, repeat: true },
  r: { it: { k: "start" }, repeat: true },
});

// the configurable key (src/config/keys.js; never a taken one) -> the opts
// callback it calls directly: not an intent, the loop and the core never hear of it
const callsFor = (opts) => ({
  [resolveAlertKey((opts && opts.alertKey) || CONFIG_KEYS.alertJump, Object.keys(KEYS), opts && opts.warn)]: "onAlertJump",
});

/** @type {import("../../ports/input.js").CreateInput} */
function createKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  let cb = null;
  const CALLS = callsFor(opts);
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    const k = String(e.key || "").toLowerCase();
    if (Object.hasOwn(CALLS, k)){
      if (e.ctrlKey || e.metaKey || e.altKey) return;   // Cmd/Ctrl+F stays the browser's Find
      e.preventDefault();
      const f = opts && opts[CALLS[k]];
      if (f && !e.repeat) f();
      return;
    }
    const row = Object.hasOwn(KEYS, k) ? KEYS[k] : null;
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
