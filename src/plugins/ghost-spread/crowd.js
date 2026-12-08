// crowd.js — which ghost walks right in front of which (owner 2026-12-08:
// the ghosts must not walk together, in pairs or in one file). Pure geometry
// on the ghosts' places and headings: no state, no w.rnd(), no DOM.
//   taken(w, g, d, reach) -> bool
//     another living ghost walks from g's place in direction d (a DIRS
//     index) with that same heading: in g's own lane, at most `reach` cells
//     ahead with no wall between. Two ghosts on the very same spot: the
//     lower colour index leads, the higher one sees the way as taken.
//   trailing(w, g) -> bool   g walks right behind another one: taken, on its
//     own heading, within SPREAD_GAP cells.
//   crowded(w) -> bool      the world has ghosts on a maze (a bare test
//     world has neither: there this plugin answers nothing of its own).
//   exitsOf(w, g) -> the open directions from g's cell, the way on first:
//     without the way back (unless that is the only one), in an order that
//     starts at g's colour index, so that two ghosts never break a tie alike.
import { DIRS, HALF_TURN, SCALE } from "../../core/units.js";
import { cellOf } from "../../core/machine/util.js";

const open = (w, x, y) => w.openFor.ghost(x, y);
const valid = d => d >= 0 && d < DIRS.length;

// how many cells are open in a row from (x, y) in direction d, at most `reach`
function runOf(w, x, y, d, reach){
  let n = 0;
  while (n < reach && open(w, x + DIRS[d][0] * (n + 1), y + DIRS[d][1] * (n + 1))) n++;
  return n;
}

// o is in front of g in direction d, within `far` mc: by "along" (how far in
// front), 0 = the same spot (then the lower colour index is the one in front)
const leads = (g, o, along) => along > 0 || (along === 0 && o.ci < g.ci);
function inFront(g, o, d, far){
  const dx = o.x - g.x, dy = o.y - g.y;
  const across = Math.abs(dx * DIRS[d][1]) + Math.abs(dy * DIRS[d][0]);
  const along = dx * DIRS[d][0] + dy * DIRS[d][1];
  return across === 0 && along <= far && leads(g, o, along);
}

function taken(w, g, d, reach){
  if (!valid(d)) return false;
  const c = cellOf(g), far = runOf(w, c.x, c.y, d, reach) * SCALE;
  return w.ghosts.some(o => o !== g && !o.eaten && o.h === d && inFront(g, o, d, far));
}

// a world with ghosts on a maze (a bare test world has no crowd)
const crowded = w => !!(w.numbers && w.openFor && w.ghosts);
const trailing = (w, g) => crowded(w) && taken(w, g, g.h, w.numbers.SPREAD_GAP);

function exitsOf(w, g){
  const c = cellOf(g), back = valid(g.h) ? (g.h + HALF_TURN) % DIRS.length : -1;
  const all = DIRS.map((_, i) => (i + g.ci) % DIRS.length)
    .filter(d => open(w, c.x + DIRS[d][0], c.y + DIRS[d][1]));
  const on = all.filter(d => d !== back);
  return on.length ? on : all;
}

export { taken, trailing, exitsOf, crowded };
