// command-plan.test.mjs — the COMMAND panel's small plan (command-plan.js):
// layout, taps to cells, drawPlan and heroMark (split from
// command-panel.test.mjs, final review I2: every file < 300 lines).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";
import { newState } from "../src/adapters/hud-dom/command-orders.js";

/** a small fake View: 10x10, a wall at (0,0), the plugins' entries */
function fakeView(plugins = {}){
  const maze = new Array(100).fill(0); maze[0] = 1;
  return { cols: 10, rows: 10, maze, ghosts: [], plugins };
}
const V = fakeView();

// ---- Task 3: the small plan (pure canvas drawing) ----
import { planLayout, planCell, drawPlan, heroMark } from "../src/adapters/hud-dom/command-plan.js";

/** a fake 2D context: records arc() calls with the fillStyle at fill(),
 *  and fillRect / strokeRect calls with their style */
function fakeCtx(){
  const rec = { arcFills: [], fillRects: [], strokeRects: [], lines: 0, texts: 0 };
  let arcs = 0;
  const ctx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, font: "", textAlign: "", textBaseline: "",
    save(){}, restore(){}, translate(){}, setLineDash(){},
    beginPath(){ arcs = 0; }, closePath(){}, moveTo(){}, lineTo(){ rec.lines++; },
    arc(){ arcs++; }, stroke(){},
    fill(){ for (let i = 0; i < arcs; i++) rec.arcFills.push(ctx.fillStyle); },
    fillRect(){ rec.fillRects.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha }); },
    strokeRect(){ rec.strokeRects.push({ style: ctx.strokeStyle, alpha: ctx.globalAlpha }); },
    fillText(){ rec.texts++; },
  };
  return { ctx, rec };
}
// the plan's sizes as main.js hands them from the numbers (% values)
const SZ = { fadeAlpha: DEFAULTS.PLAN_FADE, heroR: DEFAULTS.PLAN_HERO_R, meR: DEFAULTS.PLAN_ME_R,
             ghostSize: DEFAULTS.PLAN_GHOST, ringGap: DEFAULTS.PLAN_RING_GAP, iconSize: DEFAULTS.PLAN_ICON,
             routeR: DEFAULTS.PLAN_ROUTE_R, routeFont: DEFAULTS.PLAN_ROUTE_FONT };
const COL = { ghost: (ci) => "G" + ci, hero: (i, v) => (assert.ok(v && v.heroes), "H" + i), ink: "INK", ours: "OURS", foreign: "FOREIGN", wall: "WALL" };

test("planLayout fits the box", () => {
  assert.deepEqual(planLayout(28, 31, 300, 200), { cell: 6, w: 168, h: 186 });
  assert.equal(planLayout(200, 200, 100, 100).cell, 2);
});
test("planCell: inside -> cell, outside -> null", () => {
  const L = planLayout(10, 10, 100, 100);
  assert.deepEqual(planCell(L, V, 0, 0), [0, 0]);
  assert.deepEqual(planCell(L, V, 99, 99), [9, 9]);
  assert.equal(planCell(L, V, 100, 5), null);
  assert.equal(planCell(L, V, -1, 5), null);
});

/** a 10x10 View: 3 heroes (2 dead), hero 1 shielded (view.heroes[i].shield,
 *  where the View keeps every shield), 4 ghosts (ghost 3 eaten) */
function planView(extra = {}){
  const hero = (id, alive, shield) => ({ id, ci: id, x: 2 + id, y: 2, alive, shield, pow: 0 });
  return { ...fakeView(), mode: "classic", conquest: null, me: 0,
           heroes: [hero(0, true, false), hero(1, true, true), hero(2, false, false)],
           ghosts: [0, 1, 2, 3].map(ci => ({ x: 5, y: 5 + ci % 3, ci, eaten: ci === 3 })),
           ...extra };
}

test("drawPlan draws every live hero, shielded too, and every ghost", () => {
  const { ctx, rec } = fakeCtx();
  const S = newState(); S.ghost = 1;
  drawPlan(ctx, planView(), S, planLayout(10, 10, 100, 100), COL, SZ);
  const heroDots = rec.arcFills.filter(s => /^H\d$/.test(s));
  assert.deepEqual(heroDots.sort(), ["H0", "H1"]);
  const ghostSq = rec.fillRects.filter(r => /^G\d$/.test(r.style));
  assert.deepEqual(ghostSq.map(r => r.style).sort(), ["G0", "G1", "G2"], "three filled, the eaten one hollow");
  assert.deepEqual(rec.strokeRects.filter(r => r.style === "G3").length, 1, "the eaten ghost is hollow");
  assert.equal(ghostSq.find(r => r.style === "G1").alpha, 1);
  assert.equal(ghostSq.find(r => r.style === "G0").alpha, 0.6);
  // the ghosts not picked (not eaten) get a full-alpha rim in their colour
  const rims = rec.strokeRects.filter(r => r.alpha === 1 && /^G\d$/.test(r.style)).map(r => r.style);
  assert.deepEqual(rims.sort(), ["G0", "G2"]);
  assert.equal(rec.fillRects.filter(r => r.style === "WALL").length, 1);
});
test("drawPlan draws the picked ghost's points (state first, else the View)", () => {
  const S = newState(); S.ghost = 2; S.route = [[1, 1], [3, 1], [3, 3]];
  const a = fakeCtx();
  drawPlan(a.ctx, planView(), S, planLayout(10, 10, 100, 100), COL, SZ);
  assert.equal(a.rec.texts, 6, "three numbered route points: drawRoute's, then the plan's discs");
  assert.equal(a.rec.arcFills.filter(s => s === "G2").length, 3, "a filled disc per point in the ghost's colour");
  const S2 = newState(); S2.ghost = 2;
  const b = fakeCtx();
  const plugins = { "ghost-patrol": { show: false, ghosts: [{ ghost: 2, ci: 2, region: [1, 1, 4, 4] }] } };
  drawPlan(b.ctx, planView({ plugins }), S2, planLayout(10, 10, 100, 100), COL, SZ);
  assert.equal(b.rec.strokeRects.filter(r => r.style === "G2").length, 1, "the region from the View");
});
test("heroMark: owner / transit / attack, ours vs foreign", () => {
  const V = planView({ mode: "owned", conquest: { ownerSeat: 0 }, me: 0,
                       plugins: { portals: { transit: [1] } } });
  assert.deepEqual(heroMark(V, 0), { side: "ours", why: "owner" });
  assert.deepEqual(heroMark(V, 1), { side: "foreign", why: "transit" });
  assert.deepEqual(heroMark(V, 2), { side: "foreign", why: "attack" });
  const C = planView();
  assert.equal(heroMark(C, 1).why, "none");
  assert.equal(heroMark(planView({ mode: "conquest", conquest: { ownerSeat: 0 } }), 1).why, "none");
});
test("config: the small plan's sizes", () => {
  assert.deepEqual(SZ, { fadeAlpha: 60, heroR: 45, meR: 70, ghostSize: 80, ringGap: 25, iconSize: 100,
                        routeR: 6, routeFont: 9 });
});
test("drawPlan: the picked ghost's fade comes from sz", () => {
  const { ctx, rec } = fakeCtx();
  const S = newState(); S.ghost = 1;
  drawPlan(ctx, planView(), S, planLayout(10, 10, 100, 100), COL, { ...SZ, fadeAlpha: 50 });
  assert.equal(rec.fillRects.find(r => r.style === "G0").alpha, 0.5);
});
test("drawPlan rings each hero ours / foreign in owned mode", () => {
  const { ctx } = fakeCtx();
  const strokes = [];
  ctx.stroke = () => strokes.push(ctx.strokeStyle);
  const V = planView({ mode: "owned", conquest: { ownerSeat: 0 }, me: 0, plugins: { portals: { transit: [1] } } });
  drawPlan(ctx, V, newState(), planLayout(10, 10, 100, 100), COL, SZ);
  assert.ok(strokes.includes("OURS") && strokes.includes("FOREIGN"));
});

test("drawPlan: the route numbers are readable discs, ink on the ghost's colour", () => {
  const { ctx } = fakeCtx();
  const texts = [];
  ctx.fillText = (txt) => texts.push({ txt, style: ctx.fillStyle, font: ctx.font });
  const S = newState(); S.ghost = 2; S.route = [[1, 1], [3, 1]];
  drawPlan(ctx, planView(), S, planLayout(10, 10, 100, 100), COL, SZ);
  const plan = texts.filter(x => x.style === "INK");
  assert.deepEqual(plan.map(x => x.txt), ["1", "2"]);
  assert.ok(plan.every(x => x.font.includes(SZ.routeFont + "px")));
});
