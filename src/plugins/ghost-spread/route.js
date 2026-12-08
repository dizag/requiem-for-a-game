// route.js — the first step of a ghost's way to a cell (owner 2026-12-08:
// no two ghosts on one path). The core steers a ghost to a far cell by the
// plain distance from that cell, where every exit of a ghost that just
// walked away from its target ties (each exit's shortest way leads back
// through the ghost's own cell) and the tie goes to the first direction —
// the same one for every ghost: they walked off side by side. Here the way
// never goes back through the ghost's own cell, a tie goes by the ghost's
// colour index, and an exit another ghost has just taken (./crowd.js) costs
// SPREAD_DETOUR steps more, so the one behind goes round another way when
// that is not much longer.
//   stepTo(w, g, k) -> the neighbour cell to step to (a cell key), or k when
//     k is the ghost's own cell or next to it, or no exit leads to it
//     without turning back (then the core steers, a half turn too).
// Pure: no w.rnd(), no DOM, no world state. The distances from a cell are
// kept per world for one tick (the maze never changes; dropped with the
// tick only to stay small) and never reach a hash or a snapshot.
import { DIRS } from "../../core/units.js";
import { cellOf, keyOf, keyXY } from "../../core/machine/util.js";
import { taken, exitsOf } from "./crowd.js";

const FIELDS = new WeakMap();
function fieldsOf(w){
  let e = FIELDS.get(w);
  if (!e || e.tick !== w.tick){ e = { tick: w.tick, at: new Map() }; FIELDS.set(w, e); }
  return e.at;
}

// steps to cell `to` from every cell, never through the cell `wall`
function field(w, to, wall){
  const dist = new Map([[to, 0]]);
  let fr = [keyXY(to)];
  for (let d = 1; fr.length; d++){
    const next = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = keyOf(x + dx, y + dy);
        if (k === wall || dist.has(k) || !w.openFor.ghost(x + dx, y + dy)) continue;
        dist.set(k, d); next.push([x + dx, y + dy]);
      }
    fr = next;
  }
  return dist;
}
function fieldTo(w, to, wall){
  const at = fieldsOf(w), id = to + ":" + wall;
  if (!at.has(id)) at.set(id, field(w, to, wall));
  return at.get(id);
}

// an exit's price by "another ghost has just taken it"
const PRICE = { true: w => w.numbers.SPREAD_DETOUR, false: () => 0 };

function stepTo(w, g, k){
  const c = cellOf(g), here = keyOf(c.x, c.y);
  const [kx, ky] = keyXY(k);
  if (Math.abs(kx - c.x) + Math.abs(ky - c.y) <= 1) return k;   // there, or next to it: straight in
  const steps = fieldTo(w, k, here);
  const next = d => keyOf(c.x + DIRS[d][0], c.y + DIRS[d][1]);
  let best = k, cost = Infinity;
  for (const d of exitsOf(w, g)){
    const far = steps.get(next(d));
    if (far === undefined) continue;
    const p = far + PRICE[taken(w, g, d, w.numbers.SPREAD_SIGHT)](w);
    if (p < cost){ cost = p; best = next(d); }
  }
  return best;
}

export { stepTo };
