// corridor.js — a short walk along a corridor (owner 2026-12-08: POSITION's
// spread and the ghosts' personalities). Pure geometry on w.cell: no state,
// no w.rnd(), no DOM.
//   corridorEnd(w, x, y, d, max) -> cell key | null
//     one step from (x, y) in direction d (a DIRS index), then on through
//     corridors (exactly 2 open neighbours: the way on is the one not back),
//     at most `max` steps in all; it stops at a junction, a dead end or after
//     `max` steps. null = the first step is closed.
//   openDirs(w, x, y) -> the open directions of (x, y), DIRS order.
import { DIRS, HALF_TURN } from "../../core/units.js";
import { keyOf } from "../../core/machine/util.js";

const opp = d => (d + HALF_TURN) % DIRS.length;
const HEADINGS = DIRS.map((_, d) => d);
const openDirs = (w, x, y) => HEADINGS.filter(d => w.cell(x + DIRS[d][0], y + DIRS[d][1]));

// the way on from a cell by its count of open neighbours: -1 = stop here
const stop = () => -1;
const ON = [stop, stop, (open, from) => open.find(d => d !== from), stop, stop];

function corridorEnd(w, x, y, d, max){
  if (!(d >= 0 && d < DIRS.length) || !w.cell(x + DIRS[d][0], y + DIRS[d][1])) return null;
  let cx = x + DIRS[d][0], cy = y + DIRS[d][1], from = opp(d);
  for (let s = 1; s < max; s++){
    const nd = ON[openDirs(w, cx, cy).length](openDirs(w, cx, cy), from);
    if (nd < 0) break;
    cx += DIRS[nd][0]; cy += DIRS[nd][1]; from = opp(nd);
  }
  return keyOf(cx, cy);
}

export { corridorEnd, openDirs };
