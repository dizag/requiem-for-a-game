// plugins/gates/way-out.js — the way out of the centre portal: its heading,
// its cells, and the ship that is still on it. Reads the world only.
import { DIRS } from "../../core/units.js";
import { keyOf, keyXY, cellKey, shieldOn } from "../../core/machine/util.js";

const centreKey = (w) => keyOf(w.entryCell[0], w.entryCell[1]);

// the heading from cell (x, y) along the shortest way out of the ghost house
function wayOut(w, who, key){
  const [x, y] = keyXY(key), open = w.openFor[who];
  const q = [[x, y, null]], met = new Set([key]);
  for (let i = 0; i < q.length; i++){
    const [cx, cy, first] = q[i];
    if (first !== null && !w.nest.has(keyOf(cx, cy))) return first;
    DIRS.forEach(([dx, dy], d) => {
      const nx = cx + dx, ny = cy + dy, k = keyOf(nx, ny);
      if (met.has(k) || !open(nx, ny)) return;
      met.add(k); q.push([nx, ny, first === null ? d : first]);
    });
  }
  return 0;
}

// the cells straight ahead of the centre portal, it too, up to the first
// crossing outside the house (that one not): nothing turns a ship there
function cellsAhead(w, d){
  const [dx, dy] = DIRS[d], open = w.openFor.hero, out = new Set();
  const crossing = (x, y) => !w.nest.has(keyOf(x, y)) && (open(x + dy, y + dx) || open(x - dy, y - dx));
  for (let [x, y] = w.entryCell; open(x, y) && !crossing(x, y); x += dx, y += dy) out.add(keyOf(x, y));
  return out;
}

/* owner 2027-01-01: a ship always leaves the centre portal straight ahead.
   true: hero h takes no turn now: it waits in the portal, or has just been
   let go and is still on the way out; or the turn was pressed in the portal
   (seen: the junction of the press) and came after that. A ship that flies
   through the house later has no spawn shield, or another heading. */
function keepsAhead(w, h, seen){
  const key = centreKey(w), here = cellKey(h);
  if (h.rest > 0) return here === key;
  if (!shieldOn(w, h)) return false;
  if (seen && keyOf(seen[0], seen[1]) === key) return true;
  const d = wayOut(w, "hero", key);
  return h.h === d && cellsAhead(w, d).has(here);
}

export { centreKey, wayOut, keepsAhead };
