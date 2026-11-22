// src/core/sim/cells-at.js — what a cell holds: the kind a plugin claims
// (w.kindAt, the spawn layer's cell.kind) and w.at(x, y), the cell's
// [layer, kind] list in cells.json enterOrder. Pure: no rnd.
"use strict";
import { CELLS, CELL_KINDS } from "../cells.js";
import { own, keyOf as cellAt } from "../machine/util.js";

// c: {w, MACH, COLS, ROWS}; sets w.kindAt, w.at; throws when cells.json
// enterOrder names a layer with no asker
function installCellsAt(c){
  const { w, MACH, COLS, ROWS } = c;
  // видът на клетка според добавките (spawn layer cell.kind: a plugin's row,
  // e.g. towers' "tower"), иначе undefined. Pure: no rnd. One claim at most:
  // two active states with a cell.kind row for the same cell throw (no
  // last-plugin-wins). It is checked here, at the cell: two plugins' rows
  // under different states may well be exclusive, which only the cell tells
  // (the same state's row twice already throws at load: a duplicate leaf).
  const KIND_STATES = MACH.rowStates("spawn", "cell", "kind");
  const CLAIM = {
    0: () => undefined,
    1: (cell) => MACH.value("spawn", "cell", "kind", w, cell),
  };
  const claimedTwice = (cell, by) => {
    throw new Error("cell " + cell.key + " claimed twice: " + by.join(", "));
  };
  function kindAt(key){
    const cell = { key }, by = MACH.states(w, cell, KIND_STATES);
    return (CLAIM[by.length] ?? claimedTwice)(cell, by);
  }
  w.kindAt = kindAt;
  // cells-as-data Task 3: w.at(x, y) -> [[layer, kind], ...] what the cell
  // holds, in cells.json enterOrder, a layer that holds nothing left out;
  // a cell off the map holds only the wall terrain.
  // One asker per enterOrder name: (key, x, y) -> its kind | undefined.
  // item: the kind a plugin claims (kindAt), else the energizer.
  const AT_ASK = {
    terrain: (key, x, y) => CELL_KINDS.terrainName[w.maze[y * COLS + x]],
    dot:     (key) => (w.dots.has(key) ? "dot" : undefined),
    item:    (key) => kindAt(key) ?? (w.energ.has(key) ? "energizer" : undefined),
  };
  const noAsker = CELLS.enterOrder.filter((layer) => !own.call(AT_ASK, layer));
  if (noAsker.length)
    throw new Error("createWorld: cells.json enterOrder has no asker for " + noAsker.join(", "));
  // off the map: the terrain the parse fills a short row with (wall; the
  // passage grid shuts it for every actor), nothing else — no wrap to the
  // next row
  const OFF_ASK = { terrain: () => CELL_KINDS.terrainName[CELL_KINDS.wallCode] };
  const nothing = () => undefined;
  const AT_ORDER = CELLS.enterOrder.map((layer) => [layer, AT_ASK[layer], OFF_ASK[layer] ?? nothing]);
  const inMap = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;
  w.at = (x, y) => {
    const on = inMap(x, y), key = on ? cellAt(x, y) : undefined, out = [];
    for (const [layer, ask, off] of AT_ORDER){
      const kind = on ? ask(key, x, y) : off(key, x, y);
      if (kind !== undefined) out.push([layer, kind]);
    }
    return out;
  };
}

export { installCellsAt };
