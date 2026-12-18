// src/app/track/cells.js — a world's open cells, copied: who may stand where, per kind of actor
// (hero, ghost), as plain bytes. Read from the world ONCE (its terrain never changes: core/sim.js
// builds the passage grid once per world); after that the copy answers and the world is not
// asked again — the drawing's corridors (ports/track.js open) call nothing in the world.
const KINDS = Object.freeze(["hero", "ghost"]);

/** w: a world (COLS, ROWS, canEnter(kind, cx, cy)) -> { open(kind, cx, cy) } on the copy */
export function cellsOf(w){
  const cols = w.COLS | 0, rows = w.ROWS | 0, grids = {};
  for (const kind of KINDS){
    const g = grids[kind] = new Uint8Array(cols * rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) g[y * cols + x] = w.canEnter(kind, x, y) ? 1 : 0;
  }
  const open = (kind, cx, cy) => cx >= 0 && cy >= 0 && cx < cols && cy < rows && !!grids[kind] && grids[kind][cy * cols + cx] === 1;
  return { open };
}
