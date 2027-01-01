// src/core/sim/layout.js — the map text parse (maps-are-data,
// cells-as-data): text -> {COLS, ROWS, maze, ...one list per cells.json
// lists key}; a bad map throws.
"use strict";
import MAPS from "../../config/maps.json" with { type: "json" };
import { CELL_KINDS } from "../cells.js";
import { MIN_COLS, MIN_ROWS, MIN_LAYOUT_DOTS } from "../units.js";

/* ---------- the map (maps-are-data, cells-as-data) --------------------
   Every world is built from a map text: rows of symbols; a line starting
   with ';' and an empty line are comments. Each symbol is one cell; its kind
   comes from the legend (src/config/maps.json "legend"), and
   src/config/cells.json says what each kind is (compiled by cells.js into
   CELL_KINDS): its terrain (the code in the maze bytes) and the lists of the
   parse that take the cell — its pickup's list (maps.json pickupSets), its
   start's, its mark's, in that order; the parse has one list per cells.json
   lists key, whose value gives the list's item shape (compileCells itemOf).
   A tower cell also holds an energizer (lists energ and towers): in classic it is an energizer; in conquest the towers plugin's
   layer claims it (the spawn row cell.kind) and the interaction row takeTower
   takes it. A row shorter than the widest is wall to its end (wallCode). Same
   text + same code = a bit-identical world everywhere; only the seed travels
   the net, the map is a shared file. A bad map throws (no fallback: generated
   mazes are gone). */
const layoutKind = (legend, c, x, y, kinds) => {
  const name = Object.hasOwn(legend, c) ? legend[c] : undefined;
  if (name === undefined)
    throw new Error("map: unknown symbol " + JSON.stringify(c) + " at (" + x + ", " + y + ")");
  if (!Object.hasOwn(kinds.kinds, name))
    throw new Error("map: legend kind " + JSON.stringify(name) + " of " + JSON.stringify(c) + " is unknown");
  return kinds.kinds[name];
};
// the parse's checks: [failed?, why]; every failed one goes in the error
const LAYOUT_CHECKS = [
  [(L) => L.ROWS < MIN_ROWS || L.COLS < MIN_COLS,
   "map: smaller than " + MIN_COLS + "x" + MIN_ROWS],
  [(L) => L.pawns.length === 0, "map: no hero start"],
  // review M10: one P — the hero start is one cell (PSX/PSY); a second P
  // is a load error, not silently the first in row-major order
  [(L) => L.pawns.length > 1, "map: more than one hero start"],
  [(L) => L.gsawns.length === 0, "map: no ghost start"],
  // the centre portal (gates plugin): none, or one cell
  [(L) => (L.gates || []).length > 1, "map: more than one centre portal"],
  [(L) => L.dots.length < MIN_LAYOUT_DOTS, "map: fewer than " + MIN_LAYOUT_DOTS + " dots"],
];
// text -> {COLS, ROWS, maze, ...one list per cells.json lists key} (today:
// dots, energ, towers, pawns, gsawns); throws on a bad map. legend: symbol ->
// kind (default: the config's); kinds: the compiled cells (cells.js
// compileCells, default CELL_KINDS)
function parseLayout(text, legend = MAPS.legend, kinds = CELL_KINDS){
  if (typeof text !== "string") throw new Error("map: the layout must be text");
  const rows = text.split("\n").map(r => r.replace(/\r$/, ""))
                  .filter(r => r.trim() !== "" && r[0] !== ";");
  const ROWS = rows.length;
  const COLS = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const maze = new Uint8Array(COLS * ROWS).fill(kinds.wallCode);
  const L = { COLS, ROWS, maze };
  for (const list of kinds.lists) L[list] = [];
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < rows[y].length; x++){
      const k = layoutKind(legend, rows[y][x], x, y, kinds);
      maze[y * COLS + x] = k.code;
      for (const list of k.lists) L[list].push(kinds.itemOf[list](x, y));
    }
  const whys = LAYOUT_CHECKS.filter(([failed]) => failed(L)).map(([, why]) => why);
  if (whys.length) throw new Error(whys.join("; "));
  return L;
}

export { parseLayout };
