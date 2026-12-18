// src/app/smooth.js — the drawn frame between two ticks. The world moves in
// ticks (TICK ms), the screen draws at its own rate (60 Hz and more): drawn
// as is, the maze would stand for 2-3 frames and then jump. Here the heroes
// and the ghosts (and so the camera, which sits on my hero) are drawn on the
// way between the ticks kept, by a clock of its own that runs behind the
// newest tick at the screen's pace. A tick that comes a little early or late
// does not restart the way (owner 2026-12-12: the ring under the boat): the
// clock only runs a little faster or slower (at most maxAdj); more than
// snapTicks off, it jumps. How far behind: one tick when ticks come evenly;
// when they come unevenly (wifi, a phone; owner 2026-12-12: the map stutters a
// little) as far as the latest of the last ones came late (smooth-late.js), or the
// clock would reach the newest tick and stop the maze until the next one came.
// Only the drawing: the world, the HUD and the wire never see it. A move longer
// than maxStep cells (a portal, a respawn, a hop) is drawn at once, and so is
// anything after the world went back in time (a reset, a hydrate) or far ahead (another maze).
//   o.tickMs: a tick in ms; o.maxStep: cells (|dx| + |dy|); o.now(): ms; o.cfg: SMOOTH
//   o.bend(hero, i, t, clock): optional, hero i's place at tick t as it should be drawn at the
//     drawing's clock (my hero's turn taken at the press: own-turn.js); none = as the world has it
import { SMOOTH } from "../config/smooth.js";
import { createLateness } from "./smooth-late.js";

export function createSmoother({ tickMs, maxStep, now, cfg = SMOOTH, bend = null }){
  let kept = [], clock = null, wall = 0, pull = 0;  // kept: [{t, v}] oldest first; clock: in ticks
  const late = createLateness(tickMs, cfg);
  const near = (p, c) => !!p && !!c && Math.abs(c.x - p.x) + Math.abs(c.y - p.y) <= maxStep;
  // the newest actor c, drawn on its way from p to q (two kept ticks); a long move: c as is. Only p -> q
  // counts: c is lag ticks ahead, more than maxStep away on a fast map, and drawn as is every other frame
  // it made the ring under the boat chop after each map change (owner 2026-12-13)
  const mix = (p, q, c, k) => (near(p, q) ? Object.assign({}, c, { x: p.x + (q.x - p.x) * k,
                                                                  y: p.y + (q.y - p.y) * k }) : c);
  const along = (a, b, cur, k) => (a && b ? cur.map((c, i) => mix(a[i], b[i], c, k)) : cur);
  const clampTo = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  // the heroes of a kept tick, each where it should be drawn (o.bend)
  const heroesAt = (hs, t) => (bend && hs ? hs.map((h, i) => bend(h, i, t, clock)) : hs);

  // a new tick, seen at ms: kept; the clock's error read here (where it should stand: smooth-late.js)
  function arrive(v, t, ms){
    kept.push({ t, v });
    if (kept.length > cfg.keep) kept.shift();
    const err = late.seen(t, ms) - clock;
    if (Math.abs(err) > cfg.snapTicks) { clock = Math.min(t, clock + err); pull = 0; }
    else pull = clampTo(err * cfg.gain, -cfg.maxAdj, cfg.maxAdj);
  }

  /** v: this frame's View of the world at tick t -> {view, alpha, at} to draw; at: the drawn tick
      (fractional), so a press knows what the screen showed (loop-seen.js) */
  function frame(v, t){
    const ms = now(), last = kept.length ? kept[kept.length - 1] : null;
    // the start, back in time, or far ahead (another maze, a stalled tab): as is, the lateness read afresh;
    // the old maze's ticks kept it at maxLag until they left its window
    if (!last || t < last.t || t - last.t > cfg.snapTicks){
      kept = [{ t, v }]; late.reset(t, ms); clock = t - cfg.minLag; wall = ms; pull = 0;
      return { view: v, alpha: 1, at: t };
    }
    clock += (ms - wall) / tickMs * (1 + pull); wall = ms;
    if (t > last.t) arrive(v, t, ms); else last.v = v;
    clock = Math.min(clock, t);                   // never past the newest tick
    if (kept.length < 2) return { view: v, alpha: 1, at: clock };
    let i = 0;
    while (i < kept.length - 2 && kept[i + 1].t <= clock) i++;
    const a = kept[i], b = kept[i + 1], k = clampTo((clock - a.t) / (b.t - a.t), 0, 1);
    return { view: Object.assign({}, v, { heroes: along(heroesAt(a.v.heroes, a.t), heroesAt(b.v.heroes, b.t), heroesAt(v.heroes, t), k),
                                          ghosts: along(a.v.ghosts, b.v.ghosts, v.ghosts, k) }),
             alpha: k, at: clock };
  }
  return { frame };
}
