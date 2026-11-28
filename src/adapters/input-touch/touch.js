// input-touch/touch.js — the two-button touch Input (B0 T14), the old
// page's pointerdown handlers: the left / right buttons turn (the loop turns
// a press outside play into a start), a tap on the maze is a start (or the
// menu once the round is over). target = {left, right, surface} elements;
// a missing one is skipped.
//   The middle button (owner 2026-11-28, target.use): one press emits
// {k:"use"} — the selected backpack piece (a bomb, a jump, ...). It is the
// only way to use a piece: owner 2026-11-28 "пускането на бомбата се случи
// един път автоматично ... Единствено ръчно" — the old two-thumbs pair (left
// then right quickly = use) dropped bombs on plain quick turns, so it is gone.
/** @type {import("../../ports/input.js").CreateInput} */
function createTouch(target){
  let cb = null;
  const offs = [];
  function on(el, f){
    if (!el) return;
    const g = e => { e.preventDefault(); const it = f(e); if (cb) cb(it); };
    el.addEventListener("pointerdown", g);
    offs.push(() => el.removeEventListener("pointerdown", g));
  }
  on(target.left, () => ({ k: "turn", s: -1 }));
  on(target.right, () => ({ k: "turn", s: 1 }));
  on(target.use, () => ({ k: "use" }));
  on(target.surface, () => ({ k: "start" }));
  return {
    onIntent(f){ cb = f; },
    dispose(){ for (const f of offs) f(); offs.length = 0; cb = null; },
  };
}

export { createTouch };
