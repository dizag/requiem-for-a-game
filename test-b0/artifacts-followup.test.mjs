// artifacts-followup.test.mjs — the artifacts follow-up's leftovers
// (2026-11-22): a watcher without a seat sees no backpack; a jump's view
// note stays a short window (artifacts.json view.jumpKeep), so a page that
// catches up several ticks still sees every jump and the renderer draws
// each one exactly once; the halo's and the arc's line widths come from
// the theme's `art` section.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { packOf, setPack } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG, loadCatalog } = await import("../src/plugins/artifacts/catalog.js");
const { buildView } = await import("../src/core/view.js");
const view = await import("../src/plugins/artifacts/view.js");
const D = await import("../src/adapters/render-canvas2d/draw.js");
const { PIXEL_NIGHT: T } = await import("../src/adapters/assets-pixelnight/theme.js");
const { INTENT } = await import("../src/core/units.js");
const ART = (await import("../src/config/artifacts.json", { with: { type: "json" } })).default;

const USE = INTENT.indexOf("use");

function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  return w;
}
function recCtx(log = []){
  return new Proxy({ log }, {
    get: (o, k) => (k === "log" ? o.log : (...a) => { log.push([k, ...a]); }),
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
}
const arcsDrawn = (c) => c.log.filter((x) => x[0] === "quadraticCurveTo").length;

test("a watcher without a seat sees no backpack", () => {
  const w = world({ nHeroes: 2 });
  addTo(packOf(w, w.heroes[0]), CATALOG, "bombs", 2);
  assert.equal(view.viewData(w, 0).pack.length, 1, "seat 0 sees its pack");
  for (const seat of [null, undefined, -1, 7]) {
    const d = view.viewData(w, seat);
    assert.deepEqual([d.pack, d.sel, d.hp], [[], 0, 0], String(seat));
  }
  // through buildView: a watcher (seat -1) gets the empty pack, seat 0 its own
  assert.deepEqual(buildView(w, -1).plugins.artifacts.pack, []);
  assert.equal(buildView(w, 0).plugins.artifacts.pack.length, 1);
});

test("the jump window is a config number (view.jumpKeep, seconds) and checked", () => {
  assert.equal(CATALOG.view.jumpKeep, ART.view.jumpKeep);
  assert.equal(CATALOG.view.jumpKeepTicks, ART.view.jumpKeep * 20);
  const withKeep = (v) => ({ ...JSON.parse(JSON.stringify(ART)), view: { jumpKeep: v } });
  for (const bad of [0, -1, 11, "1", null]) {
    assert.throws(() => loadCatalog(withKeep(bad)), /artifacts: view\.jumpKeep/, String(bad));
  }
  assert.equal(loadCatalog(withKeep(0.01)).view.jumpKeepTicks, 1, "at least one tick");
  assert.equal(loadCatalog(withKeep(5)).sum, CATALOG.sum, "not in the catalog's sum");
});

test("jump notes of several ticks are all in the view, then leave after the window", () => {
  const w = world();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const h = w.heroes[0];
  setPack(w, h, [{ type: "jump", count: 3, left: null, hp: null }]);
  h.x = 9000; h.y = 27000; h.h = 0; h.want = 0;       // (9,27) north, a wall at (9,26)
  w.stepTick([USE]);
  const t1 = w.tick - 1;
  h.h = 2; h.want = 2;                                  // back south over the wall
  w.stepTick([USE]);
  const ticks = view.viewData(w, 0).jumps.map((j) => j.tick);
  assert.equal(ticks.length, 2, "both jumps, though the page did not look between them");
  assert.equal(ticks[0], t1);
  assert.notEqual(ticks[0], ticks[1]);
  // the note is outside every hash
  const hash = w.tickHash(), sums = JSON.stringify(w.layerSums());
  const fx = w.artFx; w.artFx = null;
  assert.equal(w.tickHash(), hash);
  assert.equal(JSON.stringify(w.layerSums()), sums);
  w.artFx = fx;
  for (let i = 0; i < CATALOG.view.jumpKeepTicks + 1; i++) w.stepTick();
  assert.deepEqual(view.viewData(w, 0).jumps, [], "gone after the window");
});

test("the renderer draws each jump once while its note stays in the view", () => {
  const arcs = D.createArcs(T), a = { id: 0, x0: 1, y0: 1, x1: 1, y1: 3, tick: 5 };
  const b = { ...a, tick: 9 }, curves = [];
  for (let f = 0; f < 20; f++){
    const c = recCtx();
    arcs(c, { jumps: f < 4 ? [a] : f < 16 ? [a, b] : [] });   // a stays 16 frames
    curves.push(arcsDrawn(c));
  }
  const n = T.art.arcFrames;
  // a: frames 0..n-1; b first seen at frame 4: frames 4..4+n-1
  const want = curves.map((_, f) => (f < n ? 1 : 0) + (f >= 4 && f < 4 + n ? 1 : 0));
  assert.deepEqual(curves, want, "each id:tick plays arcFrames frames, once");
  // two catch-up ticks in one frame: both arcs start together
  const c2 = recCtx();
  D.createArcs(T)(c2, { jumps: [a, b] });
  assert.equal(arcsDrawn(c2), 2);
});

test("the halo and arc line widths come from the theme", () => {
  assert.equal(typeof T.art.haloW, "number");
  assert.equal(typeof T.art.arcW, "number");
  const th = { ...T, art: { ...T.art, haloW: 7, arcW: 11 } };
  const hl = recCtx();
  D.drawHalos(hl, th, { shielded: [0] }, () => [0, 0]);
  assert.ok(hl.log.some((x) => x[0] === "=lineWidth" && x[1] === 7));
  const ac = recCtx();
  D.drawArc(ac, th, { x0: 0, y0: 0, x1: 0, y1: 2 }, 0);
  assert.ok(ac.log.some((x) => x[0] === "=lineWidth" && x[1] === 11));
});
