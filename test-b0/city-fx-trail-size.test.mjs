// The speed trail's size (render-three-city/fx/fx-trail-size.js): calm when just moving, bigger on a boost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scaleTrail } from "../src/adapters/render-three-city/fx/fx-trail-size.js";
import { CITY_3D } from "../src/config/city-3d.js";

test("boost 0 is the calm size, 1 the boost size, and the boost one is bigger", () => {
  const base = CITY_3D.fx.trail, o = structuredClone(base), s = base.size;
  scaleTrail(o, base, 0);
  assert.equal(o.widthM[1], base.widthM[1] * s.calm.width);
  assert.equal(o.historyS, base.historyS * s.calm.length);
  const calm = { w: o.widthM[1], l: o.historyS, sp: o.sparks.perS, st: o.streaks.perS };
  scaleTrail(o, base, 1);
  assert.equal(o.historyS, base.historyS * s.boost.length);
  assert.ok(o.widthM[1] > calm.w && o.historyS > calm.l && o.sparks.perS > calm.sp && o.streaks.perS > calm.st);
  assert.ok(o.historyS * 300 < base.points * base.stepM, "the ring holds the boost length at 300 m/s");
});
