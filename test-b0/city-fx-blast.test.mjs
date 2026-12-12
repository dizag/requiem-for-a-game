// The blast's plan (render-three-city/fx/fx-blast-plan.js): where and when its parts go off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crossSpots, fallSpots, SPOTS } from "../src/adapters/render-three-city/fx/fx-blast-plan.js";

const ev = { x: 0, y: 0.6, z: 0, ground: 0.6, cells: [{ x: 80, z: 0 }, { x: 0, z: 0 }, { x: 40, z: 0 }, { x: 0, z: -40 }] };

test("the cross: a spot per cell and one fillM before it, the middle first, each later by its distance", () => {
  const s = crossSpots(ev, { speedMps: 200, maxCells: 10, fillM: 20 });
  assert.deepEqual(s.map((p) => [p.x, p.z, p.delay]),
    [[0, 0, 0], [20, 0, 0.1], [0, -20, 0.1], [40, 0, 0.2], [0, -40, 0.2], [60, 0, 0.3], [80, 0, 0.4]]);
  assert.ok(s.every((p) => p.y === 0.6));
});

test("the cross keeps at most maxCells, the middle and the farthest kept; no cells is the middle", () => {
  const s = crossSpots(ev, { speedMps: 200, maxCells: 2, fillM: 20 });
  assert.deepEqual(s.map((p) => p.x), [0, 80]);
  assert.deepEqual(crossSpots({ ...ev, cells: undefined }, { speedMps: 200, maxCells: 5, fillM: 20 }).map((p) => p.delay), [0]);
});

test("a wreck falls from its height, never under the ground", () => {
  const s = fallSpots({ x: 5, y: 40, z: 7, ground: 0.6 }, { gravity: 20, spots: 10, stepSec: 0.5, driftMps: [2, 0] });
  assert.deepEqual(s.map((p) => [p.x, p.y, p.delay]), [[5, 40, 0], [6, 37.5, 0.5], [7, 30, 1], [8, 17.5, 1.5]]);
  assert.equal(SPOTS.centre(ev).length, 1);
});
