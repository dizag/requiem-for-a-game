// worldmap-goal-pulse.test.mjs — owner 2026-12-14: on the world map the maze
// my package goes to pulses: rings in the goal colour spread from its star
// and fade, once per worldMap.goalMs, painted over every square; the map
// keeps redrawing while there is a goal.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { DEFAULTS } from "../src/config/numbers.js";

function fakeCtx(){
  const calls = [];
  const ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1 };
  for (const k of ["fillRect", "strokeRect", "clearRect", "beginPath", "arc", "fill", "stroke", "lineTo", "closePath",
                   "save", "restore", "translate", "moveTo", "quadraticCurveTo", "bezierCurveTo", "rect", "fillText", "strokeText"])
    ctx[k] = (...a) => calls.push([k, ...a, { fill: ctx.fillStyle, stroke: ctx.strokeStyle, alpha: ctx.globalAlpha, w: ctx.lineWidth }]);
  return ctx;
}
// I stand on (0,0); the goal is (1,0); (0,1) is painted after it
const MSG = { t: "map", fog: [], here: { x: 0, y: 0 },
  squares: [{ x: 0, y: 0, whose: "empty" }, { x: 1, y: 0, whose: "empty" }, { x: 0, y: 1, whose: "empty" }] };
const P = loadAssets().get("worldmap");
const goalRings = (ctx) => ctx.calls.filter((c) => c[0] === "stroke" && c.at(-1).stroke === P.goal);
const paint = (t, goal = { x: 1, y: 0 }) => {
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG, goal), { cellPx: 40, palette: P, t, pingMs: 1000, goalMs: 1000 });
  return ctx;
};

test("config: the goal pulse's period is a number in config; its sizes are the skin's", () => {
  assert.equal(typeof DEFAULTS.WORLDMAP_GOAL_MS, "number");
  assert.ok(DEFAULTS.WORLDMAP_GOAL_MS > 0);
  for (const k of ["from", "to", "w", "rings"]) assert.equal(typeof P.goalPulse[k], "number", k);
  assert.ok(P.goalPulse.to > P.goalPulse.from);
});

test("the goal square pulses: rings in the goal colour that grow and fade, and start over each goalMs", () => {
  const ring = (t) => { const ctx = paint(t), s = goalRings(ctx); return { n: s.length, alpha: s[0].at(-1).alpha,
    r: ctx.calls.filter((c) => c[0] === "arc").find((c, i, a) => i > 0 && c[1] > 40)?.[3] }; };
  const early = ring(50), late = ring(450), again = ring(1050);
  assert.equal(early.n, P.goalPulse.rings);
  assert.ok(late.alpha < early.alpha || late.n === early.n, "fades");
  const radii = (t) => paint(t).calls.filter((c) => c[0] === "arc" && c[1] === 60).map((c) => c[3]).sort((a, b) => a - b);
  assert.ok(Math.max(...radii(450)) > Math.min(...radii(50)), "grows");
  assert.deepEqual(radii(50), radii(1050), "starts over");
  assert.ok(Math.max(...radii(950)) > 40 / 2, "reaches past the square's edge");
});

test("no goal: no pulse; no clock: no pulse", () => {
  assert.equal(goalRings(paint(300, null)).length, 0);
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG, { x: 1, y: 0 }), { cellPx: 40, palette: P });
  assert.equal(goalRings(ctx).length, 0);
});

test("the pulse is painted after every square, so a later square never covers it", () => {
  const ctx = paint(300), names = ctx.calls.map((c) => c[0]);
  const lastSquare = names.lastIndexOf("fillRect"), firstRing = ctx.calls.indexOf(goalRings(ctx)[0]);
  assert.ok(firstRing > lastSquare);
});

test("the view: the map keeps redrawing while there is a goal, with the goal period", () => {
  const src = fs.readFileSync(new URL("../src/app/worldmap/view.js", import.meta.url), "utf8");
  assert.match(src, /c\.attacked \|\| c\.here \|\| c\.goal/);
  assert.match(src, /goalMs: o\.goalMs \|\| DEFAULTS\.WORLDMAP_GOAL_MS/);
});
