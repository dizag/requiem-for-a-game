// ghost-orders/acts.js — the logic of an ordered ghost's answer: the named
// tests and acts that src/config/decisions/ghost-orders.json's rows name
// (one table per order act). Each gets ctx c = {w, g, o, h}: the world, the
// ghost, its order {ev, act, cell, hero} and the order's hero (w.heroes[o.hero]).
// An act gives what the hook ghostOrder answers: a cell key, -2 = roam (the
// core's random-walk step), null = no answer (the template / walk decide).
// hold: within GHOST_ROAM BFS steps of the point the ghost roams; one step
// past that ring it steps straight back in (an adjacent cell, which the core
// takes even as a reverse); farther out it steers to the point. Without the
// step back the core's steering, which avoids reversing, would carry a ghost
// that roamed out along a corridor far away before it loops back.
// Pure: no state change, no w.rnd(), no DOM, no time. Cheap: the core asks
// it at every decision and from the "!ordered" state check at every substep (speed layer); each BFS here is
// bounded by GHOST_ROAM + 1 steps.
import { bfs, key } from "../ghost-patrol/index.js";

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const xy = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const roam = c => c.w.numbers.GHOST_ROAM;
// BFS steps from the order's point, up to `depth`
const fromPoint = (c, depth) => bfs(c.w, (c.o.cell / 1000) | 0, c.o.cell % 1000, null, depth);

export const TESTS = Object.freeze({
  // the ghost is within GHOST_ROAM BFS steps of its point
  nearPoint: (c) => bfs(c.w, ...xy(c.g), null, roam(c)).has(c.o.cell),
  // the ghost is exactly one step outside that ring
  atRingEdge: (c) => fromPoint(c, roam(c) + 1).get(key(...xy(c.g))) === roam(c) + 1,
  heroGone: (c) => !c.h || !c.h.alive,
});

export const ACTS = Object.freeze({
  roam: () => -2,
  // the first neighbour (DIRS order) back inside the ring
  stepBack: (c) => {
    const [gx, gy] = xy(c.g), ring = fromPoint(c, roam(c));
    const d = DIRS.find(([dx, dy]) => ring.has(key(gx + dx, gy + dy)));
    return key(gx + d[0], gy + d[1]);
  },
  goToPoint: (c) => c.o.cell,
  none: () => null,
  heroCell: (c) => key(...xy(c.h)),
  fleeCell: (c) => c.w.fleeCell(c.g, c.h),
});
