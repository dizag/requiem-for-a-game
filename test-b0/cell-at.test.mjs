// cell-at.test.mjs — cells as data (2026-11-19, Task 3): w.at(x, y) lists
// what the cell holds, layer by layer, in cells.json enterOrder
// (terrain, dot, item); heroAtCenter fires enterCell for each pair in that
// order. "Same game as before" is golden-new / golden-old.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { keyOf } = await import("../src/core/machine/util.js");
const { CELL_KEY } = await import("../src/core/units.js");

const xyOf = (w, pick) => {
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++) if (pick(x, y, keyOf(x, y))) return [x, y];
  throw new Error("no such cell");
};

test("at lists terrain, dot, item in order", () => {
  const w = Core.createWorld({ seed: 1 });
  const [dx, dy] = xyOf(w, (x, y, k) => w.dots.has(k));
  assert.deepEqual(w.at(dx, dy), [["terrain", "floor"], ["dot", "dot"]]);
  const [ex, ey] = xyOf(w, (x, y, k) => w.energ.has(k));
  assert.deepEqual(w.at(ex, ey), [["terrain", "floor"], ["item", "energizer"]]);
  const [wx, wy] = xyOf(w, (x, y) => w.maze[y * w.COLS + x] === 1);
  assert.deepEqual(w.at(wx, wy), [["terrain", "wall"]]);
  w.dots.delete(keyOf(dx, dy));
  assert.deepEqual(w.at(dx, dy), [["terrain", "floor"]]);
});

test("claimed cell without energizer", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest" });
  const key = w.towerCells[0];
  w.energ.delete(key);
  const at = w.at((key / CELL_KEY) | 0, key % CELL_KEY);
  assert.deepEqual(at[at.length - 1], ["item", "tower"]);
  assert.deepEqual(at, [["terrain", "floor"], ["item", "tower"]]);
});

test("hero entry fires each kind in order", () => {
  const w = Core.createWorld({ seed: 1, ghosts: 0 });
  const seen = [], fire = w.fire;
  w.fire = (event, a, b, ctx) => {
    if (event === "enterCell") seen.push({ tick: w.tick, a, b });
    return fire(event, a, b, ctx);
  };
  w.start();
  let first;
  for (let t = 0; t < 200 && !first; t++){
    w.stepTick([1]);    // a turn the start cell allows (seed 1, default map)
    first = seen.find((s) => s.b === "dot");
  }
  assert.ok(first, "the hero reached a dot");
  const sameTick = seen.filter((s) => s.tick === first.tick);
  assert.deepEqual(sameTick.map((s) => s.b), ["floor", "dot"]);
  assert.ok(sameTick.every((s) => s.a === "hero"));
});
