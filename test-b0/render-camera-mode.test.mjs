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
import { MODES } from "../src/adapters/render-canvas2d/camera-modes.js";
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

test("follow-rotate at followZoom: everything that much nearer my hero, who stays put", () => {
  const [full, half] = [1, 0.5].map((followZoom) => {
    const { v } = setup(0.7), h = v.heroes[v.me];
    const r = createCanvas2D({ assets: loadAssets(), t: (k) => k, desktop: DESKTOP, followZoom });
    r.mount(fakeCanvas(460, 640));
    r.frame(v, 0);
    return { me: r.toScreen(v, h.x, h.y), far: r.toScreen(v, h.x + 4, h.y - 6) };
  });
  assert.deepEqual(half.me, full.me);
  for (const i of [0, 1]) assert.ok(Math.abs((half.far[i] - half.me[i]) - (full.far[i] - full.me[i]) / 2) < 1e-9);
});

test("follow-rotate at followZoom: the drawn window reaches as much farther", () => {
  const { v } = setup(0), at = v.heroes[v.me];
  const wide = (zoom) => { const w = MODES["follow-rotate"].frame(v, at, 460, 640, null, null, zoom).window; return w.x1 - w.x0; };
  assert.equal(wide(1), 28);
  assert.equal(wide(0.5), 56);
});

test("the compass texts exist in en", () => {
  assert.equal(en["queue.compass"], "QUEUED: {dir}");
  assert.equal(en["wall.compass"], "WALL — PRESS AN ARROW");
  assert.deepEqual(["dir.0", "dir.1", "dir.2", "dir.3"].map((k) => en[k]), ["NORTH", "EAST", "SOUTH", "WEST"]);
});

// fix round 1 (review): fixed-north's ghosts, minimap and fit reset

// a canvas that notes its context's fillRect calls (the minimap's background)
function notingCanvas(W, H, log){
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "fillRect") return (...a) => log.push(a);
      if (k === "measureText") return () => ({ width: 10 });
      return () => {}; },
    set(o, k, v){ o[k] = v; return true; },
  });
  return { width: W, height: H, getContext: () => ctx };
}

test("fixed-north: a ghost with see.maze false is not drawn, one with see.maze true is", () => {
  const { r, v } = setup(0);
  r.setCamera("fixed-north");
  const el = fakeCanvas(800, 600);
  r.mount(el);
  const g = v.ghosts[0];                  // seed 7 has one ghost: a second one, seen, beside it
  const ghosts = [{ ...g, see: { ...g.see, maze: false } }, { ...g, ci: 9, see: { ...g.see, maze: true } }];
  r.frame({ ...v, ghosts }, 0);
  const drawn = el.dataset.ghosts.split(",");
  assert.ok(!drawn.includes(String(ghosts[0].ci)), "the hidden ghost is not drawn");
  assert.ok(drawn.includes(String(ghosts[1].ci)), "the seen ghost is drawn");
});

test("fixed-north: the minimap is skipped while the whole maze fits", () => {
  const draw = (mode) => {
    const { r, v } = setup(0), log = [];
    r.setCamera(mode);
    r.mount(fakeCanvas(800, 600), notingCanvas(800, 600, log));
    r.frame(v, 0);
    return log.length;
  };
  assert.ok(draw("follow-rotate") > 0, "follow-rotate draws the minimap on the top layer");
  assert.equal(draw("fixed-north"), 0, "fixed-north, whole maze: no minimap");
});

// the 28×31 view widened to 40 columns (empty cells), my hero moved to x
function widened(v, x){
  const cols = 40, maze = new Array(cols * v.rows).fill(0);
  for (let y = 0; y < v.rows; y++)
    for (let c = 0; c < v.cols; c++) maze[y * cols + c] = v.maze[y * v.cols + c];
  const heroes = v.heroes.map((h, i) => (i === v.me ? { ...h, x } : h));
  return { ...v, cols, maze, heroes };
}

test("fixed-north: a new maze size gets a fresh fit, not the old one's dead zone", () => {
  // 300×300 is too small for 28×31 (cell 12): the camera follows the hero
  const { r, v } = setup(0);
  r.setCamera("fixed-north");
  r.mount(fakeCanvas(300, 300));
  r.frame(v, 0);
  const v2 = widened(v, 20);
  assert.equal(r.toScreen(v2, 0, 0), null, "no stale fit for a maze not drawn yet");
  r.frame(v2, 0);
  const fresh = setup(0).r;
  fresh.setCamera("fixed-north");
  fresh.mount(fakeCanvas(300, 300));
  fresh.frame(v2, 0);
  assert.deepEqual(r.toScreen(v2, 0, 0), fresh.toScreen(v2, 0, 0));
  // the old dead zone would have kept ox at -24 (hero x 20 still inside it)
  assert.deepEqual(r.toScreen(v2, 0, 0), [-96 + 6, -72 + 6]);
});
