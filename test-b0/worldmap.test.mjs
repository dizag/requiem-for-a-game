// worldmap.test.mjs — world-map Task 11: the page's read-only world map
// (spec "Общата карта на страницата"). No DOM, no relay:
//  * src/app/worldmap/model.js mapModel(msg): the relay's {t:"map", here,
//    squares, fog} -> cells {x, y, fill, ownerIdx, here, label} + bounds;
//    ownerIdx from the owner's home square (tint.js, the colour), only the label is kept
//    (never a CID);
//  * src/adapters/render-canvas2d/world-map.js paintWorldMap: a square per
//    known cell (fillRect), an outline per fog cell (strokeRect), a mark
//    on mine-is-here, every colour from the theme;
//  * src/app/worldmap/controller.js: a map message goes to the view as its
//    model; the toggle opens and closes it and asks for a fresh map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapModel, cellAt } from "../src/app/worldmap/model.js";
import { createWorldMapController } from "../src/app/worldmap/controller.js";
import { paintWorldMap, ownerColour } from "../src/adapters/render-canvas2d/world-map.js";
import { tintOf, createSeatTints } from "../src/app/worldmap/tint.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { DEFAULTS } from "../src/config/numbers.js";

const MSG = {
  t: "map",
  here: { x: 1, y: 0 },
  squares: [
    { x: 0, y: 0, whose: "mine", label: "ana" },
    { x: 1, y: 0, whose: "foreign", label: "bob", home: { x: 1, y: 0 } },
  ],
  fog: [{ x: -1, y: 0 }, { x: 0, y: 1 }, { x: 2, y: -1 }],
};

test("model from message: 5 cells, their fills, here on one, bounds over all", () => {
  const m = mapModel(MSG);
  assert.equal(m.cells.length, 5);
  const at = (x, y) => m.cells.find((c) => c.x === x && c.y === y);
  assert.equal(at(0, 0).fill, "mine");
  assert.equal(at(1, 0).fill, "foreign");
  assert.equal(at(-1, 0).fill, "fog");
  assert.equal(at(0, 1).fill, "fog");
  assert.equal(at(2, -1).fill, "fog");
  assert.deepEqual(m.cells.filter((c) => c.here).map((c) => [c.x, c.y]), [[1, 0]]);
  assert.deepEqual(m.bounds, { x0: -1, y0: -1, x1: 2, y1: 1 });
});

test("model: an empty square, an unknown whose reads empty, no message is no cells", () => {
  const m = mapModel({ t: "map", here: null, squares: [
    { x: 0, y: 0, whose: "empty", label: "" }, { x: 1, y: 0, whose: "???", label: "" }], fog: [] });
  assert.deepEqual(m.cells.map((c) => c.fill), ["empty", "empty"]);
  assert.ok(m.cells.every((c) => c.here === false && c.ownerIdx === null));
  assert.deepEqual(mapModel(null).cells, []);
  assert.deepEqual(mapModel({ t: "map" }).cells, []);
});

test("same owner same colour: the owner's home square gives it, on every viewer's map", () => {
  const sq = [
    { x: 0, y: 0, whose: "foreign", label: "bob", home: { x: 0, y: 0 } },
    { x: 1, y: 0, whose: "foreign", label: "carol", home: { x: 1, y: 0 } },
    { x: 2, y: 0, whose: "foreign", label: "bob", home: { x: 0, y: 0 } },
    { x: 3, y: 0, whose: "mine", label: "ana", home: { x: 3, y: 0 } },
  ];
  const [b1, c, b2, mine] = mapModel({ t: "map", here: null, fog: [], squares: sq }).cells;
  assert.equal(b1.ownerIdx, b2.ownerIdx);
  assert.notEqual(b1.ownerIdx, c.ownerIdx);
  assert.ok(Number.isInteger(b1.ownerIdx) && Number.isInteger(c.ownerIdx));
  // owner 2026-12-05: one colour per player, mine too (my home square's)
  assert.equal(mine.ownerIdx, tintOf({ x: 3, y: 0 }), "my squares in my own colour");
  const homeless = mapModel({ t: "map", fog: [], squares: [{ x: 4, y: 0, whose: "mine", label: "a" }] });
  assert.equal(homeless.cells[0].ownerIdx, null, "no home: the palette's mine");
  // another viewer sees carol first: the colours do not move
  const other = mapModel({ t: "map", here: null, fog: [], squares: [sq[1], sq[0]] }).cells;
  assert.equal(other[0].ownerIdx, c.ownerIdx);
  assert.equal(other[1].ownerIdx, b1.ownerIdx);
  // owner 2026-12-09: no home known -> nobody's colour (the painter's grey)
  const lone = mapModel({ t: "map", fog: [], squares: [{ x: 2, y: 1, whose: "foreign", label: "x" }] });
  assert.equal(lone.cells[0].ownerIdx, null);
});

test("neighbouring homes never share a colour; no owner colour is red", () => {
  const owners = loadAssets().get("worldmap").owners;
  const col = (x, y) => ownerColour(owners, tintOf({ x, y }));
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++)
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]])
      assert.notEqual(col(x, y), col(x + dx, y + dy), `(${x},${y}) vs (${x + dx},${y + dy})`);
  assert.ok(owners.includes(col(-5, -2)), "a negative tint still picks a colour");
  for (const c of owners) assert.notEqual(c.toLowerCase(), "#ff3b30");
  assert.ok(!owners.includes(loadAssets().get("ghost").mini), "not the ghosts' red");
});

test("seat tints: the map's seats -> each seat's colour index, null when unknown", () => {
  const st = createSeatTints();
  assert.equal(st.of(0), null);
  st.onMap({ t: "map", seats: [{ x: 1, y: 0 }, null, { x: 0, y: 2 }] });
  assert.equal(st.of(0), tintOf({ x: 1, y: 0 }));
  assert.equal(st.of(1), null);
  assert.equal(st.of(2), tintOf({ x: 0, y: 2 }));
  assert.equal(st.of(7), null);
  st.onMap({ t: "map" });
  assert.equal(st.of(0), null, "a map with no seats forgets them");
});

// owner 2026-12-05: the maze I am in flies its owner's colour while it is away
test("seat tints: owner() is the tint of the owner of the square I am in", () => {
  const st = createSeatTints();
  assert.equal(st.owner(), null);
  st.onMap({ t: "map", here: { x: 2, y: 0 }, squares: [
    { x: 1, y: 0, whose: "foreign", home: { x: 9, y: 9 } },
    { x: 2, y: 0, whose: "foreign", home: { x: 5, y: -1 } }] });
  assert.equal(st.owner(), tintOf({ x: 5, y: -1 }));
  st.onMap({ t: "map", here: { x: 2, y: 0 }, squares: [{ x: 2, y: 0, whose: "empty" }] });
  assert.equal(st.owner(), null, "a free square has no owner colour");
});

test("no CID in the model: a cell keeps only the label", () => {
  const cid = "c-0123456789abcdef";
  const m = mapModel({ t: "map", here: { x: 0, y: 0 }, fog: [{ x: 1, y: 0, owner: cid }], squares: [
    { x: 0, y: 0, whose: "foreign", label: "bob", owner: cid, cid } ] });
  for (const c of m.cells)
    assert.deepEqual(Object.keys(c).sort(), ["attacked", "clan", "code", "emblem", "fill", "goal", "here", "label", "no", "ownerIdx", "tempo", "viewing", "x", "y"]);
  assert.equal(m.cells[0].label, "bob");
  assert.equal(m.cells[1].label, "");
  assert.ok(!JSON.stringify(m).includes(cid));
});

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

test("painter draws each cell: a square per known cell, an outline per fog cell, a here mark", () => {
  const palette = loadAssets().get("worldmap");
  const ctx = fakeCtx();
  const m = mapModel(MSG);
  paintWorldMap(ctx, m, { cellPx: 20, palette });
  const n = (name) => ctx.calls.filter((c) => c[0] === name).length;
  assert.equal(n("fillRect"), 2, "one square per non-fog cell");
  assert.equal(n("strokeRect"), 5, "one outline per fog cell, two lines round my square");
  // the here mark's arc; an owner's emblem draws inside save/restore
  let depth = 0, here = 0;
  for (const [name] of ctx.calls){ depth += name === "save" ? 1 : name === "restore" ? -1 : 0; here += name === "arc" && depth === 0; }
  assert.equal(here, 1, "one mark for here");
  assert.equal(n("save"), 1, "one emblem, on the foreign square (mine has no home)");
  // positions from the bounds' corner: (0,0) is one cell right, one down
  assert.ok(ctx.calls.some((c) => c[0] === "fillRect" && c[1] >= 20 && c[1] < 40 && c[2] >= 20 && c[2] < 40));
});

test("painter colours come from the theme, owners by ownerIdx", () => {
  const palette = loadAssets().get("worldmap");
  const seen = [];
  const ctx = fakeCtx();
  ctx.fillRect = (...a) => seen.push(ctx.fillStyle);
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 20, palette });
  assert.deepEqual(seen, [palette.mine, ownerColour(palette.owners, tintOf({ x: 1, y: 0 }))]);
  for (const k of ["mine", "empty", "fog", "here"]) assert.equal(typeof palette[k], "string", k);
  assert.ok(Array.isArray(palette.owners) && palette.owners.length >= 2);
});

test("the map's cell size is a config number", () => {
  assert.ok(Number.isInteger(DEFAULTS.WORLDMAP_CELL_PX) && DEFAULTS.WORLDMAP_CELL_PX > 0);
});

test("controller: a map message reaches the view; the toggle opens, asks, closes", () => {
  const shown = [], asked = [];
  let open = null;
  const view = { render(m){ shown.push(m); }, show(on){ open = on; } };
  const c = createWorldMapController({ view, ask: () => asked.push(1) });
  c.onMap(MSG);
  assert.equal(shown.length, 1);
  assert.deepEqual(shown[0], mapModel(MSG));
  c.toggle();
  assert.equal(open, true);
  assert.equal(asked.length, 1, "opening asks the relay for a fresh map");
  c.toggle();
  assert.equal(open, false);
  assert.equal(asked.length, 1);
  c.onMap({ t: "other" });
  assert.equal(shown.length, 1, "only map messages");
});

// owner 2026-12-06: a star on the square my carried package goes to
test("goal: exactly that square's cell is marked; none without a package", () => {
  const marked = (g) => mapModel(MSG, g).cells.filter((c) => c.goal).map((c) => [c.x, c.y]);
  assert.deepEqual(marked({ x: 1, y: 0 }), [[1, 0]]);
  assert.deepEqual(marked({ x: 2, y: -1 }), [[2, -1]], "a fog square too");
  assert.deepEqual(marked(null), []);
  assert.deepEqual(marked({ x: 9, y: 9 }), [], "off the known map: no star");
});

test("painter: a star (one closed path in the goal colour) on the goal cell", () => {
  const palette = loadAssets().get("worldmap");
  const fills = [];
  const ctx = fakeCtx();
  const fill = ctx.fill;
  ctx.fill = (...a) => { fills.push(ctx.fillStyle); return fill && fill.apply(ctx, a); };
  paintWorldMap(ctx, mapModel(MSG, { x: 0, y: 0 }), { cellPx: 20, palette });
  assert.equal(typeof palette.goal, "string");
  assert.ok(fills.includes(palette.goal), "the star is filled in the goal colour");
  const before = fills.length; fills.length = 0;
  paintWorldMap(ctx, mapModel(MSG), { cellPx: 20, palette });
  assert.ok(!fills.includes(palette.goal) && fills.length === before - 1, "no star without a goal");
});

test("controller: redraw paints the last map again with the current goal", () => {
  const shown = [];
  let goal = null;
  const c = createWorldMapController({ view: { render(m){ shown.push(m); }, show(){} }, goal: () => goal });
  c.redraw();
  assert.equal(shown.length, 0, "no map yet: nothing to redraw");
  c.onMap(MSG);
  goal = { x: 1, y: 0 };
  c.redraw();
  assert.equal(shown.length, 2);
  assert.deepEqual(shown[1], mapModel(MSG, goal));
});

// final fix 4: the map fits a small screen — CSS only (index.html); owner
// 2026-12-08: by a box that fits and scrolls, the canvas keeps its full size
test("the world-map box fits a small screen and scrolls (CSS)", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const rule = page.match(/\.worldmap-scroll\{([^}]*)\}/);
  assert.ok(rule, "no .worldmap-scroll rule");
  assert.match(rule[1], /max-width:100%/);
  assert.match(rule[1], /overflow:auto/);
});

test("model: Market T3 - a market square fills as market", () => {
  const m = mapModel({ t: "map", here: null, squares: [{ x: 0, y: 0, whose: "market", label: "" }], fog: [] });
  assert.equal(m.cells[0].fill, "market");
});

test("painter: owner 2026-12-09 - a market cell draws the stall sign (arcs), a normal cell does not", () => {
  const palette = loadAssets().get("worldmap");
  const one = (fill) => {
    const ctx = fakeCtx();
    paintWorldMap(ctx, { cells: [{ x: 0, y: 0, fill, ownerIdx: null, here: false }], bounds: { x0: 0, y0: 0, x1: 0, y1: 0 } }, { cellPx: 40, palette });
    return ctx.calls;
  };
  const arcs = (calls) => calls.filter((c) => c[0] === "arc").length;
  assert.equal(arcs(one("market")), 5); // 4 scallops + the coin (owner 2026-12-12)
  assert.equal(arcs(one("empty")), 0);
  assert.equal(arcs(one("mine")), 0);
});
