// camera-fit.test.mjs — desktop fit-and-follow camera math (pure).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitCamera } from "../src/adapters/render-canvas2d/camera-fit.js";

const base = { cellMin: 12, cellMax: 32, edge: 3 };
const big = { ...base, areaW: 400, areaH: 300, cols: 50, rows: 70 }; // cell 12, never fits

test("fits: whole and centred", () => {
  const c = fitCamera({ ...base, areaW: 800, areaH: 600, cols: 28, rows: 31 }, { x: 1, y: 1 }, null);
  assert.equal(c.cell, 19);
  assert.equal(c.whole, true);
  assert.equal(c.ox, (800 - 532) / 2);
  assert.equal(c.oy, (600 - 589) / 2);
});

test("cellMax clamp", () => {
  const c = fitCamera({ ...base, areaW: 4000, areaH: 3000, cols: 28, rows: 31 }, { x: 1, y: 1 }, null);
  assert.equal(c.cell, 32);
});

test("cellMin clamp, too big: follows", () => {
  const c = fitCamera(big, { x: 0, y: 0 }, null);
  assert.equal(c.cell, 12);
  assert.equal(c.whole, false);
});

test("dead zone: a hero inside the inner box keeps prev", () => {
  const prev = { ox: -100, oy: -200 };
  const c = fitCamera(big, { x: 20, y: 30 }, prev);
  assert.equal(c.ox, -100);
  assert.equal(c.oy, -200);
});

test("hero near the edge shifts the view just enough", () => {
  const prev = { ox: -100, oy: -200 };
  // hero x=5: centre screen = -100 + 5.5*12 = -34 < 36 -> shift by 70 -> ox -30
  const c = fitCamera(big, { x: 5, y: 30 }, prev);
  assert.equal(c.ox, -30);
  assert.equal(-30 + 5.5 * 12, 36);
  assert.equal(c.oy, -200);
  // hero x=40: centre screen = -100 + 40.5*12 = 386 > 364 -> ox -122
  const d = fitCamera(big, { x: 40, y: 30 }, prev);
  assert.equal(d.ox, -122);
});

test("never past the maze edge", () => {
  const a = fitCamera(big, { x: 0, y: 0 }, { ox: -300, oy: -300 });
  assert.equal(a.ox, 0);
  assert.equal(a.oy, 0);
  const b = fitCamera(big, { x: 49, y: 69 }, { ox: 0, oy: 0 });
  assert.equal(b.ox, 400 - 50 * 12);
  assert.equal(b.oy, 300 - 70 * 12);
  const n = fitCamera(big, { x: 49, y: 69 }, null);
  assert.equal(n.ox, 400 - 50 * 12);
});

test("null prev centres the hero then clamps", () => {
  const c = fitCamera(big, { x: 25, y: 35 }, null);
  assert.equal(c.ox, 200 - 25.5 * 12);
  assert.equal(c.oy, 150 - 35.5 * 12);
});

test("one axis fits: x centred, y follows and clamps", () => {
  const spec = { ...base, areaW: 1000, areaH: 300, cols: 28, rows: 31 };
  const c = fitCamera(spec, { x: 14, y: 30 }, null);
  assert.equal(c.cell, 12);
  assert.equal(c.whole, false);
  assert.equal(c.ox, (1000 - 28 * 12) / 2);
  assert.equal(c.oy, 300 - 31 * 12);
});

test("small area: a standing hero gives a stable view (dead zone never inverts)", () => {
  const spec = { ...base, areaW: 60, areaH: 50, cols: 50, rows: 70 }; // 2*edge*cell > area
  const hero = { x: 20, y: 30 };
  const a = fitCamera(spec, hero, null);
  const b = fitCamera(spec, hero, { ox: a.ox, oy: a.oy });
  const c = fitCamera(spec, hero, { ox: b.ox, oy: b.oy });
  assert.deepEqual([b.ox, b.oy], [a.ox, a.oy]);
  assert.deepEqual([c.ox, c.oy], [a.ox, a.oy]);
});
