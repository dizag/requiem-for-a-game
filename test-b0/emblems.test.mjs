// test-b0/emblems.test.mjs — owner 2026-12-08: each player gets a small
// sign (crown, feather…) over its pacman and on its map squares, so two
// players of one colour still differ. The sign comes from the player's
// colour square, so it never changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tintOf, emblemOf, createSeatTints } from "../src/app/worldmap/tint.js";
import { mapModel } from "../src/app/worldmap/model.js";
import { drawEmblem, heroEmblem, EMBLEM_KINDS } from "../src/adapters/render-canvas2d/emblems.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";

const E = loadAssets().get("emblem");
const N = E.kinds.length, C = loadAssets().get("worldmap").owners.length;
const mod = (k, n) => ((k % n) + n) % n;

test("the theme's emblems are 8, all known to the painter, the same part on the map", () => {
  assert.equal(N, 8);
  for (const k of E.kinds) assert.ok(EMBLEM_KINDS.includes(k), k);
  assert.equal(new Set(E.kinds).size, N);
  assert.deepEqual(loadAssets().get("worldmap").emblem, E);
  for (const k of ["fill", "rim"]) assert.equal(typeof E[k], "string");
  for (const k of ["size", "lift"]) assert.ok(E[k] > 0);
});

test("(colour, emblem) is unique in any 8x8 block of the world", () => {
  for (const [x0, y0] of [[0, 0], [-3, 5], [11, -7]]){
    const seen = new Set();
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++)
      seen.add(mod(tintOf({ x, y }), C) + "/" + mod(emblemOf({ x, y }), N));
    assert.equal(seen.size, 64, "block at " + x0 + "," + y0);
  }
});

test("neighbouring squares, diagonals too, never share an emblem", () => {
  for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++)
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]])
      assert.notEqual(mod(emblemOf({ x, y }), N), mod(emblemOf({ x: x + dx, y: y + dy }), N), x + "," + y);
});

test("a seat's emblem comes from its colour square; unknown is null", () => {
  const st = createSeatTints();
  st.onMap({ t: "map", seats: [{ x: 2, y: 3 }, null] });
  assert.equal(st.emblem(0), emblemOf({ x: 2, y: 3 }));
  assert.equal(st.emblem(1), null);
  assert.equal(st.emblem(5), null);
});

test("the map model: a foreign square carries its owner's emblem, a fog cell none", () => {
  const m = mapModel({ t: "map", here: null, fog: [{ x: 4, y: 4 }], squares: [
    { x: 1, y: 0, whose: "foreign", label: "b", home: { x: 3, y: 2 } },
    { x: 2, y: 0, whose: "mine", label: "a", home: { x: 2, y: 0 } },
    { x: 5, y: 0, whose: "empty" }] });
  const at = (x, y) => m.cells.find((c) => c.x === x && c.y === y);
  assert.equal(at(1, 0).emblem, emblemOf({ x: 3, y: 2 }));
  assert.equal(at(2, 0).emblem, emblemOf({ x: 2, y: 0 }));
  assert.equal(at(5, 0).emblem, null);
  assert.equal(at(4, 4).emblem, null);
});

function fakeCtx(){
  const calls = [];
  const rec = (name) => (...a) => calls.push([name, ...a]);
  const ctx = { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, lineJoin: "" };
  for (const k of ["save", "restore", "translate", "beginPath", "moveTo", "lineTo", "arc", "rect",
                   "quadraticCurveTo", "bezierCurveTo", "closePath", "fill", "stroke"]) ctx[k] = rec(k);
  return ctx;
}

test("every emblem draws a closed, rimmed, filled shape at its place, upright", () => {
  for (let k = 0; k < N; k++){
    const ctx = fakeCtx();
    drawEmblem(ctx, E, k, 30, 40, 12);
    const names = ctx.calls.map((c) => c[0]);
    assert.deepEqual(ctx.calls.find((c) => c[0] === "translate"), ["translate", 30, 40]);
    assert.ok(names.includes("stroke") && names.includes("fill"), E.kinds[k]);
    assert.ok(!names.includes("rotate"));
    assert.equal(names[0], "save"); assert.equal(names.at(-1), "restore");
    assert.equal(ctx.fillStyle, E.fill);
  }
});

test("no index, no theme, an unknown name: nothing is drawn", () => {
  for (const [e, k] of [[E, null], [E, 1.5], [null, 1], [{ kinds: ["nope"] }, 0], [{ kinds: [] }, 0]]){
    const ctx = fakeCtx();
    drawEmblem(ctx, e, k, 0, 0, 10);
    assert.equal(ctx.calls.length, 0);
  }
});

test("negative indexes wrap, as the colours do", () => {
  const a = fakeCtx(), b = fakeCtx();
  drawEmblem(a, E, -1, 0, 0, 10); drawEmblem(b, E, N - 1, 0, 0, 10);
  assert.deepEqual(a.calls, b.calls);
});

test("a hero's emblem sits lift px above it; no seat lookup, nothing", () => {
  const ctx = fakeCtx();
  heroEmblem(ctx, E, (seat) => seat * 2, 3, [100, 200]);
  assert.deepEqual(ctx.calls.find((c) => c[0] === "translate"), ["translate", 100, 200 - E.lift]);
  const none = fakeCtx();
  heroEmblem(none, E, undefined, 3, [100, 200]);
  assert.equal(none.calls.length, 0);
});
