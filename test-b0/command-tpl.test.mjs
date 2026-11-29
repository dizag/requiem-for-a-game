// command-tpl.test.mjs — the command panel's tpl commands, no DOM (moved out
// of owned-app.test.mjs; they go through applyIntents, the one public way
// an order press builds its commands): regionOf, the four types (GUARD /
// PATROL / HUNT / AMBUSH), the route points (cellAt, addPoint: at most 6) and
// that the core takes each command on an owned world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { regionOf, cellAt, addPoint, applyIntents } from "../src/adapters/hud-dom/command-panel-rules.js";
import { newState } from "../src/adapters/hud-dom/command-orders.js";
import { buildView } from "../src/core/view.js";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map

// no mod in s -> applyIntents sends the tpl command alone; [] = not complete
const sends = (c) => [{ k: "cmd", c }];
const tplOf = (s) => applyIntents(s)[0].c;

test("panel helpers: regionOf, the guard order", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  assert.deepEqual(regionOf(v, [5.4, 9.6], [2.2, 3.1]), [2, 3, 5, 10]);
  assert.deepEqual(regionOf(v, [-3, -2], [v.cols + 4, 1]), [0, 0, v.cols - 1, 1]);
  assert.deepEqual(applyIntents({ ghost: 1, region: [1, 2, 3, 4], onDetect: "aggressive", range: 6 }),
    sends({ k: "tpl", ghost: 1, kind: "ghost.patrol", region: [1, 2, 3, 4], onDetect: "aggressive", range: 6 }));
  assert.deepEqual(applyIntents({ ghost: -1, region: [1, 2, 3, 4], onDetect: "passive", range: 3 }), []);
  assert.deepEqual(applyIntents({ ghost: 0, region: null, onDetect: "passive", range: 3 }), []);
  // the range on the wire is the state's own: newState's, already clamped
  assert.equal(tplOf({ ...newState(), ghost: 0, region: [0, 0, 1, 1] }).range, newState().range);
});

// ghost types Task 5: the four types. GUARD is today's patrol (no type =
// GUARD); PATROL sends the route only with 2..6 points; HUNT has no
// fields; AMBUSH needs its home. Every command the panel builds is one the
// core takes on an owned world.
test("panel helpers: the four types build their tpl commands", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  const open = [];
  for (let y = 0; y < w.ROWS && open.length < 7; y++)
    for (let x = 0; x < w.COLS && open.length < 7; x++)
      if (w.cell(x, y) && w.reach.has(y * w.COLS + x)) open.push([x, y]);
  assert.deepEqual(cellAt(v, [open[0][0] + 0.4, open[0][1] - 0.3]), open[0]);
  assert.deepEqual(cellAt(v, [-5, v.rows + 9]), [0, v.rows - 1]);
  let route = [];
  for (const p of open) route = addPoint(route, p);
  assert.equal(route.length, 6, "a 7th point is ignored");
  assert.deepEqual(route, open.slice(0, 6));
  const base = { ghost: 1, onDetect: "aggressive", range: 4 };
  assert.deepEqual(applyIntents({ ...base, type: "guard", region: [1, 2, 3, 4] }),
    sends({ k: "tpl", ghost: 1, kind: "ghost.patrol", region: [1, 2, 3, 4], onDetect: "aggressive", range: 4 }));
  assert.deepEqual(applyIntents({ ...base, type: "patrol", route: [] }), []);
  assert.deepEqual(applyIntents({ ...base, type: "patrol", route: open.slice(0, 1) }), [], "one point: no send");
  assert.deepEqual(applyIntents({ ...base, type: "patrol", route: open.slice(0, 3) }),
    sends({ k: "tpl", ghost: 1, kind: "ghost.route", route: open.slice(0, 3), onDetect: "aggressive", range: 4 }));
  assert.deepEqual(applyIntents({ ...base, type: "patrol", route: open.slice(0, 7) }), [], "7 points: no send");
  assert.deepEqual(applyIntents({ ...base, type: "hunt" }), sends({ k: "tpl", ghost: 1, kind: "ghost.hunt" }));
  assert.deepEqual(applyIntents({ ...base, type: "hunt", ghost: -1 }), []);
  assert.deepEqual(applyIntents({ ...base, type: "ambush", home: null }), []);
  assert.deepEqual(applyIntents({ ...base, type: "ambush", home: open[2] }),
    sends({ k: "tpl", ghost: 1, kind: "ghost.ambush", home: open[2] }));
  // the core takes each of them on an owned world
  const o = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  for (const c of [tplOf({ ...base, type: "patrol", route: open.slice(0, 3) }),
                   tplOf({ ...base, type: "hunt" }),
                   tplOf({ ...base, type: "ambush", home: open[2] })]){
    assert.equal(o.applyCmd(0, c), true, JSON.stringify(c));
    assert.equal(o.tpl[1].kind, c.kind);
  }
});
