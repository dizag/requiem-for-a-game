// layer-passage.test.mjs — cells as data (2026-11-19, Task 2): the passage
// layer (src/config/layers/passage.json, passage.default[hero|ghost][terrain])
// says which terrain kinds each actor may enter; src/core/cells.js
// passageGrid asks it once per (actor, terrain kind present in the maze) and
// builds one grid per actor; the world reads it as w.canEnter(who, x, y) and
// w.cell (open for every actor).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { ACTORS, passageGrid } = await import("../src/core/cells.js");

const TODAY = { floor: [["open"]], wall: [["shut"]], portal: [["shut"]] };
// world map, Task 1: the hero steps on a portal; a ghost never does
const HERO = { ...TODAY, portal: [["open"]] };
const ROWS = { hero: HERO, ghost: TODAY };

test("passage table is today's", () => {
  const { "//": note, ...rows } = BASE_TABLES.passage;
  assert.deepEqual(rows, { default: ROWS });
  assert.deepEqual(ACTORS, ["hero", "ghost"]);
  // the loaded layer holds the same calls (open/shut take no arguments)
  const w = Core.createWorld({ seed: 1 });
  for (const who of ACTORS)
    for (const kind of Object.keys(TODAY))
      assert.equal(w.machine.value("passage", who, kind, w, w), ROWS[who][kind][0][0] === "open", who + " " + kind);
});

test("grid answers today's maze", () => {
  const w = Core.createWorld({ seed: 1 });
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++){
      const want = w.maze[y * w.COLS + x] === 0;
      assert.equal(w.canEnter("hero", x, y), want, "hero " + x + "," + y);
      assert.equal(w.canEnter("ghost", x, y), want, "ghost " + x + "," + y);
      assert.equal(w.cell(x, y), want, "cell " + x + "," + y);
    }
});

test("outside the map is shut", () => {
  const w = Core.createWorld({ seed: 1 });
  for (const [x, y] of [[-1, 0], [w.COLS, 0], [0, -1], [0, w.ROWS]]){
    assert.equal(w.canEnter("hero", x, y), false);
    assert.equal(w.canEnter("ghost", x, y), false);
    assert.equal(w.cell(x, y), false);
  }
});

test("rules decide, not code", () => {
  const ask = (a, k) => k === "floor" || (a === "ghost" && k === "portal");
  const g = passageGrid(new Uint8Array([0, 1, 2]), 3, 1, ask);
  assert.equal(g.open.ghost(2, 0), true);
  assert.equal(g.open.hero(2, 0), false);
  assert.equal(g.open.every(2, 0), false);
  assert.equal(g.open.every(0, 0), true);
  assert.equal(g.open.every(1, 0), false);
});

test("asks once per pair", () => {
  const seen = [];
  passageGrid(new Uint8Array([0, 0, 1]), 3, 1, (a, k) => { seen.push(a + " " + k); return k === "floor"; });
  assert.equal(seen.length, 4);
  assert.deepEqual([...new Set(seen)].length, 4);
});

test("missing passage row throws", () => {
  const ask = (a, k) => (a === "ghost" && k === "wall" ? undefined : k === "floor");
  assert.throws(() => passageGrid(new Uint8Array([0, 1]), 2, 1, ask), /passage: no row for ghost wall/);
});

test("loader refuses a passage row under another state", () => {
  const base = loadPlugins([]).machine;
  const load = (layers) => () => createMachine({ ...base, sources: [...base.sources, { id: "odd", layers }] });
  assert.throws(load({ states: { towerCell: [] }, passage: { towerCell: { hero: { floor: [["open"]] } } } }),
                /layer passage: .*towerCell/);
  assert.throws(load({ passage: { default: { pet: { floor: [["open"]] } } } }), /layer passage: .*pet/);
  assert.throws(load({ passage: { default: { hero: { lava: [["open"]] } } } }), /layer passage: .*lava/);
});
