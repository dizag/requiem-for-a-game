// blast.js — bombs spec 2026-11-18, Task 4 (artifacts T7: moved from the
// bombs plugin): the cross a bomb burns (Ruling 9). Pure geometry over the
// maze: no state, no rnd, no DOM.
//   blastCells(w, key, range): the bomb's own cell, then one ray per
// direction in the core's DIRS order (N E S W), each up to `range` cells.
// A ray stops before the first wall and at the map edge (w.cell is false
// off the map: no tunnel wrap). Other bombs, boxes, dots, energizers and
// towers do not stop it.
import { DIRS } from "../../core/units.js";
import { keyOf, keyXY } from "../../core/machine/util.js";

// the first step of a ray (the bomb's own cell is step 0)
const FIRST = 1;

// the open cells of one ray from (x, y) along [dx, dy]; the loop's stop is
// the cell itself: open and within range goes on, anything else ends it
function ray(w, x, y, [dx, dy], range){
  const out = [];
  for (let i = FIRST; i <= range && w.cell(x + dx * i, y + dy * i); i++)
    out.push(keyOf(x + dx * i, y + dy * i));
  return out;
}

export function blastCells(w, key, range){
  const [x, y] = keyXY(key);
  return [key, ...DIRS.flatMap(d => ray(w, x, y, d, range))];
}
