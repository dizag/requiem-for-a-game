// nest.js — where a drop may land (owner 2026-12-09: "a quest item landed
// inside a wall"). The ghost house is reachable through its door, so the old
// floor rules ("floor terrain, reachable") let piles, packages and random
// pickups land inside it, behind its walls. The nest (w.nest, sim.js) is the
// house: every open cell of the map that is not a lane ("-" or "G", never a
// dot, energizer or start) inside the ghost starts' box grown by one cell.
// dropCell: in the map, the hero reaches it, not the nest. Every floor rule
// asks it: the artifacts piles (floor.js), the mission packages
// (parcels.js), the random pickups (spawn.js). Pure.
import { keyOf } from "./util.js";

const GROW = 1;   // cells the ghost starts' box grows by (the house's walls and door)

// the nest of a parsed map L, as keyOf keys; lanes: dots, energizers, starts
function nestOf(L, open){
  const lanes = new Set([...L.dots, ...L.energ, ...L.pawns.map(([x, y]) => keyOf(x, y))]);
  const xs = L.gsawns.map(([x]) => x), ys = L.gsawns.map(([, y]) => y);
  const out = new Set();
  for (let y = Math.min(...ys) - GROW; y <= Math.max(...ys) + GROW; y++)
    for (let x = Math.min(...xs) - GROW; x <= Math.max(...xs) + GROW; x++)
      if (open(x, y) && !lanes.has(keyOf(x, y))) out.add(keyOf(x, y));
  return out;
}

const inMap = (w, x, y) => x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS;
const dropCell = (w, x, y) =>
  inMap(w, x, y) && w.reach.has(y * w.COLS + x) && !w.nest.has(keyOf(x, y));

export { nestOf, dropCell };
