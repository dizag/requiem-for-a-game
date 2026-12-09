// parcels.js — economy plan 2026-11-21, Task 2: the package cells of the
// mission plugin (w.parcels, a cell-key set; the artifacts' piles are w.artFloor).
// Pure cell helpers over the maze: no rnd, no time, no DOM.
//   nearestFree(w, x, y) -> {x, y} | null: a breadth-first walk from (x, y)
// in the core's DIRS order (N E S W); the first free cell it meets. Free
// (pre-flight F9): floor terrain, reachable (w.reach, as spawn.js), nothing
// in the cell's item layer (no energizer, artifact pile, package or a kind a
// plugin claims) and no mark (not a tower cell; a portal is not floor).
// Dots are allowed. The walk steps from an open cell only onto open cells
// (it follows the corridors); from a wall cell onto any cell of the map, so
// a start on a wall crosses the wall block to the nearest corridor.
//   placeAt(w, x, y): nearestFree, then the cell joins w.parcels.
//   takeAt(w, x, y) -> boolean: the package on (x, y) is gone (it was there).
import { DIRS } from "../../core/units.js";
import { keyOf } from "../../core/machine/util.js";
import { dropCell } from "../../core/machine/nest.js";

const inMap = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;
const FLOOR = "floor";
// what w.at(x, y) says about one layer of the cell (undefined: nothing)
const layerKind = (w, x, y, layer) => (w.at(x, y).find(([l]) => l === layer) ?? [])[1];

// a free cell: every check holds (all of them, no order)
const FREE = Object.freeze([
  (w, x, y) => layerKind(w, x, y, "terrain") === FLOOR,
  (w, x, y) => dropCell(w, x, y),
  (w, x, y) => layerKind(w, x, y, "item") === undefined,
  (w, x, y) => !w.towerCells.includes(keyOf(x, y)),
]);
const isFree = (w, x, y) => FREE.every(ok => ok(w, x, y));

// by "the cell the walk stands on is open": may it step onto (nx, ny)
const STEP = {
  true:  (w, nx, ny) => w.cell(nx, ny),
  false: () => true,
};

function nearestFree(w, x, y){
  const seen = new Set([keyOf(x, y)]), q = [[x, y]];
  for (let i = 0; i < q.length; i++){
    const [cx, cy] = q[i];
    if (isFree(w, cx, cy)) return { x: cx, y: cy };
    const step = STEP[w.cell(cx, cy)];
    for (const [dx, dy] of DIRS){
      const nx = cx + dx, ny = cy + dy, k = keyOf(nx, ny);
      if (!inMap(w, nx, ny) || seen.has(k) || !step(w, nx, ny)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return null;
}

// by "a free cell was found": it joins the set
const PLACE = {
  true:  (w, c) => { w.parcels.add(keyOf(c.x, c.y)); return c; },
  false: () => null,
};
function placeAt(w, x, y){
  const c = nearestFree(w, x, y);
  return PLACE[c !== null](w, c);
}

const takeAt = (w, x, y) => w.parcels.delete(keyOf(x, y));

export { nearestFree, placeAt, takeAt, inMap };
