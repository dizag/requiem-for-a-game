// delivery-guide.test.mjs — owner 2026-12-06: while a package is carried,
// the door to leave by glows and an arrow by the hero points at it
// (render-canvas2d/guide.js; render.js draws them from opts.goal()).
import { test } from "node:test";
import assert from "node:assert/strict";
import { doorCell, spotCell, guideCell, arrowAt } from "../src/adapters/render-canvas2d/guide.js";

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

test("arrowAt: gap px toward the door; none when the door is that close", () => {
  const a = arrowAt([100, 100], [100, 0], 46);
  assert.equal(a.x, 100); assert.equal(a.y, 54);
  assert.ok(Math.abs(a.ang + Math.PI / 2) < 1e-9);
  assert.equal(arrowAt([100, 100], [100, 90], 46), null);
  assert.equal(arrowAt([100, 100], [100, 100], 46), null, "on the hero: no NaN");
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

test("the canvas: the goal side's door and the arrow are drawn only while there is a goal", () => {
  const G = loadAssets().get("guide");
  assert.equal(fills(() => "N").filter((c) => c === G.door).length, 2, "the door glow and the arrow");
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
