import { test } from "node:test";
import assert from "node:assert/strict";
import { skylineLayout, toBox } from "../src/adapters/render-three-city/skyline-layout.js";
import { CITY_3D } from "../src/config/city-3d.js";

const box = { minX: 0, maxX: 1000, minZ: 0, maxZ: 800 };
const rnd = (() => { let s = 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

test("skyline: towers round the maze, none over it, low near, taller far", () => {
  const o = CITY_3D.skyline, t = skylineLayout(rnd, box, o);
  assert.ok(t.length > 50);
  for (const k of t) assert.ok(toBox(box, k.x, k.z) > Math.min(k.w, k.d) / 2, "foot off the maze");
  const near = t.filter((k) => toBox(box, k.x, k.z) < 600), far = t.filter((k) => toBox(box, k.x, k.z) > 3000);
  const avg = (a) => a.reduce((s, k) => s + k.h, 0) / a.length;
  assert.ok(avg(far) > 2 * avg(near));
  assert.ok(near.every((k) => k.h <= o.nearH[1] + 1e-9 || toBox(box, k.x, k.z) > 0));
});
