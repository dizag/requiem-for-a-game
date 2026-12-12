// src/app/smooth.js — the drawn frame between two ticks. The world moves in
// ticks (TICK ms), the screen draws at its own rate (60 Hz and more): drawn
// as is, the maze would stand for 2-3 frames and then jump. Here the heroes
// and the ghosts (and so the camera, which sits on my hero) are drawn on the
// way between the ticks kept, by a clock of its own that runs one tick behind
// the newest one at the screen's pace. A tick that comes a little early or late
// (a frame sees it only at its next paint; the relay sends them in bursts)
// does not restart the way, which twitched the drawing at every tick (owner
// 2026-12-12: the ring under the boat): the clock only runs a little faster or
// slower (at most maxAdj) until it is one tick behind again; more than snapTicks
// off, it jumps there. Only the drawing: the world, the HUD and the wire never
// see it. A move longer than maxStep cells (a portal, a respawn, a hop) is drawn
// at once, and so is anything after the world went back in time (a reset, a hydrate).
//   o.tickMs: a tick in ms; o.maxStep: cells (|dx| + |dy|); o.now(): ms
//   o.keep: ticks kept (default 8); o.gain, o.maxAdj, o.snapTicks: the clock's pull
export function createSmoother({ tickMs, maxStep, now, keep = 8, gain = 0.1, maxAdj = 0.25, snapTicks = 4 }){
  let kept = [], clock = null, wall = 0, pull = 0;  // kept: [{t, v}] oldest first; clock: in ticks
  const near = (p, c) => !!p && !!c && Math.abs(c.x - p.x) + Math.abs(c.y - p.y) <= maxStep;
  // the newest actor c, drawn on its way from p to q (two kept ticks); a long move: c as is
  const mix = (p, q, c, k) => (near(p, q) && near(q, c) ? Object.assign({}, c, { x: p.x + (q.x - p.x) * k,
                                                                                 y: p.y + (q.y - p.y) * k }) : c);
  const along = (a, b, cur, k) => (a && b ? cur.map((c, i) => mix(a[i], b[i], c, k)) : cur);
  const clampTo = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  // a new tick: kept; the clock's error read here (it should stand one tick behind it)
  function arrive(v, t){
    kept.push({ t, v });
    if (kept.length > keep) kept.shift();
    const err = (t - 1) - clock;
    if (Math.abs(err) > snapTicks) { clock = t - 1; pull = 0; }
    else pull = clampTo(err * gain, -maxAdj, maxAdj);
  }

  /** v: this frame's View of the world at tick t -> {view, alpha} to draw */
  function frame(v, t){
    const ms = now(), last = kept.length ? kept[kept.length - 1] : null;
    if (!last || t < last.t){                     // the start, or back in time: as is
      kept = [{ t, v }]; clock = t - 1; wall = ms; pull = 0;
      return { view: v, alpha: 1 };
    }
    clock += (ms - wall) / tickMs * (1 + pull); wall = ms;
    if (t > last.t) arrive(v, t); else last.v = v;
    clock = Math.min(clock, t);                   // never past the newest tick
    if (kept.length < 2) return { view: v, alpha: 1 };
    let i = 0;
    while (i < kept.length - 2 && kept[i + 1].t <= clock) i++;
    const a = kept[i], b = kept[i + 1], k = clampTo((clock - a.t) / (b.t - a.t), 0, 1);
    return { view: Object.assign({}, v, { heroes: along(a.v.heroes, b.v.heroes, v.heroes, k),
                                          ghosts: along(a.v.ghosts, b.v.ghosts, v.ghosts, k) }),
             alpha: k };
  }
  return { frame };
}
