// worldmap-frames.test.mjs — remote command Task 3 (split from worldmap.test.mjs,
// final review I2): the world map's attacked and viewing frames, a click
// picks my maze (model marks, cellAt, controller pick, painter frames, pulse, wiring).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapModel, cellAt } from "../src/app/worldmap/model.js";
import { createWorldMapController } from "../src/app/worldmap/controller.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { DEFAULTS } from "../src/config/numbers.js";

// a recording 2D context
function fakeCtx(){
  const calls = [];
  const rec = (name) => (...a) => calls.push([name, ...a]);
  return { calls, fillStyle: "", strokeStyle: "", lineWidth: 1,
           fillRect: rec("fillRect"), strokeRect: rec("strokeRect"), clearRect: rec("clearRect"),
           beginPath: rec("beginPath"), arc: rec("arc"), fill: rec("fill"), stroke: rec("stroke"),
           lineTo: rec("lineTo"), closePath: rec("closePath"),
           // an owner's emblem (emblems.js) draws a path of its own
           save: rec("save"), restore: rec("restore"), translate: rec("translate"), moveTo: rec("moveTo"),
           quadraticCurveTo: rec("quadraticCurveTo"), bezierCurveTo: rec("bezierCurveTo"), rect: rec("rect"),
           // the maze number (owner 2026-12-08)
           fillText: rec("fillText"), strokeText: rec("strokeText") };
}

// ---- remote command Task 3: attacked and viewing frames, a click picks my maze
const RC = { t: "map", here: null, fog: [], squares: [
  { x: 1, y: 1, whose: "mine", label: "a", code: "A" },
  { x: 2, y: 1, whose: "mine", label: "a", code: "B" },
  { x: 3, y: 4, whose: "foreign", label: "bob", code: "A" },
  { x: 4, y: 4, whose: "empty", label: "" },
  { x: 3, y: 1, whose: "mine", label: "a", code: "C" } ] };
const MARKS = { attacked: new Set(["A"]), viewing: "B" };

test("model marks: my attacked maze, my viewed maze, a foreign code never attacked", () => {
  const cells = mapModel(RC, null, MARKS).cells;
  const at = (x, y) => cells.find((c) => c.x === x && c.y === y);
  assert.equal(at(1, 1).attacked, true);
  assert.equal(at(1, 1).viewing, false);
  assert.equal(at(2, 1).viewing, true);
  assert.equal(at(2, 1).attacked, false);
  assert.equal(at(3, 4).attacked, false, "a foreign square is never attacked");
  assert.equal(at(1, 1).code, "A");
  assert.equal(at(4, 4).code, "");
  assert.equal(at(4, 4).viewing, false, "no code is never viewed even with viewing empty");
  assert.ok(mapModel(RC).cells.every((c) => !c.attacked && !c.viewing), "no marks: none");
});

test("cellAt: pixel -> cell from the bounds corner; outside is null", () => {
  const m = mapModel(RC);   // bounds x0=1, y0=1, x1=4, y1=4
  assert.deepEqual(m.bounds, { x0: 1, y0: 1, x1: 4, y1: 4 });
  const c = cellAt(m, 10, 2 * 10 + 5, 3 * 10 + 5);   // offset (2,3) -> square (3,4)
  assert.deepEqual([c.x, c.y], [3, 4]);
  assert.deepEqual([cellAt(m, 10, 0, 0).x, cellAt(m, 10, 0, 0).y], [1, 1]);
  assert.equal(cellAt(m, 10, 1 * 10 + 5, 3 * 10 + 5), null, "a known-nothing square");
  assert.equal(cellAt(m, 10, 40, 5), null);
  assert.equal(cellAt(m, 10, -1, 5), null);
  assert.equal(cellAt(m, 10, 5, 400), null);
});

test("controller pick: my maze with a code -> onPick; foreign, empty, outside -> nothing", () => {
  const picked = [];
  const c = createWorldMapController({ view: { render(){}, show(){} }, cellPx: 10,
    marks: () => MARKS, onPick: (code) => picked.push(code) });
  c.pick(5, 5);
  assert.equal(picked.length, 0, "no map yet");
  c.onMap(RC);
  c.pick(5, 5);                 // (1,1) mine A
  assert.deepEqual(picked, ["A"]);
  c.pick(2 * 10 + 5, 3 * 10 + 5);   // (3,4) foreign
  c.pick(3 * 10 + 5, 3 * 10 + 5);   // (4,4) empty
  c.pick(500, 500);
  assert.deepEqual(picked, ["A"]);
});

test("painter: attacked cell -> strokeRect in palette.attack; viewing inside it; none unmarked", () => {
  const palette = loadAssets().get("worldmap");
  assert.equal(typeof palette.attack, "string");
  assert.equal(typeof palette.viewing, "string");
  assert.notEqual(palette.attack, palette.viewing);
  const strokes = [];
  const ctx = fakeCtx();
  ctx.strokeRect = (...a) => strokes.push({ style: ctx.strokeStyle, a, alpha: ctx.globalAlpha, w: ctx.lineWidth });
  const o = { cellPx: 20, palette, t: 0, pulseMs: 900, framePx: 2 };
  paintWorldMap(ctx, mapModel(RC, null, MARKS), o);
  const atk = strokes.filter((s) => s.style === palette.attack);
  const view = strokes.filter((s) => s.style === palette.viewing);
  assert.equal(atk.length, 1);
  assert.equal(view.length, 1);
  assert.equal(atk[0].w, 2);
  assert.ok(Math.abs(atk[0].alpha - 0.5) < 1e-9, "t=0: alpha 0.5");
  paintWorldMap(ctx, mapModel(RC, null, MARKS), { ...o, t: 225 });
  assert.ok(Math.abs(strokes.filter((s) => s.style === palette.attack)[1].alpha - 1) < 1e-9, "quarter pulse: alpha 1");
  strokes.length = 0;
  paintWorldMap(ctx, mapModel(RC), o);
  assert.equal(strokes.filter((s) => s.style === palette.attack || s.style === palette.viewing).length, 0);
  // both on one cell: the viewing frame sits inside the attack frame
  strokes.length = 0;
  paintWorldMap(ctx, mapModel(RC, null, { attacked: new Set(["A"]), viewing: "A" }), o);
  const a = strokes.find((s) => s.style === palette.attack).a, v = strokes.find((s) => s.style === palette.viewing).a;
  assert.ok(v[0] > a[0] && v[1] > a[1] && v[2] < a[2]);
});

test("numbers: pulse and frame are config numbers in range", () => {
  assert.equal(DEFAULTS.WORLDMAP_PULSE_MS, 900);
  assert.equal(DEFAULTS.WORLDMAP_FRAME_PX, 2);
});

test("pulse: repaints every frame while wanted, stops when not", async () => {
  const { createPulse } = await import("../src/app/worldmap/pulse.js");
  const q = [], painted = [];
  let want = true, t = 0;
  const p = createPulse({ raf: (f) => q.push(f), now: () => ++t, wanted: () => want, paint: (ms) => painted.push(ms) });
  p.kick(); p.kick();
  assert.equal(q.length, 1, "one loop only");
  q.shift()(); q.shift()();
  assert.deepEqual(painted, [1, 2]);
  want = false;
  q.shift()();
  assert.equal(q.length, 0);
  assert.equal(painted.length, 2);
  want = true; p.kick();
  assert.equal(q.length, 1, "can start again");
});

test("wiring: the book's change redraws; click on a pixel picks", async () => {
  const { WorldMapWiring } = await import("../src/app/worldmap/wiring.js");
  const subs = [], seen = {};
  const book = { codes: () => new Set(["A"]), onChange: (f) => subs.push(f) };
  const w = new WorldMapWiring({ state: { cur: null, addMine(){} }, roots: {}, cellPx: 10, palette: {}, book,
    onPick: () => {},
    createView: (roots, o) => { seen.view = o; return { render(m){ seen.m = m; }, show(){} }; } });
  w.onMap(RC);
  assert.equal(seen.m.cells.find((c) => c.code === "A" && c.fill === "mine").attacked, true);
  seen.m = null;
  subs[0]();
  assert.ok(seen.m, "redraw on change");
  const got = [];
  const w2 = new WorldMapWiring({ state: { cur: null, addMine(){} }, roots: {}, cellPx: 10, palette: {}, onPick: (c) => got.push(c),
    createView: (roots, o) => { seen.v2 = o; return { render(){}, show(){} }; } });
  w2.onMap(RC);
  seen.v2.onClick(5, 5);
  assert.deepEqual(got, ["A"]);
  new WorldMapWiring({ state: { cur: null }, roots: {}, cellPx: 10, palette: {}, createView: () => ({ render(){}, show(){} }) });
});
