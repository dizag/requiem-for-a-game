// mission-goal.test.mjs — owner 2026-12-06: a delivery ends on one cell of
// the destination maze. The mission plugin's goal (carry{seat, on, gx, gy}),
// its atGoal report, the snapshot, the View entry; the relay's MissionGoal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const Core = await import("./fixtures/core.mjs");
const mission = (await import("../src/plugins/mission/index.js")).default;
const { MissionGoal } = createRequire(import.meta.url)("../server/mission/mission-goal.cjs");

const cellOfHero = (w, h) => [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)];

function world(seed = 3){
  const w = Core.createWorld({ seed });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
// an open cell next to (x, y)
function nextTo(w, x, y){
  const d = w.DIRS.find(v => w.cell(x + v[0], y + v[1]));
  return [x + d[0], y + d[1]];
}
const goalOf = (w) => w.layerState.mission.goal[0];

test("carry with gx/gy sets the goal; a bad cell is refused", () => {
  const w = world();
  assert.equal(w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 }), true);
  assert.notEqual(goalOf(w), undefined);
  assert.equal(w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: -5, gy: 1 }), false);
  assert.equal(w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1 }), false);
});

test("the hero on its goal cell reports atGoal once and the goal clears", () => {
  const w = world();
  const h = w.heroes[0];
  const [hx, hy] = cellOfHero(w, h);
  const [gx, gy] = nextTo(w, hx, hy);
  assert.equal(w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx, gy }), true);
  w.stepTick();
  assert.equal(w.reports.filter(e => e.k === "atGoal").length, 0, "not there yet");
  w.setPos(0, gx, gy, 0);
  w.stepTick();
  assert.deepEqual(w.reports.filter(e => e.k === "atGoal"), [{ k: "atGoal", seat: 0 }]);
  assert.equal(goalOf(w), undefined);
  w.stepTick();
  assert.equal(w.reports.filter(e => e.k === "atGoal").length, 1);
});

test("carry 0 and a carry without a cell clear the goal", () => {
  const w = world();
  w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  w.applyCmd(0, { k: "carry", seat: 0, on: 0 });
  assert.equal(goalOf(w), undefined);
  w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  w.applyCmd(0, { k: "carry", seat: 0, on: 1 });
  assert.equal(goalOf(w), undefined);
});

test("snapshot: no goal, no key (old hashes stay); a goal survives a restore", () => {
  const w = world();
  const layer = mission.layers[0];
  assert.equal("goal" in layer.serialize(w), false);
  w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  const d = layer.serialize(w);
  assert.equal(typeof d.goal[0], "number");
  const w2 = world();
  layer.check(w2, d);
  layer.restore(w2, d);
  assert.equal(goalOf(w2), goalOf(w));
  assert.throws(() => layer.check(w2, { ...d, goal: { 0: "x" } }));
});

test("the View entry names the goal cell by hero", () => {
  const w = world();
  w.applyCmd(0, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  assert.deepEqual(mission.viewData(w).goals, [{ id: 0, x: 1, y: 1 }]);
});

test("relay MissionGoal: picks a '.' cell once and keeps it", () => {
  const set = [];
  const book = { set: (id, p) => set.push({ id, p }) };
  const g = new MissionGoal({ book, maps: { mapOnlyOf: () => ({ layout: "###\n#.#\n#.#\n###\n" }) }, rand: () => 0.9 });
  assert.deepEqual(g.argsFor({}, { id: "m1" }), { gx: 1, gy: 2 });
  assert.deepEqual(set, [{ id: "m1", p: { goal: { x: 1, y: 2 } } }]);
  assert.deepEqual(g.argsFor({}, { id: "m1", goal: { x: 1, y: 1 } }), { gx: 1, gy: 1 });
  const none = new MissionGoal({ book, maps: { mapOnlyOf: () => null }, rand: () => 0 });
  assert.deepEqual(none.argsFor({}, { id: "m2" }), {});
});
