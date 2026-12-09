// chase.js — a chaser's own way to the hero (owner 2026-12-09: in a maze
// nobody owns yet the four ghosts chased the hero down one shortest way, one
// behind the other). The core's chasing ghost (state chasing, its method
// chaseNearest) heads down the plain shortest way to the nearest hero; this
// row comes right after it and turns the ghost onto its own way there
// (./route.js stepTo: never back through its own cell, a tie by its colour
// index, an exit another ghost has just taken costs a detour). The hero is
// the one the core chases: the nearest alive one (Manhattan, the lower index
// on a tie) the ghosts do not ignore (w.ghostIgnores).
//   chaseOwn(w, g) -> nothing; g.h (and g.rest = 0) when its own way has a
//     next cell, else the core's heading stays.
// Pure: no w.rnd(), no DOM, no world state.
import { DIRS, SCALE } from "../../core/units.js";
import { cellOf, keyOf, keyXY } from "../../core/machine/util.js";
import { stepTo } from "./route.js";

const NOBODY = () => false;
const ignoresOf = w => (typeof w.ghostIgnores === "function" ? w.ghostIgnores : NOBODY);

function nearestHero(w, g){
  const c = cellOf(g), ignored = ignoresOf(w);
  let best = null, d = Infinity;
  for (const h of w.heroes){
    if (!h.alive || ignored(h)) continue;
    const dd = Math.abs(c.x * SCALE - h.x) + Math.abs(c.y * SCALE - h.y);
    if (dd < d){ d = dd; best = h; }
  }
  return best;
}

// the direction from cell c to its neighbour k; -1 = not a neighbour
function dirTo(c, k){
  const [x, y] = keyXY(k);
  return DIRS.findIndex(([dx, dy]) => c.x + dx === x && c.y + dy === y);
}

function chaseOwn(w, g){
  const h = nearestHero(w, g);
  if (h === null) return;
  const c = cellOf(g), at = cellOf(h);
  const d = dirTo(c, stepTo(w, g, keyOf(at.x, at.y)));
  if (d >= 0){ g.h = d; g.rest = 0; }
}

export { chaseOwn };
