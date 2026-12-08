// tempo-math.test.mjs — maze tempo numbers and arithmetic (spec 2026-12-06,
// plan Task 1): the config's section `tempo` and src/config/tempo.js.
import { test } from "node:test";
import assert from "node:assert/strict";
const { DEFAULTS } = await import("../src/config/numbers.js");
const { sliderFits } = await import("../src/config/tempo.js");

test("the spec's numbers", () => {
  assert.equal(DEFAULTS.TEMPO_MIN, 80); assert.equal(DEFAULTS.TEMPO_MAX, 150);
  assert.equal(DEFAULTS.TEMPO_STEP, 5);
  assert.equal(DEFAULTS.TEMPO_COUNTDOWN, 100);   // 5 s in 50 ms ticks
  assert.equal(DEFAULTS.TEMPO_COOLDOWN, 20000);  // 20 s in ms (owner 2026-12-06: 20, not 60)
});
test("slider: integer, in 80..150, on the step", () => {
  for (const v of [80, 100, 120, 150]) assert.equal(sliderFits(v), true, String(v));
  for (const v of [79, 151, 81, 99.5, "120", null, undefined, NaN, Infinity, [100]]) assert.equal(sliderFits(v), false, String(v));
});
