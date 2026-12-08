// render-ui-scale.test.mjs — desktop fix wave (final review I1): the desktop
// surface is CSS px x devicePixelRatio, so the renderer draws its screen UI
// (banner, hints, P labels, emblems, the minimap) x the UI scale
// (opts.desktop.uiScale, fixed-north only). follow-rotate (mobile) draws
// exactly the calls it drew before the fix (a hash recorded then).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createWorld } from "./fixtures/core.mjs";
import { buildView } from "../src/core/view.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../src/adapters/render-canvas2d/render.js";
import { DESKTOP } from "../src/config/desktop.js";

// a canvas whose 2d context records every call and every property set
function recCanvas(W, H){
  const log = [], grad = { addColorStop(){} };
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "measureText") return () => ({ width: 10 });
      if (/^create.*Gradient$|^createPattern$/.test(k)) return () => grad;
      if (k === "getImageData") return () => ({ data: new Uint8ClampedArray(4) });
      return (...a) => { log.push([k, ...a]); }; },
    set(o, k, v){ log.push(["=" + String(k), v]); o[k] = v; return true; },
  });
  return { log, canvas: { width: W, height: H, dataset: {}, getContext: () => ctx } };
}

// three frames: play with 2 heroes (emblems, P labels, hints), the WAITING
// screen, a banner (over)
function frames(mode, desk){
  const cv = recCanvas(460, 640), mini = recCanvas(460, 640);
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k, desktop: desk, seatEmblem: (i) => i });
  r.mount(cv.canvas, mini.canvas);
  r.setCamera(mode);
  const w = createWorld({ seed: 7, nHeroes: 2 });
  w.state = "play";
  w.heroes[0].want = (w.heroes[0].h + 1) % 4;
  r.frame(buildView(w, 0, { camera: { angle: 0.3 } }), 0);
  r.frame(buildView(w, 0, { camera: { angle: 0.3 }, net: { dead: false, watch: false, lobby: false } }), 0);
  w.state = "ready";
  r.frame(buildView(w, 0, { camera: { angle: 0.3 }, net: { dead: false, watch: false, lobby: false } }), 0);
  w.state = "over";
  r.frame({ ...buildView(w, 0, { camera: { angle: 0.3 } }), msg: "over.msg" }, 0);
  return { main: cv.log, mini: mini.log };
}
// the follow-rotate logs recorded on the renderer before the fix (ab3b58b)
const GOLDEN = ["50db4074bd43facd", "550a19097363618e"];
const hash = (log) => createHash("sha256").update(JSON.stringify(log)).digest("hex").slice(0, 16);
const big = (u) => ({ cellMin: DESKTOP.cellMin * u, cellMax: DESKTOP.cellMax * u, edgeCells: DESKTOP.edgeCells, uiScale: u });

test("follow-rotate (mobile): the same calls as before the fix, whatever uiScale", () => {
  const a = frames("follow-rotate", DESKTOP), b = frames("follow-rotate", big(2));
  assert.equal(hash(a.main), hash(b.main));
  assert.equal(hash(a.mini), hash(b.mini));
  assert.deepEqual([hash(a.main), hash(a.mini)], GOLDEN);
  assert.ok(a.main.some((c) => c[1] === "P2") && a.main.some((c) => c[1] === "banner.newGame"));
});

test("fixed-north at uiScale 1 draws no UI scale", () => {
  const { main, mini } = frames("fixed-north", big(1));
  assert.ok(!main.some((c) => c[0] === "scale" && c[1] === 2));
  assert.ok(!mini.some((c) => c[0] === "scale"));
});

test("fixed-north at uiScale 2: the banner, hints, labels and emblems are drawn x2", () => {
  const { main } = frames("fixed-north", big(2));
  const i = (pred, from = 0) => main.findIndex((c, j) => j >= from && pred(c));
  // the banner font comes right after a scale(2, 2) and its text sits at the
  // centre in UI units (460 / 2 / 2)
  const banner = i((c) => c[0] === "fillText" && c[1] === "banner.newGame");
  assert.ok(banner > 0);
  const lastScale = main.slice(0, banner).map((c) => c[0] + ":" + c[1]).lastIndexOf("scale:2");
  const lastRestore = main.slice(0, banner).map((c) => c[0]).lastIndexOf("restore");
  assert.ok(lastScale > lastRestore, "the banner is inside scale(2, 2)");
  assert.equal(main[banner][2], 460 / 2 / 2);
  // the P label of the other hero sits at its point / 2, under scale(2, 2)
  const p2 = i((c) => c[0] === "fillText" && c[1] === "P2");
  assert.ok(p2 > 0);
  assert.equal(main.slice(0, p2).map((c) => c[0] + ":" + c[1]).lastIndexOf("scale:2") > main.slice(0, p2).map((c) => c[0]).lastIndexOf("restore"), true);
  // the WAITING text: centre in UI units
  const wt = i((c) => c[0] === "fillText" && c[1] === "WAITING FOR THE MAZE TO START");
  assert.deepEqual(main[wt].slice(2), [115, 160]);
});

test("the minimap at uiScale 2 is drawn under scale(2, 2) on the top layer", () => {
  // a maze too big for the surface keeps the minimap in fixed-north
  const cv = recCanvas(300, 300), mini = recCanvas(300, 300);
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k, desktop: big(2) });
  r.mount(cv.canvas, mini.canvas);
  r.setCamera("fixed-north");
  const w = createWorld({ seed: 7 });
  w.state = "play";
  r.frame(buildView(w, 0, { camera: { angle: 0 } }), 0);
  const s = mini.log.findIndex((c) => c[0] === "scale");
  assert.deepEqual(mini.log[s], ["scale", 2, 2]);
  assert.ok(mini.log.findIndex((c) => c[0] === "fillRect") > s);
});
