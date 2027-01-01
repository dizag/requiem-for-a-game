// city-hero-pose.test.mjs — render-three-city/hero-pose.js: the boat as the 2D canvas shows the hero
// (shield blink, my hero down, a jump in flight, gone when done).
import { test } from "node:test";
import assert from "node:assert/strict";
import { heroPose } from "../src/adapters/render-three-city/hero-pose.js";
import { CITY_3D } from "../src/config/city-3d.js";

const H = CITY_3D.hero, base = { x: 3, y: 4, alive: true, done: false, shield: false };
const pose = (v, ctx = {}) => heroPose({ ...base, ...v }, { mine: true, simMs: 0, jumpGrow: 0.6, ...ctx }, H);

test("a plain hero: where the View says, solid, at its height", () => {
  const p = pose({});
  assert.deepEqual([p.x, p.y, p.grow, p.alpha, p.visible, p.down, p.liftM], [3, 4, 1, 1, true, false, H.hoverM]);
});
test("a shield blinks between the two see-throughs every 64 ms", () => {
  assert.equal(pose({ shield: true }, { simMs: 0 }).alpha, H.shieldAlpha[0]);
  assert.equal(pose({ shield: true }, { simMs: 64 }).alpha, H.shieldAlpha[1]);
});
test("my hero down: low, dim and still shown; another's down hero is not", () => {
  const p = pose({ alive: false });
  assert.deepEqual([p.down, p.liftM, p.alpha, p.visible], [true, H.down.hoverM, H.down.alpha, true]);
  assert.equal(pose({ alive: false }, { mine: false }).visible, false);
  assert.equal(pose({ alive: false }, { ex: { away: true } }).down, false);
});
test("a jump carries the boat, bigger and higher at its middle", () => {
  const p = pose({}, { jump: { x: 7, y: 2, k: 1.6 } });
  assert.deepEqual([p.x, p.y, p.grow], [7, 2, 1.6]);
  assert.ok(Math.abs(p.liftM - (H.hoverM + H.jumpLiftM)) < 1e-9);
});
test("a hero that is done is hidden", () => assert.equal(pose({ done: true }).visible, false));
test("waiting in a portal: not drawn, up or down", () => {
  assert.equal(pose({}, { inside: true }).visible, false);
  assert.equal(pose({ alive: false }, { inside: true }).visible, false);
});
