// test-b0/worldmap-own.test.mjs — owner 2026-12-08: my own squares on the
// world map carry a frame, so I find them at a glance even when another
// player has my colour. A light line on the square's edge with a dark line
// inside it, so it reads on any colour; others' squares, empty ones and
// the fog get none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";

const P = loadAssets().get("worldmap");
const MSG = { t: "map", here: null, fog: [{ x: 5, y: 5 }], squares: [
  { x: 0, y: 0, whose: "mine", label: "a", tag: "9E1", home: { x: 0, y: 0 } },
  { x: 1, y: 0, whose: "mine", label: "a", home: { x: 0, y: 0 } },
  { x: 2, y: 0, whose: "foreign", label: "b", home: { x: 2, y: 0 } },
  { x: 3, y: 0, whose: "empty" }] };

function fakeCtx(){
  const calls = [];
  const ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1 };
  for (const k of ["fillRect", "clearRect", "beginPath", "arc", "fill", "stroke", "lineTo", "closePath",
                   "save", "restore", "translate", "moveTo", "quadraticCurveTo", "bezierCurveTo", "rect",
                   "fillText", "strokeText"]) ctx[k] = (...a) => calls.push([k, ...a]);
  ctx.strokeRect = (...a) => calls.push(["strokeRect", ...a, ctx.strokeStyle, ctx.lineWidth]);
  return ctx;
}
const paint = (ctx) => paintWorldMap(ctx, mapModel(MSG), { cellPx: 24, palette: P, framePx: 2 });
const strokes = (ctx, colour) => ctx.calls.filter((c) => c[0] === "strokeRect" && c[5] === colour);

test("the theme has the frame's two colours, unlike the attack and viewing frames", () => {
  for (const k of ["own", "ownRim"]) assert.equal(typeof P[k], "string", k);
  for (const k of ["attack", "viewing", "ownRim"]) assert.notEqual(P.own, P[k], k);
});

test("each of my squares gets one light frame and one dark line; nobody else's", () => {
  const ctx = fakeCtx();
  paint(ctx);
  const light = strokes(ctx, P.own), dark = strokes(ctx, P.ownRim);
  assert.equal(light.length, 2);
  assert.equal(dark.length, 2);
  // inside my two cells (0..24 and 24..48 across, 0..24 down), nowhere else
  for (const [i, s] of light.entries()){
    assert.ok(s[1] > i * 24 && s[1] + s[3] < (i + 1) * 24, "inside cell " + i);
    assert.equal(s[6], 2, "framePx wide");
  }
  // the dark line sits inside the light one
  for (const i of [0, 1]) assert.ok(dark[i][1] > light[i][1] && dark[i][3] < light[i][3]);
});

test("the frame is under the owner's characters: drawn before them", () => {
  const ctx = fakeCtx();
  paint(ctx);
  const firstFrame = ctx.calls.findIndex((c) => c[0] === "strokeRect" && c[5] === P.own);
  const firstTag = ctx.calls.findIndex((c) => c[0] === "fillText" && c[1] === "9E1");
  assert.ok(firstFrame >= 0 && firstFrame < firstTag);
});

test("no frame without my squares", () => {
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel({ ...MSG, squares: MSG.squares.slice(2) }), { cellPx: 24, palette: P, framePx: 2 });
  assert.equal(strokes(ctx, P.own).length + strokes(ctx, P.ownRim).length, 0);
});
