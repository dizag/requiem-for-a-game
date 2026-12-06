// tempo-math.test.mjs — maze tempo numbers and arithmetic (spec 2026-12-06,
// plan Task 1): the config's section `tempo` and src/config/tempo.js.
import { test } from "node:test";
import assert from "node:assert/strict";
const { DEFAULTS } = await import("../src/config/numbers.js");
const { TEMPO_PCT, tempoBase, tempoOf, sliderFits } = await import("../src/config/tempo.js");

test("the spec's numbers", () => {
  assert.equal(DEFAULTS.TEMPO_MIN, 80); assert.equal(DEFAULTS.TEMPO_MAX, 150);
  assert.equal(DEFAULTS.TEMPO_STEP, 5);
  assert.equal(DEFAULTS.TEMPO_COUNTDOWN, 100);   // 5 s in 50 ms ticks
  assert.equal(DEFAULTS.TEMPO_COOLDOWN, 20000);  // 20 s in ms (owner 2026-12-06: 20, not 60)
});
test("base per map; an unknown map is 100", () => {
  assert.equal(tempoBase("pacman-28x31-portals"), 100);
  assert.equal(tempoBase("weave-50x70-portals"), 100);
  assert.equal(tempoBase("no-such-map"), TEMPO_PCT);
  assert.equal(tempoBase("weave-50x70-portals", { ...DEFAULTS, TEMPO_BASE_WEAVE: 110 }), 110);
});
test("final = base x adds x slider, rounded", () => {
  const n = { ...DEFAULTS, TEMPO_BASE_WEAVE: 110 };
  assert.equal(tempoOf("weave-50x70-portals", 120, n), 132);
  assert.equal(tempoOf("weave-50x70-portals", null, n), 110);
  assert.equal(tempoOf("pacman-28x31-portals", 85), 85);
  assert.equal(tempoOf("pacman-28x31-portals", 100, DEFAULTS, [90, 110]), 99);
});
test("slider: integer, in 80..150, on the step", () => {
  for (const v of [80, 100, 120, 150]) assert.equal(sliderFits(v), true, String(v));
  for (const v of [79, 151, 81, 99.5, "120", null, undefined, NaN, Infinity, [100]]) assert.equal(sliderFits(v), false, String(v));
});
