// input-keys/keys.js — the keyboard Input (B0 T14), pac-keys.js's keydown:
// ArrowLeft / A = turn left, ArrowRight / D = turn right, Space = drop a
// bomb (bombs Task 6, Ruling 15; outside play the loop makes it a start),
// Enter / R = start (or the menu once the round is over). Keys typed into a
// text field (the nick) are not controls, nor is anything while
// opts.enabled() says no (the lobby is open).

// e.key (lower case) -> the intent it emits
const KEYS = Object.freeze({
  arrowleft: { k: "turn", s: -1 },
  a: { k: "turn", s: -1 },
  arrowright: { k: "turn", s: 1 },
  d: { k: "turn", s: 1 },
  " ": { k: "drop" },
  enter: { k: "start" },
  r: { k: "start" },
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
    const it = Object.hasOwn(KEYS, k) ? KEYS[k] : null;
    if (!it) return;
    e.preventDefault();
    cb({ ...it });
  }
  target.addEventListener("keydown", onKey);
  return {
    onIntent(f){ cb = f; },
    dispose(){ target.removeEventListener("keydown", onKey); cb = null; },
  };
}

export { createKeys };
