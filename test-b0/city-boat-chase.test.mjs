// city-boat-chase.test.mjs — render-three-city/boat-chase.js: the boat flies after the ring (the hero).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startChase, stepChase, chaseMoving } from "../src/adapters/render-three-city/boat-chase.js";
import { CITY_3D } from "../src/config/city-3d.js";

const c = CITY_3D.hero.chase, DT = 1 / 120;

test("on a straight run the boat settles right over the ring", () => {
  let s = startChase(0, 0), x = 0;
  for (let i = 0; i < 240; i++) { x += 3 * DT; s = stepChase(s, x, 0, DT, c); }
  assert.ok(Math.abs(s.x - x) < 0.05, `off by ${x - s.x}`);
  assert.ok(chaseMoving(s, c));
});

test("at a corner it cuts an arc, not a right angle", () => {
  let s = startChase(0, 0), x = 0, y = 0, off = 0;
  for (let i = 0; i < 120; i++) { x += 3 * DT; s = stepChase(s, x, y, DT, c); }
  for (let i = 0; i < 60; i++) { y += 3 * DT; s = stepChase(s, x, y, DT, c); off = Math.max(off, Math.min(Math.abs(s.x - x), Math.abs(s.y - y) > 0.05 ? Math.abs(s.x - x) : 0)); }
  assert.ok(off > 0.02, "no arc");
  assert.ok(Math.abs(s.x - x) < 0.05 && Math.abs(s.y - y) < 0.05);
});

test("a portal or respawn is not flown", () => {
  const s = stepChase(startChase(0, 0), 10, 0, DT, c);
  assert.deepEqual([s.x, s.vx], [10, 0]);
});

test("standing still: the nose keeps the hero's heading", () => assert.equal(chaseMoving(startChase(3, 3), c), false));
