// src/app/draw/clock.js — the drawing's clock, in ticks. The world moves in ticks (tickMs), the
// screen draws at its own rate: this clock runs behind the newest tick at the screen's pace, so
// the drawn actors glide between the control points. A tick that comes a little early or late
// does not restart it: it only runs a little faster or slower (at most maxAdj); more than
// snapTicks off, it jumps. How far behind: lateness.js. When ticks are late (a stall on the
// net, a slow frame) it does NOT stop at the newest tick: it runs on up to coastTicks past it,
// and the followers keep their actors going along the corridor meanwhile (follower.js).
// It knows ticks and times only: no actors, no world.
//   o.tickMs; o.cfg: DRAW (src/config/draw.js)
import { DRAW } from "../../config/draw.js";
import { createLateness } from "./lateness.js";

const clampTo = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function createDrawClock({ tickMs, cfg = DRAW }){
  const late = createLateness(tickMs, cfg);
  let clock = null, wall = 0, pull = 0, newest = null;
  const at = (ms) => clock + Math.max(0, ms - wall) / tickMs * (1 + pull);
  function restart(t, ms){ late.reset(t, ms); clock = t - cfg.minLag; wall = ms; pull = 0; newest = t; }
  /** tick t ran at ms -> true when the clock started afresh (the first tick, the world back in
      time or far ahead: another maze, a stalled tab) */
  function seen(t, ms){
    if (newest === null || t < newest || t - newest > cfg.snapTicks){ restart(t, ms); return true; }
    if (t === newest) return false;
    newest = t;
    const err = late.seen(t, ms) - at(ms);
    if (Math.abs(err) > cfg.snapTicks){ clock = Math.min(t, at(ms) + err); wall = Math.max(wall, ms); pull = 0; return true; }
    pull = clampTo(err * cfg.gain, -cfg.maxAdj, cfg.maxAdj);
    return false;
  }
  /** the frame at ms -> the tick (fractional) to draw; null before the first tick. live: false =
      the world stands, the newest tick is the last word (no running on) */
  function advance(ms, live = true){
    if (clock === null) return null;
    clock = Math.min(at(ms), newest + (live ? cfg.coastTicks : 0));
    wall = Math.max(wall, ms);
    return clock;
  }
  return { seen, advance, now: () => clock, newest: () => newest, lag: () => late.lag() };
}
