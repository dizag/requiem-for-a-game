// input-keys/keys.js — the keyboard Input (B0 T14), pac-keys.js's keydown:
// ArrowLeft / A = turn left, ArrowRight / D = turn right, Space / Enter / R
// = start (or the menu once the round is over). Keys typed into a text
// field (the nick) are not controls, nor is anything while opts.enabled()
// says no (the lobby is open).

/** @type {import("../../ports/input.js").CreateInput} */
function createKeys(target, opts){
  const enabled = (opts && opts.enabled) || (() => true);
  let cb = null;
  function onKey(e){
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!enabled() || !cb) return;
    const k = String(e.key || "").toLowerCase();
    let it = null;
    if (k === "arrowleft" || k === "a") it = { k: "turn", s: -1 };
    else if (k === "arrowright" || k === "d") it = { k: "turn", s: 1 };
    else if (k === " " || k === "enter" || k === "r") it = { k: "start" };
    if (!it) return;
    e.preventDefault();
    cb(it);
  }
  target.addEventListener("keydown", onKey);
  return {
    onIntent(f){ cb = f; },
    dispose(){ target.removeEventListener("keydown", onKey); cb = null; },
  };
}

export { createKeys };
