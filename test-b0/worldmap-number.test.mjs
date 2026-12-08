// test-b0/worldmap-number.test.mjs — owner 2026-12-08: each known square of
// the world map shows its maze number, the same on every screen, so players
// can name a maze ("maze 7"). The number is the square's place on the
// world's spiral (relay-world.cjs spiralAt), counted from 1 at the centre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mazeNo } from "../src/app/worldmap/number.js";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";

const { spiralAt } = createRequire(import.meta.url)("../relay-world.cjs");
const P = loadAssets().get("worldmap");

test("the number is the square's spiral place + 1, for the first 500 squares", () => {
  for (let i = 0; i < 500; i++){
    const [x, y] = spiralAt(i);
    assert.equal(mazeNo({ x, y }), i + 1, x + "," + y);
  }
});

test("a bad square has no number", () => {
  for (const s of [null, undefined, {}, { x: 1 }, { x: 1.5, y: 0 }]) assert.equal(mazeNo(s), null);
});

const MSG = { t: "map", here: null, fog: [{ x: 2, y: 2 }], squares: [
  { x: 0, y: 0, whose: "mine", label: "a", home: { x: 0, y: 0 } },
  { x: 1, y: 0, whose: "foreign", label: "b", home: { x: 1, y: 0 } },
  { x: 0, y: 1, whose: "empty" }] };

test("the model: every known square carries its number, the fog none", () => {
  const m = mapModel(MSG);
  const at = (x, y) => m.cells.find((c) => c.x === x && c.y === y);
  assert.equal(at(0, 0).no, 1);
  assert.equal(at(1, 0).no, mazeNo({ x: 1, y: 0 }));
  assert.equal(at(0, 1).no, mazeNo({ x: 0, y: 1 }));
  assert.equal(at(2, 2).no, null);
});

function fakeCtx(){
  const calls = [];
  const ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "" };
  for (const k of ["fillRect", "strokeRect", "clearRect", "beginPath", "arc", "fill", "stroke", "lineTo", "closePath",
                   "save", "restore", "translate", "moveTo", "quadraticCurveTo", "bezierCurveTo", "rect"])
    ctx[k] = (...a) => calls.push([k, ...a]);
  for (const k of ["fillText", "strokeText"])
    ctx[k] = (...a) => calls.push([k, ...a, ctx.fillStyle, ctx.strokeStyle, ctx.textAlign]);
  return ctx;
}

test("the theme has the number's two colours", () => {
  for (const k of ["number", "numberRim"]) assert.equal(typeof P[k], "string", k);
  assert.notEqual(P.number, P.numberRim);
});

test("the painter writes each known square's number in its top-right corner, rimmed", () => {
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 24, palette: P });
  const texts = ctx.calls.filter((c) => c[0] === "fillText");
  const rims = ctx.calls.filter((c) => c[0] === "strokeText");
  assert.deepEqual(texts.map((c) => c[1]).sort(), ["1", String(mazeNo({ x: 0, y: 1 })), String(mazeNo({ x: 1, y: 0 }))].sort());
  assert.equal(rims.length, 3);
  for (const t of texts){
    assert.equal(t[4], P.number); assert.equal(t[6], "right");
  }
  // the centre square (0,0) is the bounds' (0,0): right half, top half of cell 0
  const c0 = texts.find((c) => c[1] === "1");
  assert.ok(c0[2] > 12 && c0[2] <= 24 && c0[3] < 12, "top-right of its cell");
});
