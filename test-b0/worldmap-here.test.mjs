// test-b0/worldmap-here.test.mjs — owner 2026-12-09: "I can't tell the
// white dot well". The here mark is a bigger dot with a dark rim and a ring
// that spreads from it, painted over every square; the always-open map
// centres on my square again each time I move to another square.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { hereKey } from "../src/app/worldmap/scroll.js";
import { DEFAULTS } from "../src/config/numbers.js";

function fakeCtx(){
  const calls = [];
  const ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1 };
  for (const k of ["fillRect", "strokeRect", "clearRect", "beginPath", "arc", "fill", "stroke", "lineTo", "closePath",
                   "save", "restore", "translate", "moveTo", "quadraticCurveTo", "bezierCurveTo", "rect", "fillText", "strokeText"])
    ctx[k] = (...a) => calls.push([k, ...a, { fill: ctx.fillStyle, stroke: ctx.strokeStyle, alpha: ctx.globalAlpha, w: ctx.lineWidth }]);
  return ctx;
}
// I stand on (0,0); (1,0) is painted after me in the list
const MSG = { t: "map", fog: [], here: { x: 0, y: 0 },
  squares: [{ x: 0, y: 0, whose: "empty" }, { x: 1, y: 0, whose: "empty" }, { x: 0, y: 1, whose: "empty" }] };
const arcs = (ctx) => ctx.calls.filter((c) => c[0] === "arc");

test("the here dot is big (a third of the square) and has a dark rim", () => {
  const P = loadAssets().get("worldmap");
  assert.equal(typeof P.hereRim, "string");
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 40, palette: P });
  const [dot] = arcs(ctx);
  const s = 40 - 2 * Math.round(40 * 0.08);
  assert.ok(dot[3] >= s * 0.3, "radius at least 0.3 of the square");
  assert.ok(ctx.calls.some((c) => c[0] === "stroke" && c.at(-1).stroke === P.hereRim), "a rim in hereRim");
  assert.ok(ctx.calls.some((c) => c[0] === "fill" && c.at(-1).fill === P.here));
});

test("the ping: a ring in the here colour spreads out and fades, once per pingMs", () => {
  const P = loadAssets().get("worldmap");
  const ring = (t) => {
    const ctx = fakeCtx();
    paintWorldMap(ctx, mapModel(MSG), { cellPx: 40, palette: P, t, pingMs: 1000 });
    const a = arcs(ctx);
    assert.equal(a.length, 2, "dot and ring");
    const strokes = ctx.calls.filter((c) => c[0] === "stroke" && c.at(-1).stroke === P.here);
    assert.equal(strokes.length, 1);
    return { r: a[1][3], alpha: strokes[0].at(-1).alpha };
  };
  const early = ring(100), late = ring(800), again = ring(1100);
  assert.ok(late.r > early.r, "it grows");
  assert.ok(late.alpha < early.alpha, "it fades");
  assert.ok(Math.abs(again.r - early.r) < 1e-9, "and starts over");
  assert.ok(late.r > 20, "it reaches past my square's edge");
});

test("the mark is painted after every square, so a later square never covers the ring", () => {
  const P = loadAssets().get("worldmap");
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 40, palette: P, t: 500, pingMs: 1000 });
  const lastSquare = ctx.calls.map((c) => c[0]).lastIndexOf("fillRect");
  const firstArc = ctx.calls.findIndex((c) => c[0] === "arc");
  assert.ok(firstArc > lastSquare);
});

test("no clock or no pingMs: the dot alone, no ring; globalAlpha back at 1", () => {
  const P = loadAssets().get("worldmap");
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 40, palette: P });
  assert.equal(arcs(ctx).length, 1);
  const c2 = fakeCtx();
  paintWorldMap(c2, mapModel(MSG), { cellPx: 40, palette: P, t: 300, pingMs: 1000 });
  assert.equal(c2.globalAlpha, 1);
});

test("hereKey: my square's key, empty with none", () => {
  assert.equal(hereKey(mapModel(MSG)), "0,0");
  assert.equal(hereKey(mapModel({ ...MSG, here: { x: 1, y: 0 } })), "1,0");
  assert.equal(hereKey(mapModel({ ...MSG, here: null })), "");
  assert.equal(hereKey(null), "");
});

test("numbers: the ping is a config number", () => {
  assert.equal(DEFAULTS.WORLDMAP_PING_MS, 1400);
});

// the view: a fake document with the map's template
function fakeDoc(){
  const box = { clientWidth: 80, clientHeight: 80, scrollLeft: 0, scrollTop: 0 };
  const canvas = { width: 0, height: 0, parentElement: box, addEventListener(){}, getContext: () => fakeCtx() };
  const el = { querySelectorAll: () => [], querySelector: () => canvas };
  const doc = { getElementById: () => ({ content: { firstElementChild: { cloneNode: () => el } } }), defaultView: null };
  const root = { ownerDocument: doc, hidden: false, replaceChildren(){} };
  return { root, box };
}
const big = (here) => {
  const squares = [];
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) squares.push({ x, y, whose: "empty" });
  return mapModel({ t: "map", fog: [], here, squares });
};

test("the view centres again when I move to another square, not on a redraw of the same one", async () => {
  const { createWorldMapView } = await import("../src/app/worldmap/view.js");
  const { root, box } = fakeDoc();
  const v = createWorldMapView({ root }, { cellPx: 40, palette: loadAssets().get("worldmap"), raf: () => 0, now: () => 0 });
  v.show(true);
  v.render(big({ x: 5, y: 8 }));
  assert.deepEqual([box.scrollLeft, box.scrollTop], [5 * 40 + 20 - 40, 8 * 40 + 20 - 40]);
  box.scrollLeft = 7; box.scrollTop = 9;           // the player scrolled
  v.render(big({ x: 5, y: 8 }));                   // a redraw, same square
  assert.deepEqual([box.scrollLeft, box.scrollTop], [7, 9]);
  v.render(big({ x: 5, y: 7 }));                   // I went up
  assert.deepEqual([box.scrollLeft, box.scrollTop], [5 * 40 + 20 - 40, 7 * 40 + 20 - 40]);
});
