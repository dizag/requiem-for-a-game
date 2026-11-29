// src/app/smooth.js — the drawn frame between two ticks. The world moves in
// ticks (TICK ms), the screen draws at its own rate (60 Hz and more): drawn
// as is, the maze would stand for 2-3 frames and then jump. Here the heroes
// and the ghosts (and so the camera, which sits on my hero) are drawn on the
// way from their place at the previous tick to the one at this tick, by the
// time passed since this tick came. Only the drawing: the world, the HUD and
// the wire never see it. A move longer than maxStep cells (a portal, a
// respawn, a hop) is drawn at once, and so is anything after the world went
// back in time (a reset, a hydrate).
//   o.tickMs: a tick in ms; o.maxStep: cells (|dx| + |dy|); o.now(): ms
export function createSmoother({ tickMs, maxStep, now }){
  let tick = null, at = 0, last = null, prev = null;
  const near = (p, c) => !!p && !!c && Math.abs(c.x - p.x) + Math.abs(c.y - p.y) <= maxStep;
  const mix = (p, c, k) => (near(p, c) ? Object.assign({}, c, { x: p.x + (c.x - p.x) * k,
                                                                 y: p.y + (c.y - p.y) * k }) : c);
  const along = (was, cur, k) => (was ? cur.map((c, i) => mix(was[i], c, k)) : cur);
  /** v: this frame's View of the world at tick t -> {view, alpha} to draw */
  function frame(v, t){
    if (t !== tick){
      prev = tick !== null && t > tick ? last : null;
      tick = t; at = now();
    }
    last = v;
    if (!prev) return { view: v, alpha: 1 };
    const k = Math.min(1, Math.max(0, (now() - at) / tickMs));
    return { view: Object.assign({}, v, { heroes: along(prev.heroes, v.heroes, k),
                                          ghosts: along(prev.ghosts, v.ghosts, k) }),
             alpha: k };
  }
  return { frame };
}
