// worldmap-clan.test.mjs — clans part 2 (design-clans.md, owner 2026-12-09
// decision 1): a clan member's square is framed in the clan's colour on the
// world map. The player's own colour never changes; the frame sits in the
// gap around the square. Model (a "#rrggbb" only) and painter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";

function fakeCtx(){
  const calls = [];
  const rec = (name) => (...a) => calls.push([name, ...a]);
  const ctx = { calls, fillStyle: "", lineWidth: 1, globalAlpha: 1 };
  for (const n of ["fillRect", "clearRect", "beginPath", "arc", "fill", "stroke", "lineTo", "closePath", "save", "restore",
                   "translate", "moveTo", "quadraticCurveTo", "bezierCurveTo", "rect", "fillText", "strokeText"]) ctx[n] = rec(n);
  let stroke = "";
  Object.defineProperty(ctx, "strokeStyle", { get: () => stroke, set: (v) => { stroke = v; } });
  ctx.strokeRect = (...a) => calls.push(["strokeRect", stroke, ctx.lineWidth, ...a]);
  return ctx;
}
const MSG = { t: "map", here: null, fog: [{ x: 3, y: 1 }], squares: [
  { x: 1, y: 1, whose: "foreign", label: "bob", frame: "#ff5ec8" },
  { x: 2, y: 1, whose: "mine", label: "a", frame: "javascript:x" },
  { x: 4, y: 1, whose: "empty", label: "" } ] };

test("model: a square's clan frame is kept only as #rrggbb; else null (fog too)", () => {
  const at = (x, y) => mapModel(MSG).cells.find((c) => c.x === x && c.y === y);
  assert.equal(at(1, 1).clan, "#ff5ec8");
  assert.equal(at(2, 1).clan, null, "not a colour: dropped");
  assert.equal(at(4, 1).clan, null);
  assert.equal(at(3, 1).clan, null);
});

test("painter: a clan square gets one frame in the clan colour on its cell's edge, the gap's width", () => {
  const palette = loadAssets().get("worldmap"), cellPx = 50;
  const ctx = fakeCtx();
  paintWorldMap(ctx, mapModel(MSG), { cellPx, palette });
  const clan = ctx.calls.filter((c) => c[0] === "strokeRect" && c[1] === "#ff5ec8");
  assert.equal(clan.length, 1);
  const w = Math.round(cellPx * 0.08);
  assert.deepEqual(clan[0].slice(2), [w, w / 2, w / 2, cellPx - w, cellPx - w], "cell (1,1) is the map's corner");
});
