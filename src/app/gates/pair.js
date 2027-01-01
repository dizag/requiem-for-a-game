// src/app/gates/pair.js — the two ends of a passage light up together
// (owner 2027-01-01): my ship near an edge portal wakes its other end in the
// neighbour maze, and a ship near the other end wakes mine — a warning that
// somebody may come. The net carries the sides ("N", "E" ...); this part
// turns them to portals and back. A picture only, the core never reads it.
import { sideOf } from "../../plugins/portals/cells.js";
import { createGateSight } from "./near.js";

const NO_NET = { nearGates: () => false, litGates: () => [] };

// the side my seat is parked at (choosing where to go), or undefined
export const parkedSide = (world, seat) => world.layerState?.portals?.parked?.[seat];

// each portal's side; the centre one has none
const sidesOf = (view) => {
  const board = { COLS: view.cols, ROWS: view.rows };
  return (view.plugins?.gates?.gates ?? []).map((g) => (g.centre ? undefined : sideOf(board, g.x, g.y)));
};

// net: the Net port, or null (solo)
export function createGatePair({ net }){
  const line = net?.nearGates ? net : NO_NET;
  const mine = createGateSight();   // my own ship only
  return {
    // near: a boolean per portal (near.js), for every ship of this maze
    // -> the same with the portals lit from the other side
    join(near, view, { numbers, parked }){
      const sides = sidesOf(view);
      const close = mine.step({ ...view, heroes: view.heroes.filter((h) => h.id === view.me) }, numbers);
      line.nearGates(sides.filter((s, i) => s && (close[i] || s === parked)));
      const lit = line.litGates();
      return near.map((on, i) => on || lit.includes(sides[i]));
    },
  };
}
