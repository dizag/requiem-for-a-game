// city-guide-sight.test.mjs — owner 2026-12-14: "the arrow is not over the
// ship but down by the base circle". In the 3D city the delivery ring sits
// on the ship as drawn, hud.guideUpM metres up (city-3d.js); which way the
// arrow points is still measured on the ground, so the lift does not skew it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sightOf } from "../src/adapters/render-three-city/guide-sight.js";
import { CITY_3D } from "../src/config/city-3d.js";

test("the ring's centre is the raised point; the angle is the ground's", () => {
  const s = sightOf([100, 200], [100, 120], [300, 200], 40);
  assert.deepEqual([s.x, s.y, s.r], [100, 120, 40]);
  assert.equal(s.ang, 0, "toward the target as seen from the ground point");
});

test("target inside the ring: no arrow; no raised point: on the ground; no ground: none", () => {
  assert.equal(sightOf([0, 0], [0, -50], [10, 0], 40).ang, null);
  assert.deepEqual(sightOf([5, 6], null, [300, 6], 40).x, 5);
  assert.equal(sightOf(null, [0, 0], [1, 1], 40), null);
});

test("the height is in config, over the boat's hover and apart from the ground", () => {
  const up = CITY_3D.hud.guideUpM;
  assert.ok(Number.isFinite(up) && up >= CITY_3D.hero.hoverM, "on the ship, not by the base circle");
});
