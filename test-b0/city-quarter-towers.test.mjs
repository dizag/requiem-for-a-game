import { test } from "node:test";
import assert from "node:assert/strict";
import { quarterTowers } from "../src/adapters/render-three-city/quarter-towers.js";
import { CITY_3D } from "../src/config/city-3d.js";

const q = CITY_3D.quarter, rnd = (() => { let s = 3; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const free = { x0: 100, z0: 200, w: 270, d: 216 };

test("quarter: towers ring the block on its plinth, a courtyard inside", () => {
  const { towers, yard } = quarterTowers(rnd, free, { cx: 10, cy: 10, cols: 20, rows: 20 }, 3, q, [0xff00ff]);
  assert.ok(towers.length >= 8);
  for (const t of towers) {
    assert.equal(t.y, 3);
    assert.ok(t.x - t.w / 2 >= free.x0 - 1e-6 && t.x + t.w / 2 <= free.x0 + free.w + 1e-6);
    assert.ok(t.h >= q.zones[0].h[0] && t.h <= q.zones[0].h[1]);
  }
  assert.ok(yard && yard.minX > free.x0 && yard.maxZ < free.z0 + free.d);
});

test("quarter: the corner blocks are lower than the middle ones", () => {
  const mid = quarterTowers(rnd, free, { cx: 10, cy: 10, cols: 20, rows: 20 }, 3, q, [1]).towers;
  const edge = quarterTowers(rnd, free, { cx: 0, cy: 0, cols: 20, rows: 20 }, 3, q, [1]).towers;
  assert.ok(Math.max(...edge.map((t) => t.h)) < Math.min(...mid.map((t) => t.h)));
});
