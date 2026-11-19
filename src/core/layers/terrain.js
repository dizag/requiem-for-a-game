// terrain — walls, ghost house (spawn cells), reachable set. STATIC: every
// peer builds it from the same opts (seed or layout file), so it is not
// carried in a snapshot. serialize() carries only its checksum; restore()
// refuses a snapshot taken on a different maze (check runs before any write).
// `reach` is derived from maze + start cell and is not in the checksum.
// Cell kinds in `maze` (CELL): 0 open (floor), 1 wall, 2 PORTAL; the codes
// are src/config/cells.json terrain. Which cells an actor may enter is not
// decided here: the passage layer (src/config/layers/passage.json) answers
// per (actor, terrain kind), and src/core/cells.js passageGrid builds the
// grid the world reads (w.canEnter, w.openFor, w.cell). PORTAL is reserved
// (B0 T8, world of mazes): no layout writes it yet, and its passage row is
// shut for every actor until a later phase gives it a meaning.
import { fnv1a } from "../hash.js";

const CELL = Object.freeze({ OPEN: 0, WALL: 1, PORTAL: 2 });

const id = "terrain", kind = "STATIC", deps = [];
const fields = ["maze", "gsawns", "reach"];

function init(w){
  w.layerState.terrain = { maze: new Uint8Array(w.COLS * w.ROWS), gsawns: null, reach: null };
}
function checksum(w){
  const t = w.layerState.terrain;
  return fnv1a(w.COLS + "x" + w.ROWS + ":" + t.maze.join("") + "|" + JSON.stringify(t.gsawns));
}
function serialize(w){ return { cols: w.COLS, rows: w.ROWS, sum: checksum(w) }; }
function check(w, json){
  if (!json || json.cols !== w.COLS || json.rows !== w.ROWS || json.sum !== checksum(w))
    throw new Error("restore: terrain — снапът е от друг лабиринт");
}
function restore(){ /* STATIC: nothing to load; check() already verified it */ }

export { CELL, id, kind, deps, fields, init, serialize, check, restore, checksum };
