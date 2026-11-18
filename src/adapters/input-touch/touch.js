// input-touch/touch.js — the two-button touch Input (B0 T14), the old
// page's pointerdown handlers: the left / right buttons turn (the loop turns
// a press outside play into a start), a tap on the maze is a start (or the
// menu once the round is over). target = {left, right, surface} elements;
// a missing one is skipped.
//
// Bombs Task 6 (Ruling 15), two thumbs: a press on one button emits its
// turn at once (no added latency); a press on the OTHER button within
// opts.bothMs (config input.bothThumbs, by the events' timeStamp) emits
// {k:"drop"} instead of a turn and consumes the pair (a third quick press
// is a turn again). Two presses of the same side are two turns.
import { DEFAULTS } from "../../config/numbers.js";

// pair state -> what the press emits: a drop (the pair is consumed) or a turn
const PRESS = {
  pair: () => ({ it: { k: "drop" }, last: null }),
  single: (s, t) => ({ it: { k: "turn", s }, last: { s, t } }),
};

/** @type {import("../../ports/input.js").CreateInput} */
function createTouch(target, opts){
  const bothMs = (opts && opts.bothMs) ?? DEFAULTS.BOTH_THUMBS_MS;
  let cb = null;
  let last = null;                 // the previous unpaired button press {s, t}
  const offs = [];
  function on(el, f){
    if (!el) return;
    const g = e => { e.preventDefault(); const it = f(e); if (cb) cb(it); };
    el.addEventListener("pointerdown", g);
    offs.push(() => el.removeEventListener("pointerdown", g));
  }
  function press(s){
    return (e) => {
      const t = e.timeStamp;
      const paired = !!last && last.s === -s && t - last.t >= 0 && t - last.t <= bothMs;
      const r = PRESS[paired ? "pair" : "single"](s, t);
      last = r.last;
      return r.it;
    };
  }
  on(target.left, press(-1));
  on(target.right, press(1));
  on(target.surface, () => ({ k: "start" }));
  return {
    onIntent(f){ cb = f; },
    dispose(){ for (const f of offs) f(); offs.length = 0; cb = null; },
  };
}

export { createTouch };
