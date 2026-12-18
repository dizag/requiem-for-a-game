// static-plan.js: which still meshes may be drawn as one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planBatches } from "../src/adapters/render-three-city/static-plan.js";

const it = (look, x, z, triangles = 100) => ({ look, x, z, triangles });

test("meshes that look alike in the same square go together; the rest stay", () => {
  const items = [it("a", 10, 10), it("a", 90, 20), it("b", 15, 15), it("a", 110, 10), it("a", 150, 60)];
  assert.deepEqual(planBatches(items, { tileM: 100 }), [[0, 1], [3, 4]]);
});

test("a single mesh of its kind in a square is not a batch", () => {
  assert.deepEqual(planBatches([it("a", 0, 0), it("b", 0, 0), it("a", 500, 0)], { tileM: 100 }), []);
});

test("squares count on both sides of zero, each its own", () => {
  assert.deepEqual(planBatches([it("a", -5, 5), it("a", 5, 5), it("a", -50, 50)], { tileM: 100 }), [[0, 2]]);
});

test("a big mesh and an empty one are left alone", () => {
  const items = [it("a", 1, 1, 50000), it("a", 2, 2), it("a", 3, 3), it("a", 4, 4, 0)];
  assert.deepEqual(planBatches(items, { tileM: 100, maxTriangles: 20000 }), [[1, 2]]);
});

test("every mesh is in one batch at most", () => {
  const items = Array.from({ length: 60 }, (_, i) => it(i % 3, (i * 37) % 400, (i * 91) % 400));
  const seen = planBatches(items, { tileM: 160 }).flat();
  assert.equal(new Set(seen).size, seen.length);
});
