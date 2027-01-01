// city-boat-chase.test.mjs — render-three-city/boat-chase.js: the boat flies after the ring (the hero).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startChase, stepChase, chaseMoving, noseOnWay } from "../src/adapters/render-three-city/boat-chase.js";
import { startFlight, stepFlight } from "../src/adapters/render-three-city/flight.js";
import { yawOf, yawOfWay } from "../src/adapters/render-three-city/coords.js";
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

// Owner 2027-01-02: "when I drive down a long way and hit a wall it makes a turn nobody asked for
// (only the picture) and then comes back". The boat flies past a ring that stops dead and returns
// to it: that way back is not a way the nose follows. -> the yaw's range and end, in degrees
function fly(cfg, legs, v) {
  let x = 0, y = 0, s = startChase(0, 0), f = startFlight(yawOf(legs[0].h)), lo = 0, hi = 0;
  for (const { h, cells = 0, waitS = 0 } of legs) {
    const frames = Math.round((waitS || cells / v) / DT), step = waitS ? 0 : cells / frames;
    for (let i = 0; i < frames; i++) {
      x += (h === 1 ? step : 0); y -= (h === 0 ? step : 0);
      s = stepChase(s, x, y, DT, cfg.chase);
      f = stepFlight(f, noseOnWay(s, h, cfg.chase) ? yawOfWay(s.vx, s.vy) : yawOf(h), DT, cfg.flight);
      lo = Math.min(lo, f.yaw); hi = Math.max(hi, f.yaw);
    }
  }
  return [lo, hi, f.yaw].map((a) => a * 180 / Math.PI);
}

for (const [who, cfg] of [["boat", CITY_3D.hero], ["guard", CITY_3D.ghost]]) {
  for (const v of [5, 7, 9]) {
    test(`${who}, ${v} cells/s: a dead stop at a wall does not turn the nose`, () => {
      const [lo, hi] = fly(cfg, [{ h: 1, cells: 10 }, { h: 1, waitS: 1 }], v);
      assert.ok(hi - lo < 1, `turned ${hi - lo} deg`);
    });
    test(`${who}, ${v} cells/s: a turn right after the stop goes the short way`, () => {
      const [lo, hi, end] = fly(cfg, [{ h: 1, cells: 10 }, { h: 1, waitS: 0.2 }, { h: 0, cells: 6 }], v);
      assert.ok(lo > -2 && hi < 100 && Math.abs(end - 90) < 2, `${lo} .. ${hi}, end ${end}`);
    });
  }
}

test("at a corner the nose still follows the boat's own arc", () => {
  assert.equal(noseOnWay({ vx: 3, vy: -1 }, 0, c), true);
  assert.equal(noseOnWay({ vx: 3, vy: 0 }, 0, c), true);
});
