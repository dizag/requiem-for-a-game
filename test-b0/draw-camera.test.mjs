// draw-camera.test.mjs — the camera turns behind the hero AS DRAWN (src/app/draw/camera.js).
// Pure: it is handed the drawn hero {h, snapped} and a frame time, never the world — so it
// cannot turn before or after the hero on the screen does (owner 2026-12-18: "the movement of
// the map stutters": the city is drawn round the camera).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDrawCam } from "../src/app/draw/camera.js";
import { DRAW } from "../src/config/draw.js";

const N = 0, E = 1, S = 2, W = 3, Q = Math.PI / 2, FRAME = 1000 / 120;
const run = (cam, hero, frames) => { let a; for (let i = 0; i < frames; i++) a = cam.frame(hero, FRAME); return a; };

test("no hero drawn yet: it stays; the first hero is taken at once as the goal", () => {
  const cam = createDrawCam();
  assert.equal(cam.frame(null, FRAME), 0);
  cam.frame({ h: E, snapped: true }, FRAME);
  assert.equal(cam.goal(), -Q, "behind a hero heading east");
});

test("a quarter turn of the drawn hero: the goal turns a quarter at once, the angle eases there evenly", () => {
  const cam = createDrawCam();
  run(cam, { h: N, snapped: false }, 200);
  const a0 = cam.frame({ h: N, snapped: false }, FRAME);
  assert.equal(a0, 0);
  const seen = [];
  for (let i = 0; i < 120; i++) seen.push(cam.frame({ h: E, snapped: false }, FRAME));
  assert.equal(cam.goal(), -Q);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] <= seen[i - 1] + 1e-12, "one way, no swing back");
  const steps = seen.slice(1).map((v, i) => Math.abs(v - seen[i]));
  for (let i = 1; i < steps.length && seen[i + 1] + Q > 0.01; i++) assert.ok(steps[i] <= steps[i - 1] + 1e-12, "each frame a little less: an ease, no lurch");
  assert.ok(Math.max(...steps.slice(1)) <= steps[0], "the last step in (camSnapRad) is no lurch either");
  // the time constant: after camEaseMs, 1/e of the turn is left
  const k = Math.round(DRAW.camEaseMs / FRAME) - 1;
  assert.ok(Math.abs((seen[k] + Q) / Q - Math.exp(-1)) < 0.03);
  assert.equal(seen[seen.length - 1], -Q, "and it arrives (camSnapRad)");
});

test("it goes round the short way and keeps count of full turns (no unwinding spin)", () => {
  const cam = createDrawCam();
  run(cam, { h: N }, 5);
  for (const h of [E, S, W, N, E]) run(cam, { h }, 150);
  assert.ok(Math.abs(cam.goal() + 5 * Q) < 1e-9, "five quarters the same way: no jump back across the full turn");
  run(cam, { h: N }, 150);
  assert.ok(Math.abs(cam.goal() + 4 * Q) < 1e-9);
});

test("a half turn (the hero turned back) goes on the side of the last quarter turn, as the world's rule does", () => {
  const cam = createDrawCam();
  run(cam, { h: N }, 5); run(cam, { h: E }, 150);          // a right turn
  run(cam, { h: W }, 150);
  assert.ok(Math.abs(Math.abs(cam.goal() + Q) - 2 * Q) < 1e-9, "half a turn from where it was");
});

test("a drawn hero that was put somewhere at once (respawn, portal): the goal is the nearest angle behind it", () => {
  const cam = createDrawCam();
  run(cam, { h: N }, 5); for (const h of [E, S, W, N, E, S]) run(cam, { h }, 150);
  const before = cam.goal();
  cam.frame({ h: N, snapped: true }, FRAME);
  assert.ok(Math.abs(cam.goal() - before) <= Math.PI + 1e-9, "no spin through the turns it had counted");
  assert.ok(Math.abs(Math.sin(cam.goal())) < 1e-9 && Math.cos(cam.goal()) > 0, "behind a hero heading north");
});

test("held (a camera that never turns): the angle stays, the heading is still followed for later", () => {
  const cam = createDrawCam();
  run(cam, { h: N }, 5);
  const a = cam.frame({ h: E }, FRAME, true);
  assert.equal(a, 0);
  assert.equal(cam.goal(), -Q);
});
