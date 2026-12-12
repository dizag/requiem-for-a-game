// city-look.test.mjs — render-three-city/look-around.js: the desktop camera's zoom and drag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startLook, zoomLook, dragLook, settleLook, resetLook, metresPerPx } from "../src/adapters/render-three-city/look-around.js";
import { CITY_3D } from "../src/config/city-3d.js";

const c = CITY_3D.camera.look;

test("it starts at startM, not dragged", () => assert.deepEqual(startLook(c), { distM: c.startM, panX: 0, panZ: 0, idleMs: 0 }));
test("the wheel zooms out and in, held between minM and the whole maze", () => {
  const out = zoomLook(startLook(c), 1, 5000, c), inn = zoomLook(startLook(c), -1, 5000, c);
  assert.ok(out.distM > c.startM && inn.distM < c.startM);
  assert.equal(zoomLook(startLook(c), 100, 5000, c).distM, 5000);
  assert.equal(zoomLook(startLook(c), -100, 5000, c).distM, c.minM);
});
test("a drag moves the ground with the hand", () => {
  const s = dragLook(startLook(c), 10, -20, 2);
  assert.deepEqual([s.panX, s.panZ], [-20, 40]);
});
test("the view stays put holdMs, then glides back to the boat", () => {
  let s = dragLook(startLook(c), 100, 0, 1);
  s = settleLook(s, c.holdMs - 1, c);
  assert.equal(s.panX, -100);
  for (let i = 0; i < 300; i++) s = settleLook(s, 16, c);
  assert.ok(Math.abs(s.panX) < 1);
});
test("a double click puts it back", () => assert.deepEqual(resetLook(c), startLook(c)));
test("metres a pixel grow with the distance", () => {
  assert.ok(Math.abs(metresPerPx(100, 90, 200) - 1) < 1e-9);
  assert.ok(metresPerPx(200, 40, 800) > metresPerPx(100, 40, 800));
});
