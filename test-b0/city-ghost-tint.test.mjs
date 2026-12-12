// city-ghost-tint.test.mjs — palette-math.js accentShare / retint: the ghost model's orange parts take its colour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accentShare, retint } from "../src/adapters/render-three-city/palette-math.js";
import { CITY_3D } from "../src/config/city-3d.js";

const a = CITY_3D.ghost.model.accent;

test("orange and yellow parts are accents; white, cream, grey, blue and dark are not", () => {
  assert.equal(accentShare(240, 150, 30, a), 1);     // orange
  assert.equal(accentShare(230, 190, 40, a), 1);     // yellow-gold
  assert.ok(accentShare(225, 185, 110, a) > 0.5);    // pale gold
  for (const [r, g, b] of [[245, 245, 240], [235, 215, 190], [128, 128, 128], [60, 120, 220], [40, 25, 8]])
    assert.equal(accentShare(r, g, b, a), 0, `${r},${g},${b}`);
});

test("an accent takes the ghost's colour and keeps its own shade", () => {
  assert.deepEqual(retint(240, 150, 30, 0xff0000), [240, 0, 0]);
  const dark = retint(120, 75, 15, 0x4de1ff), light = retint(240, 150, 30, 0x4de1ff);
  assert.ok(dark[2] < light[2] && light[2] === 240 && light[0] < light[2]);
});

test("a half accent is painted half way", () => assert.deepEqual(retint(200, 100, 0, 0x0000ff, 0.5), [100, 50, 100]));
