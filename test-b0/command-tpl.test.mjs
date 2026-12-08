// command-tpl.test.mjs — the command panel's helpers, no DOM: regionOf, cellAt,
// the nearest open cell, and that the core takes the PATROL / tplClear
// commands the panel builds on an owned world. (The old four types, the
// route points and applyIntents went with the panel's kinds: Task 5.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { regionOf, cellAt, nearestOpen, KINDS } from "../src/adapters/hud-dom/command-panel-rules.js";
import { newState, tapCell } from "../src/adapters/hud-dom/command-orders.js";
import { buildView } from "../src/core/view.js";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map

test("panel helpers: regionOf, cellAt, the kinds table", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  assert.deepEqual(regionOf(v, [5.4, 9.6], [2.2, 3.1]), [2, 3, 5, 10]);
  assert.deepEqual(regionOf(v, [-3, -2], [v.cols + 4, 1]), [0, 0, v.cols - 1, 1]);
  assert.deepEqual(cellAt(v, [3.4, 4.6]), [3, 5]);
  assert.deepEqual(cellAt(v, [-5, v.rows + 9]), [0, v.rows - 1]);
  assert.equal(KINDS.patrol, "ghost.patrol");
  assert.equal(KINDS.position, "ghost.position");   // owner 2026-12-08: POSITION
  assert.equal(Object.hasOwn(KINDS, "hunt"), false);
});

test("nearestOpen: an open cell is itself, a wall moves to the closest open one", () => {
  const maze = new Array(100).fill(0); maze[0] = 1; maze[1] = 1; maze[10] = 1;
  const v = { cols: 10, rows: 10, maze };
  assert.deepEqual(nearestOpen(v, [5, 5]), [5, 5]);
  assert.deepEqual(nearestOpen(v, [0, 0]), [1, 1]);
  assert.equal(nearestOpen({ cols: 2, rows: 1, maze: [1, 1] }, [0, 0]), null);
});

test("the core takes the panel's PATROL tpl and tplClear on an owned world", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  let open = null;
  for (let y = 10; y < w.ROWS && !open; y++)
    for (let x = 10; x < w.COLS && !open; x++)
      if (w.cell(x, y) && w.reach.has(y * w.COLS + x)) open = [x, y];
  const S = newState(v);
  assert.ok(S.sel.size >= 1);
  // owner 2026-12-08: POSITION is the default type; PATROL is picked by hand
  assert.equal(S.type, "position");
  for (const [type, kind] of [["position", "ghost.position"], ["patrol", "ghost.patrol"]]){
    S.type = type;
    const out = tapCell(S, v, open, null);
    assert.equal(out.length, S.sel.size);
    for (const i of out){
      assert.equal(w.applyCmd(0, i.c), true, JSON.stringify(i.c));
      assert.equal(w.tpl[i.c.ghost].kind, kind);
    }
    assert.equal(w.applyCmd(0, { k: "tplClear", ghost: out[0].c.ghost }), true);
  }
});
