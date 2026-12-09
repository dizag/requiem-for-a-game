// tower-flags.test.mjs — every tower flies a flag that can be seen (owner
// 2026-11-23: "не виждам знамената в собствената си стая"). The pennant's
// sizes are the theme's (tower.flag), it has a dark edge (tower.edge) so an
// owner's flag stands out from its ring of the same colour, and a free
// tower in an owned maze (holder -1) flies a grey one. Both drawings (the
// towers plugin, the siege towers of draw.js) draw the same pennant.
import { test } from "node:test";
import assert from "node:assert/strict";

const { drawTowers, pluginTheme, themeOf, CELL } = await import("../src/adapters/render-canvas2d/draw.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const towersView = await import("../src/plugins/towers/view.js");

function recCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){ return k in props ? props[k] : (...a) => { log.push([k, ...a]); }; },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
// the fill colours of the closed triangles (the pennants)
function pennants(log){
  const out = []; let fill = null, closed = false;
  for (const e of log){
    if (e[0] === "=fillStyle") fill = e[1];
    if (e[0] === "closePath") closed = true;
    if (e[0] === "fill" && closed){ out.push(fill); closed = false; }
    if (e[0] === "beginPath") closed = false;
  }
  return out;
}
// the pennant's top: the lowest y of a moveTo (the pole's top)
const poleTop = (log) => Math.min(...log.filter(e => e[0] === "moveTo" || e[0] === "lineTo").map(e => e[2]));

const T = themeOf(loadAssets(PIXEL_NIGHT));
const F = PIXEL_NIGHT.tower.flag;

test("theme: the tower flag's sizes and edge live in the theme", () => {
  for (const k of ["pole", "poleX", "foot", "w", "h", "poleW", "edgeW"])
    assert.equal(typeof F[k], "number", k);
  assert.ok(F.pole >= 1 && F.w >= 0.6, "a flag taller than a cell, wide enough to be seen");
  assert.equal(typeof PIXEL_NIGHT.tower.edge, "string");
  const pt = pluginTheme(T);
  assert.deepEqual(pt.flag, F);
  assert.equal(pt.edge, PIXEL_NIGHT.tower.edge);
});

test("siege towers: a free tower flies a grey flag, a held one its holder's, both edged", () => {
  const v = { simMs: 0, heroes: [{}], nHeroes: 8 };
  const log = [];
  drawTowers(recCtx(log), T, v,
             [{ x: 1, y: 5, holder: -1, ready: true }, { x: 3, y: 5, holder: 0, ready: false }], () => true);
  const p = pennants(log);
  assert.equal(p.length, 2, "two pennants");
  assert.equal(p[0], PIXEL_NIGHT.tower.neutral, "the free tower's flag is grey");
  assert.notEqual(p[1], PIXEL_NIGHT.tower.neutral, "the held tower's flag is in colour");
  assert.ok(log.some(e => e[0] === "=strokeStyle" && e[1] === PIXEL_NIGHT.tower.edge), "dark edge");
  assert.equal(poleTop(log), 5 * CELL - F.pole * CELL, "pole as tall as the theme says");
});

test("towers plugin: the same pennant (theme sizes, dark edge) on every tower", () => {
  const theme = pluginTheme(T);
  const log = [];
  towersView.draw2d(recCtx(log), { simMs: 0, ownerCi: 0,
    towers: [{ x: 1, y: 5, taken: true }, { x: 3, y: 5, taken: false }] }, theme);
  const p = pennants(log);
  // owner 2026-12-09: an owner the page cannot name flies grey too
  assert.deepEqual(p, [PIXEL_NIGHT.tower.neutral, PIXEL_NIGHT.tower.neutral]);
  assert.ok(log.some(e => e[0] === "=strokeStyle" && e[1] === PIXEL_NIGHT.tower.edge), "dark edge");
  assert.equal(poleTop(log), 5 * CELL - F.pole * CELL);
});

// owner 2026-12-05: "когато играч влезе да му се назначи цвят и с този цвят
// да се оцветяват взетите кули и лабиринти" — a known player's own colour
// (its home square's tint into palette.seat) wins over the seat's
test("a player's own colour: hero, siege flag and plugin flag", async () => {
  const { heroCol } = await import("../src/adapters/render-canvas2d/draw.js");
  const { ownerColour } = await import("../src/adapters/render-canvas2d/world-map.js");
  const own = ownerColour(T.pal.seat, 5);
  const v = { simMs: 0, heroes: [{ ci: 0 }, { ci: 1 }], nHeroes: 8, siege: { towers: [] } };
  const tint = (i) => (i === 1 ? 5 : null);
  assert.equal(heroCol(T, v, 1, tint), own, "the hero in its own colour");
  assert.equal(heroCol(T, v, 0, tint), heroCol(T, v, 0), "unknown: the seat's colour");
  const log = [];
  drawTowers(recCtx(log), T, v, [{ x: 3, y: 5, holder: 1, ready: false }], () => true, tint);
  assert.deepEqual(pennants(log), [own], "the siege flag in the holder's own colour");
  const pt = pluginTheme(T, { seat: tint, owner: () => 2 });
  const plog = [];
  towersView.draw2d(recCtx(plog), { simMs: 0, ownerCi: 0, towers: [
    { x: 1, y: 5, taken: true, holder: 1 }, { x: 2, y: 5, taken: true }, { x: 3, y: 5, taken: true, holder: 0 }] }, pt);
  assert.deepEqual(pennants(plog), [own, ownerColour(T.pal.seat, 2), T.pal.player[0]],
                   "holder's own, the away owner's own, else the seat palette");
  const wm = loadAssets(PIXEL_NIGHT).get("worldmap").owners;
  assert.deepEqual([...wm], [...T.pal.seat], "the maps and the maze share one list");
});

// owner 2026-11-28: "виждам я чак когато взрива се нарисува" — a placed bomb
// was a bare dark disc on the dark floor; now the theme's rim, fuse and spark
test("artifacts: a placed bomb is drawn with the theme's light rim and lit fuse", async () => {
  const artView = await import("../src/plugins/artifacts/view.js");
  const pt = pluginTheme(T);
  for (const k of ["bomb", "bombRim", "fuse", "spark"]) assert.equal(pt[k], PIXEL_NIGHT.art[k], k);
  const log = [];
  artView.draw2d(recCtx(log), { bombs: [{ x: 2, y: 2, fuse: 9 }], flames: [] }, pt);
  assert.ok(log.some(e => e[0] === "=strokeStyle" && e[1] === PIXEL_NIGHT.art.bombRim), "light rim");
  assert.ok(log.some(e => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.art.spark), "lit spark");
});
