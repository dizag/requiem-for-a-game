// city-palette.test.mjs — render-three-city/palette-math.js: repainting a colour, the zone of a
// block, the weighted pick.
import { test } from "node:test";
import assert from "node:assert/strict";
import { repaint, zoneOf, weighted } from "../src/adapters/render-three-city/palette-math.js";

test("an empty palette keeps the colour", () => {
  assert.deepEqual(repaint(200, 60, 30, {}), [200, 60, 30]);
});
test("hue turns the wheel, lift goes toward white, tint mixes in", () => {
  const [r, g, b] = repaint(255, 0, 0, { hueDeg: 120 });
  assert.ok(g > 250 && r < 5 && b < 5);
  assert.deepEqual(repaint(0, 0, 0, { lift: 1 }), [255, 255, 255]);
  assert.deepEqual(repaint(0, 0, 0, { tint: 0xff0000, tintShare: 1 }), [255, 0, 0]);
});
test("zones go from the middle outwards", () => {
  const zones = [{ upTo: 0.3, n: "mid" }, { upTo: 1, n: "out" }];
  assert.equal(zoneOf(zones, 10, 10, 20, 20).n, "mid");
  assert.equal(zoneOf(zones, 0, 0, 20, 20).n, "out");
});
test("weighted pick follows the weights", () => {
  assert.equal(weighted({ a: 1, b: 3 }, 0.1), "a");
  assert.equal(weighted({ a: 1, b: 3 }, 0.5), "b");
  assert.equal(weighted({ a: 1, b: 3 }, 0.999), "b");
});
