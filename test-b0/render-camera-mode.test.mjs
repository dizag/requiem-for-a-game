// render-camera-mode.test.mjs — desktop Task 4: the game renderer's camera
// mode. "follow-rotate" (the default, mobile) is unchanged; "fixed-north"
// draws the maze north-up, fitted to the surface (camera-fit.js), and its
// toScreen is the last frame's fit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./fixtures/core.mjs";
import { buildView } from "../src/core/view.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../src/adapters/render-canvas2d/render.js";
import en from "../src/lang/en.js";
import { DESKTOP } from "../src/config/desktop.js";

// a canvas whose 2d context takes any call
function fakeCanvas(W, H){
  const grad = { addColorStop(){} };
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "measureText") return () => ({ width: 10 });
      if (/^create.*Gradient$|^createPattern$/.test(k)) return () => grad;
      if (k === "getImageData") return () => ({ data: new Uint8ClampedArray(4) });
      return () => {}; },
    set(o, k, v){ o[k] = v; return true; },
  });
  return { width: W, height: H, dataset: {}, getContext: () => ctx };
}

// one 28×31 view (seed 7: my hero at 14,27), the camera turned by `angle`
function setup(angle){
  const w = createWorld({ seed: 7 });
  w.state = "play";
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k, desktop: DESKTOP });
  r.mount(fakeCanvas(800, 600));
  const v = buildView(w, 0, { camera: { angle } });
  return { r, v };
}

test("the camera defaults to follow-rotate", () => {
  assert.equal(setup(0).r.camera(), "follow-rotate");
});

test("fixed-north: toScreen is the fit of 28×31 on 800×600, whatever the angle", () => {
  const { r, v } = setup(0.7);
  assert.equal(v.cols, 28); assert.equal(v.rows, 31);
  r.setCamera("fixed-north");
  assert.equal(r.camera(), "fixed-north");
  r.frame(v, 0);
  // the fit (Task 3): cell 19, ox 134, oy 5.5; a cell's centre is half a
  // cell in, as the whole-map renderer (whole.js) maps it
  assert.deepEqual(r.toScreen(v, 0, 0), [134 + 9.5, 5.5 + 9.5]);
  const turned = { ...v, camera: { angle: 2.1 } };
  assert.deepEqual(r.toScreen(turned, 0, 0), [143.5, 15]);
});

test("setCamera with an unknown mode keeps the old one", () => {
  const { r } = setup(0);
  r.setCamera("fixed-north");
  r.setCamera("bogus");
  assert.equal(r.camera(), "fixed-north");
});

test("fixed-north needs the desktop numbers (opts.desktop)", () => {
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k });
  r.setCamera("fixed-north");
  assert.equal(r.camera(), "follow-rotate");
});

test("follow-rotate toScreen is unchanged (recorded before Task 4)", () => {
  const { r, v } = setup(0.7);
  r.frame(v, 0);
  assert.deepEqual([r.toScreen(v, 0, 0), r.toScreen(v, 5, 7)],
    [[627.3269557367837, -548.7727470523014], [604.0263180125764, -257.2232996481857]]);
});

test("the compass texts exist in en", () => {
  assert.equal(en["queue.compass"], "QUEUED: {dir}");
  assert.equal(en["wall.compass"], "WALL — PRESS AN ARROW");
  assert.deepEqual(["dir.0", "dir.1", "dir.2", "dir.3"].map((k) => en[k]), ["NORTH", "EAST", "SOUTH", "WEST"]);
});
