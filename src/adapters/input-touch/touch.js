// input-touch/touch.js — the two-button touch Input (B0 T14), the old
// page's pointerdown handlers: the left / right buttons turn (the loop turns
// a press outside play into a start), a tap on the maze is a start (or the
// menu once the round is over). target = {left, right, surface} elements;
// a missing one is skipped.

/** @type {import("../../ports/input.js").CreateInput} */
function createTouch(target){
  let cb = null;
  const offs = [];
  function on(el, it){
    if (!el) return;
    const f = e => { e.preventDefault(); if (cb) cb(it); };
    el.addEventListener("pointerdown", f);
    offs.push(() => el.removeEventListener("pointerdown", f));
  }
  on(target.left, { k: "turn", s: -1 });
  on(target.right, { k: "turn", s: 1 });
  on(target.surface, { k: "start" });
  return {
    onIntent(f){ cb = f; },
    dispose(){ for (const f of offs) f(); offs.length = 0; cb = null; },
  };
}

export { createTouch };
