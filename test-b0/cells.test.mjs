// cells.test.mjs — cells as data (2026-11-19, Task 1): src/config/cells.json
// says what each map kind puts in each layer (terrain code, the parse's
// lists); src/core/cells.js compiles it and sim.js parseLayout reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CELLS, CELL_KINDS, compileCells } from "../src/core/cells.js";
import { CELL } from "../src/core/layers/terrain.js";
import { keyOf } from "../src/core/machine/util.js";
import { MIN_COLS, MIN_ROWS, MIN_LAYOUT_DOTS } from "../src/core/units.js";
import { parseLayout } from "../src/core/index.js";

const MAPS = JSON.parse(fs.readFileSync(new URL("../src/config/maps.json", import.meta.url), "utf8"));
const PAC = fs.readFileSync(new URL("../mazes/maze-28x31.txt", import.meta.url), "utf8");

// the table sim.js had before cells.json (reference copy)
const OLD_KIND = {
  wall:       { open: false, lists: [] },
  open:       { open: true,  lists: [] },
  dot:        { open: true,  lists: ["dots"] },
  energizer:  { open: true,  lists: ["energ"] },
  heroStart:  { open: true,  lists: ["pawns"] },
  ghostStart: { open: true,  lists: ["gsawns"] },
  tower:      { open: true,  lists: ["energ", "towers"] },
};
const OLD_ITEM = { dots: keyOf, energ: keyOf, towers: keyOf,
                   pawns: (x, y) => [x, y], gsawns: (x, y) => [x, y] };
function oldParse(text, legend = MAPS.legend){
  const rows = text.split("\n").map(r => r.replace(/\r$/, ""))
                  .filter(r => r.trim() !== "" && r[0] !== ";");
  const ROWS = rows.length;
  const COLS = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const maze = new Uint8Array(COLS * ROWS).fill(1);
  const L = { COLS, ROWS, maze, dots: [], energ: [], towers: [], pawns: [], gsawns: [] };
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < rows[y].length; x++){
      const k = OLD_KIND[legend[rows[y][x]]];
      maze[y * COLS + x] = k.open ? 0 : 1;
      for (const list of k.lists) L[list].push(OLD_ITEM[list](x, y));
    }
  return L;
}

test("cells.json matches today's layout", () => {
  assert.deepEqual(CELLS.terrain, { floor: CELL.OPEN, wall: CELL.WALL, portal: CELL.PORTAL });
  const want = {
    wall:       { terrain: "wall",  code: 1, lists: [] },
    open:       { terrain: "floor", code: 0, lists: [] },
    dot:        { terrain: "floor", code: 0, lists: ["dots"] },
    energizer:  { terrain: "floor", code: 0, lists: ["energ"] },
    heroStart:  { terrain: "floor", code: 0, lists: ["pawns"] },
    ghostStart: { terrain: "floor", code: 0, lists: ["gsawns"] },
    tower:      { terrain: "floor", code: 0, lists: ["energ", "towers"] },
    // world map, Task 1: the portal kind (legend "@")
    portal:     { terrain: "portal", code: 2, lists: ["portals"] },
    // the centre portal, owner 2027-01-01 (legend "C")
    gate:       { terrain: "floor", code: 0, lists: ["gates"] },
  };
  for (const k of new Set(Object.values(MAPS.legend)))
    assert.deepEqual(CELL_KINDS.kinds[k], want[k], k);
  assert.equal(CELL_KINDS.wallCode, CELL.WALL);
  assert.equal(CELL_KINDS.terrainName[CELL.OPEN], "floor");
  assert.equal(CELL_KINDS.terrainName[CELL.WALL], "wall");
});

test("parse is unchanged on the default map", () => {
  const got = parseLayout(PAC), ref = oldParse(PAC);
  assert.equal(got.COLS, ref.COLS);
  assert.equal(got.ROWS, ref.ROWS);
  assert.deepEqual(Array.from(got.maze), Array.from(ref.maze));
  for (const list of ["dots", "energ", "towers", "pawns", "gsawns"])
    assert.deepEqual(got[list], ref[list], list);
});

test("short row fills with wall", () => {
  // "####\n#P.\n#G..\n####" widened to the minimums, with enough dots
  const W = Math.max(MIN_COLS, 4 + MIN_LAYOUT_DOTS);
  const rows = ["#".repeat(W), "#P.", "#G" + ".".repeat(W - 2)];
  while (rows.length < MIN_ROWS - 1) rows.push("#" + ".".repeat(W - 1));
  rows.push("#".repeat(W));
  const L = parseLayout(rows.join("\n"));
  assert.ok(L.ROWS >= MIN_ROWS && L.COLS >= MIN_COLS);
  assert.equal(L.maze[1 * L.COLS + 3], CELLS.terrain.wall);
  assert.equal(L.maze[1 * L.COLS + 2], CELLS.terrain.floor);
});

test("bad cells data throws", () => {
  const withKind = (row) => ({ ...CELLS, kinds: { ...CELLS.kinds, bogus: row } });
  for (const row of [{ terrain: "floor", pickup: "nope" }, { terrain: "lava" },
                     { terrain: "floor", start: "pet" }, { terrain: "floor", mark: "flag" }])
    assert.throws(() => compileCells(withKind(row), MAPS.pickupSets), /cells: .*bogus/,
                  JSON.stringify(row));
  // a list whose item shape is neither key nor pair
  const badList = { ...CELLS, lists: { ...CELLS.lists, bogus: "triple" } };
  assert.throws(() => compileCells(badList, MAPS.pickupSets), /cells: .*bogus/);
});

test("unknown legend kind still throws", () => {
  assert.throws(() => parseLayout("P", { P: "nope" }), /legend kind "nope"/);
});

test("a new list gets its own array in the parse", () => {
  // Task 1 review: a list compileCells accepts (cells.json lists) is a list
  // of the parse too, with its item shape — no raw TypeError
  const cells = { ...CELLS, lists: { ...CELLS.lists, flags: "pair" },
                  marks: { ...CELLS.marks, flag: "flags" },
                  kinds: { ...CELLS.kinds, flag: { terrain: "floor", mark: "flag" } } };
  const kinds = compileCells(cells, MAPS.pickupSets);
  assert.deepEqual(kinds.lists, ["dots", "energ", "towers", "pawns", "gsawns", "portals", "gates", "flags"]);
  const text = PAC.replace(/^(\S*?)\./m, "$1F");
  const L = parseLayout(text, { ...MAPS.legend, F: "flag" }, kinds);
  assert.equal(L.flags.length, 1);
  const ref = parseLayout(PAC);
  assert.deepEqual(Object.keys(ref), ["COLS", "ROWS", "maze", "dots", "energ", "towers", "pawns", "gsawns", "portals", "gates"]);
});

test("bad terrain codes throw", () => {
  const withTerrain = (terrain) => ({ ...CELLS, terrain });
  assert.throws(() => compileCells(withTerrain({ ...CELLS.terrain, lava: 1 }), MAPS.pickupSets),
                /cells: terrain lava: code 1 is wall's too/);
  for (const code of [-1, 256, 1.5, "3", null])
    assert.throws(() => compileCells(withTerrain({ ...CELLS.terrain, lava: code }), MAPS.pickupSets),
                  /cells: terrain lava: code .* is not an integer 0\.\.255/, JSON.stringify(code));
});

test("bad list names throw", () => {
  // Task 2 review: a list named like parseLayout's own fields would
  // overwrite them; a list the sim reads must be there
  const withLists = (lists) => ({ ...CELLS, lists });
  for (const name of ["maze", "COLS", "ROWS"])
    assert.throws(() => compileCells(withLists({ ...CELLS.lists, [name]: "key" }), MAPS.pickupSets),
                  new RegExp("cells: list " + name + ": "), name);
  for (const name of ["dots", "energ", "towers", "pawns", "gsawns"]){
    const { [name]: gone, ...rest } = CELLS.lists;
    // a kind that names the missing list fails first on its own; check the
    // list itself with kinds that name none
    const cells = { ...withLists(rest), kinds: { wall: { terrain: "wall" } } };
    assert.throws(() => compileCells(cells, MAPS.pickupSets),
                  new RegExp("cells: no list " + name), name);
  }
});
