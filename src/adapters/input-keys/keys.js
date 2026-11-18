// input-keys/keys.js — the keyboard Input (B0 T14), pac-keys.js's keydown:
// ArrowLeft / A = turn left, ArrowRight / D = turn right, Space = drop a
// bomb (bombs Task 6, Ruling 15; outside play the loop makes it a start),
// Enter / R = start (or the menu once the round is over). Keys typed into a
// text field (the nick) are not controls, nor is anything while
// opts.enabled() says no (the lobby is open).

// e.key (lower case) -> the intent it emits; repeat: false = the key's
// auto-repeat (held down) is ignored (a held Space must not drop, or turn
// back with no stock, on every tick — review fix round 1)
const KEYS = Object.freeze({
  arrowleft: { it: { k: "turn", s: -1 }, repeat: true },
  a: { it: { k: "turn", s: -1 }, repeat: true },
  arrowright: { it: { k: "turn", s: 1 }, repeat: true },
  d: { it: { k: "turn", s: 1 }, repeat: true },
  " ": { it: { k: "drop" }, repeat: false },
  enter: { it: { k: "start" }, repeat: true },
  r: { it: { k: "start" }, repeat: true },
});

/** @type {import("../../ports/input.js").CreateInput} */
function createKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  let cb = null;
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    const k = String(e.key || "").toLowerCase();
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
