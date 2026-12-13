// delivery-guide.test.mjs — owner 2026-12-06: while a package is carried,
// the door to leave by glows and an arrow by the hero points at it
// (render-canvas2d/guide.js; render.js draws them from opts.goal()).
// owner 2026-12-14: the arrow hangs on a big thin ring round the ship
// (render-canvas2d/guide-ring.js), a futuristic sight, in every look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { doorCell, spotCell, guideCell } from "../src/adapters/render-canvas2d/guide.js";
import { ringAt, ringRadius, cellSpan, drawRing } from "../src/adapters/render-canvas2d/guide-ring.js";

// a 5x4 maze: portals (2) at (2, 0) and (4, 2)
const V = { cols: 5, rows: 4, maze: [
  1, 1, 2, 1, 1,
  1, 0, 0, 0, 1,
  1, 0, 0, 0, 2,
  1, 1, 1, 1, 1] };

test("doorCell finds the portal cell on that side's border, else null", () => {
  assert.deepEqual(doorCell(V, "N", 2), { x: 2, y: 0 });
  assert.deepEqual(doorCell(V, "E", 2), { x: 4, y: 2 });
  assert.equal(doorCell(V, "S", 2), null, "no portal on the bottom row");
  assert.equal(doorCell(V, "W", 2), null);
  assert.equal(doorCell(V, "X", 2), null, "not a side");
  assert.equal(doorCell(V, null, 2), null, "no goal");
  assert.equal(doorCell(V, "N", undefined), null, "no portal value");
  assert.equal(doorCell(null, "N", 2), null);
});

test("ringAt: the ring sits on the ship, its arrow's angle toward the target; no arrow while the target is inside", () => {
  const a = ringAt([100, 100], [100, 0], 46);
  assert.equal(a.x, 100); assert.equal(a.y, 100); assert.equal(a.r, 46);
  assert.ok(Math.abs(a.ang + Math.PI / 2) < 1e-9);
  assert.deepEqual(ringAt([100, 100], [100, 90], 46), { x: 100, y: 100, r: 46, ang: null });
  assert.deepEqual(ringAt([100, 100], [100, 100], 46), { x: 100, y: 100, r: 46, ang: null }, "on the ship: no NaN");
  assert.equal(ringAt(null, [1, 1], 46), null);
  assert.equal(ringAt([1, 1], null, 46), null);
});

// owner 2026-12-14: "the ring is too big" -> about 1.5 maze squares round
// the ship, measured on screen, so it follows the zoom (within min..max px)
test("ringRadius / cellSpan: the ring is ring.cells squares wide on screen, kept within min..max px", () => {
  const R = { cells: 1.5, min: 28, max: 90 };
  assert.equal(ringRadius(R, 30), 45);
  assert.equal(ringRadius(R, 5), 28, "never smaller than min");
  assert.equal(ringRadius(R, 200), 90, "never bigger than max");
  assert.equal(ringRadius(R, NaN), 28, "no span: min");
  const turned = (x, y) => [10 + (x - y) * 18, 20 + (x + y) * 24];   // a turned, scaled grid
  assert.equal(cellSpan(turned, { x: 3, y: 4 }), 30);
});

// a recording 2D context: every call with the state it was drawn in
function rec(){
  const calls = [], ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, shadowBlur: 0, shadowColor: "" };
  for (const k of ["save", "restore", "translate", "rotate", "beginPath", "arc", "moveTo", "lineTo", "closePath", "fill", "stroke"])
    ctx[k] = (...a) => calls.push([k, ...a, { fill: ctx.fillStyle, stroke: ctx.strokeStyle, w: ctx.lineWidth, alpha: ctx.globalAlpha }]);
  return ctx;
}

test("drawRing: a thin big circle with ticks; the arrow, a bright arc and its fill only when there is an angle", async () => {
  const { loadAssets } = await import("../src/adapters/assets-pixelnight/theme.js");
  const G = loadAssets().get("guide"), R = G.ring;
  for (const k of ["cells", "min", "max", "w", "alpha", "glow", "ticks", "tickLen", "majorEvery", "majorLen", "tickAlpha", "spinMs", "arcDeg", "arcW", "arrow", "lift"])
    assert.equal(typeof R[k], "number", k);
  assert.ok(R.w <= 2, "a thin line");
  assert.ok(R.cells >= 1 && R.cells <= 2, "about a square and a half (owner: not bigger)");
  const withArrow = rec();
  drawRing(withArrow, G, { x: 10, y: 20, r: 44, ang: 0 }, 0);
  const circle = withArrow.calls.find((c) => c[0] === "arc" && c[3] === 44 && c[5] - c[4] >= Math.PI * 2 - 1e-9);
  assert.ok(circle, "the full circle at r");
  assert.ok(withArrow.calls.some((c) => c[0] === "stroke" && c.at(-1).w === R.w), "drawn with the thin line");
  assert.equal(withArrow.calls.filter((c) => c[0] === "fill").length, 1, "one fill: the arrow");
  assert.equal(withArrow.calls.filter((c) => c[0] === "fill")[0].at(-1).fill, G.arrow);
  assert.ok(withArrow.calls.some((c) => c[0] === "stroke" && c.at(-1).w === R.arcW), "the bright arc toward the target");
  const ticks = withArrow.calls.filter((c) => c[0] === "moveTo").length;
  assert.ok(ticks >= R.ticks, "a tick per step");
  const none = rec();
  drawRing(none, G, { x: 10, y: 20, r: 44, ang: null }, 0);
  assert.equal(none.calls.filter((c) => c[0] === "fill").length, 0, "no angle: no arrow");
  assert.equal(none.calls[0][0], "save"); assert.equal(none.calls.at(-1)[0], "restore");
});

test("drawRing: the ticks turn slowly, one turn per spinMs", async () => {
  const { loadAssets } = await import("../src/adapters/assets-pixelnight/theme.js");
  const G = loadAssets().get("guide");
  const firstTick = (ms) => { const c = rec(); drawRing(c, G, { x: 0, y: 0, r: 44, ang: null }, ms); return c.calls.find((k) => k[0] === "moveTo"); };
  const a = firstTick(0), b = firstTick(G.ring.spinMs / 4), c = firstTick(G.ring.spinMs);
  assert.notDeepEqual(a.slice(1, 3), b.slice(1, 3));
  assert.ok(Math.abs(a[1] - c[1]) < 1e-6 && Math.abs(a[2] - c[2]) < 1e-6);
});

// a frame on a recording canvas: the fill colours set, in order
const { createWorld } = await import("./fixtures/core.mjs");
const { buildView } = await import("../src/core/view.js");
const { loadAssets } = await import("../src/adapters/assets-pixelnight/theme.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
function fills(goal){
  const seen = [], grad = { addColorStop(){} };
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "measureText") return () => ({ width: 10 });
      if (/^create.*Gradient$|^createPattern$/.test(k)) return () => grad;
      return () => {}; },
    set(o, k, v){ if (k === "fillStyle") seen.push(v); o[k] = v; return true; },
  });
  const w = createWorld({ seed: 7, N: 1 });
  w.state = "play";
  const v0 = buildView(w, 0, { net: { dead: false, watch: false, lobby: false }, camera: { angle: 0 } });
  const maze = v0.maze.slice(); maze[Math.floor(v0.cols / 2)] = 2;    // a portal on the top row
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k, portal: 2, goal });
  r.mount({ width: 366, height: 510, dataset: {}, getContext: () => ctx });
  r.frame({ ...v0, maze }, 0);
  return seen;
}

test("the canvas: the goal side's door and the ring's arrow are drawn only while there is a goal", () => {
  const G = loadAssets().get("guide");
  assert.equal(fills(() => "N").filter((c) => c === G.door).length, 2, "the door glow and the ring's arrow");
  assert.ok(!fills(() => null).includes(G.door), "no goal: nothing");
  assert.ok(!fills(() => "S").includes(G.door), "no portal on that side: nothing");
  assert.ok(!fills(undefined).includes(G.door), "no goal port: nothing");
});

// owner 2026-12-06: in the destination maze the guide leads to the goal spot
test("spotCell / guideCell: my goal spot first, else the door", () => {
  const goals = [{ id: 1, x: 3, y: 2 }, { id: 0, x: 1, y: 1 }];
  const v = { ...V, me: 0, plugins: { mission: { goals } } };
  assert.deepEqual(spotCell(v), { x: 1, y: 1 });
  assert.deepEqual(guideCell(v, "N", 2), { x: 1, y: 1 }, "the spot beats the door");
  assert.equal(spotCell({ ...v, me: 2 }), null, "another's spot is not mine");
  assert.deepEqual(guideCell({ ...V, me: 0, plugins: {} }, "N", 2), { x: 2, y: 0 }, "no spot: the door");
  assert.equal(guideCell({ ...V, me: 0 }, null, 2), null);
});
