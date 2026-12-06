// minimap-towers.test.mjs — the siege towers on the corner minimap
// (overlays.js drawMinimap): the holder's colour, only inside the strip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawMinimap } from "../src/adapters/render-canvas2d/overlays.js";

const T = {
  hud: { miniBg: "bg", miniRim: "rim" }, wall: { mini: "wall" }, ghost: { mini: "gh" },
  hero: { mini: "me", dead: "dead" },
  tower: { base: "base", edge: "edge", neutral: "grey",
           flag: { poleX: 0.2, pole: 0.9, foot: 0.1, poleW: 1, edgeW: 1, w: 0.6, h: 0.5 } },
};
/** a recording ctx: the fillStyle / strokeStyle at every fill / stroke */
function ctxRec(){
  const r = { fills: [], strokes: [] };
  const ctx = { fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    fillRect(){}, strokeRect(){}, fillText(){}, beginPath(){}, closePath(){},
    moveTo(){}, lineTo(){}, arc(){},
    fill(){ r.fills.push(ctx.fillStyle); }, stroke(){ r.strokes.push(ctx.strokeStyle); } };
  return { ctx, r };
}
const view = (towers) => ({ cols: 20, rows: 20, maze: new Array(400).fill(0), ghosts: [],
  heroes: [{ x: 5, y: 5, alive: true }, { x: 6, y: 6, alive: true }], me: 0,
  ...(towers ? { siege: { towers } } : {}) });
const heroCol = (v, i) => "hero" + i;

test("a held tower on the minimap: the holder's colour", () => {
  const { ctx, r } = ctxRec();
  drawMinimap(ctx, T, view([{ x: 3, y: 4, holder: 1, ready: false }]), 5, 5, heroCol);
  assert.ok(r.fills.includes("hero1") && r.strokes.includes("hero1"));
});
test("a neutral tower: the neutral colour", () => {
  const { ctx, r } = ctxRec();
  drawMinimap(ctx, T, view([{ x: 3, y: 4, holder: -1 }]), 5, 5, heroCol);
  assert.ok(r.fills.includes("grey"));
});
test("a tower outside the shown rows is not drawn (big maze strip)", () => {
  const v = view([{ x: 3, y: 60, holder: 1 }]);
  v.cols = 60; v.rows = 80; v.maze = new Array(4800).fill(0);
  const { ctx, r } = ctxRec();
  drawMinimap(ctx, T, v, 5, 5, heroCol);
  assert.ok(!r.fills.includes("hero1"));
});
test("no siege: nothing extra and no error", () => {
  const { ctx, r } = ctxRec();
  drawMinimap(ctx, T, view(null), 5, 5, heroCol);
  assert.ok(!r.fills.includes("base"));
});
