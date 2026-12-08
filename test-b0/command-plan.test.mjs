// command-plan.test.mjs — the COMMAND panel's small plan (command-plan.js):
// layout, taps to cells, drawPlan and heroMark (split from
// command-panel.test.mjs, final review I2: every file < 300 lines).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";
// the panel's state: the picked group (S.sel); the orders come from the View
const newState = (...sel) => ({ sel: new Set(sel), type: "patrol", baitType: null });
const ROUTE_VIEW = { "ghost-route": { ghosts: [{ ghost: 2, ci: 2, route: [[1, 1], [3, 1], [3, 3]] }] } };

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
             routeR: DEFAULTS.PLAN_ROUTE_R, routeFont: DEFAULTS.PLAN_ROUTE_FONT,
             routeCover: DEFAULTS.PLAN_ROUTE_COVER, tower: DEFAULTS.PLAN_TOWER,
             pathAlpha: DEFAULTS.PLAN_PATH_ALPHA, pathDash: DEFAULTS.PLAN_PATH_DASH };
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
  const S = newState(1);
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
test("drawPlan draws the picked group's orders from the View", () => {
  const a = fakeCtx();
  drawPlan(a.ctx, planView({ plugins: ROUTE_VIEW }), newState(2), planLayout(10, 10, 100, 100), COL, SZ);
  assert.equal(a.rec.texts, 3, "three numbered route points, the plan's discs only");
  assert.equal(a.rec.arcFills.filter(s => s === "G2").length, 3, "a filled disc per point in the ghost's colour");
  const b = fakeCtx();
  const plugins = { "ghost-patrol": { show: false, ghosts: [{ ghost: 2, ci: 2, center: [2, 2], area: [[1, 1], [2, 1], [2, 2], [3, 2]] }] } };   // owner 2026-12-08: round patrol
  drawPlan(b.ctx, planView({ plugins }), newState(2), planLayout(10, 10, 100, 100), COL, SZ);
  // owner 2026-12-08: round patrol: the area is a mark per cell (fillRect, see-through), no outline
  assert.equal(b.rec.fillRects.filter(r => r.style === "G2" && r.alpha === 0.35).length, 4, "the area's cells from the View");
  const c = fakeCtx();
  drawPlan(c.ctx, planView({ plugins }), newState(0, 1), planLayout(10, 10, 100, 100), COL, SZ);
  assert.equal(c.rec.strokeRects.filter(r => r.style === "G2").length, 1, "a ghost out of the group: its rim only, no order");
  assert.equal(c.rec.fillRects.filter(r => r.style === "G2" && r.alpha === 0.35).length, 0, "no area marks");
});
test("drawPlan: the whole group is lit, the rest faded", () => {
  const { ctx, rec } = fakeCtx();
  drawPlan(ctx, planView(), newState(0, 2), planLayout(10, 10, 100, 100), COL, SZ);
  const alpha = (g) => rec.fillRects.find(r => r.style === g).alpha;
  assert.equal(alpha("G0"), 1);
  assert.equal(alpha("G2"), 1);
  assert.equal(alpha("G1"), 0.6);
});
const BAIT_FLOOR = { artifacts: { floor: [{ x: 4, y: 4, sprite: "box", bait: true }, { x: 6, y: 6, sprite: "box" }] } };
test("drawPlan: the radar ring round the bait, only with a bait in the View", () => {
  const a = fakeCtx(); const arcs = [];
  a.ctx.arc = (x, y, r) => arcs.push({ x, y, r, style: a.ctx.strokeStyle });
  const col = { ...COL, radar: "RADAR", bait: "BAIT" };
  const L = planLayout(10, 10, 100, 100);
  drawPlan(a.ctx, planView({ plugins: BAIT_FLOOR }), newState(), L, col, { ...SZ, baitRadar: 10 });
  const ring = arcs.filter(x => x.style === "RADAR" && x.r === 10 * L.cell);
  assert.equal(ring.length, 1, "one ring: the plain pile has none");
  assert.ok(arcs.every(x => x.r !== 10 * L.cell || x.x === 4.5 * L.cell), "round the bait only");
  assert.deepEqual([ring[0].x, ring[0].y, ring[0].r], [4.5 * L.cell, 4.5 * L.cell, 10 * L.cell]);
  const b = fakeCtx(); const arcsB = [];
  b.ctx.arc = (x, y, r) => arcsB.push(b.ctx.strokeStyle);
  drawPlan(b.ctx, planView({ plugins: { artifacts: { floor: [{ x: 6, y: 6, sprite: "box" }] } } }), newState(), L, col, { ...SZ, baitRadar: 10 });
  assert.equal(arcsB.includes("RADAR"), false, "no bait in the View: no ring");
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
                        routeR: 6, routeFont: 9, routeCover: 40, tower: 85,
                        pathAlpha: 55, pathDash: 30 });
});
test("drawPlan: the picked ghost's fade comes from sz", () => {
  const { ctx, rec } = fakeCtx();
  drawPlan(ctx, planView(), newState(1), planLayout(10, 10, 100, 100), COL, { ...SZ, fadeAlpha: 50 });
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
  drawPlan(ctx, planView({ plugins: ROUTE_VIEW }), newState(2), planLayout(10, 10, 100, 100), COL, SZ);
  const plan = texts.filter(x => x.style === "INK");
  assert.deepEqual(plan.map(x => x.txt), ["1", "2", "3"]);
  assert.ok(plan.every(x => x.font.includes(SZ.routeFont + "px")));
});

// ---- final review minors (M1, M5, M6, M7, M8) ----

/** a fake ctx that records every moveTo / lineTo point and arc radius */
function pathCtx(){
  const { ctx, rec } = fakeCtx();
  rec.pts = []; rec.radii = [];
  ctx.moveTo = (x, y) => rec.pts.push([x, y]);
  ctx.lineTo = (x, y) => { rec.lines++; rec.pts.push([x, y]); };
  ctx.arc = (x, y, r) => rec.radii.push({ r, style: ctx.fillStyle });
  return { ctx, rec };
}
// an owned View with one live hero (seat i) whose mark is why
function oneHero(i, why){
  const plugins = { portals: { transit: why === "transit" ? [i] : [] } };
  const V = planView({ mode: "owned", conquest: { ownerSeat: why === "owner" ? i : 5 }, me: 0, plugins });
  V.heroes = V.heroes.map((h, k) => ({ ...h, alive: k === i }));
  V.ghosts = [];
  return V;
}
test("M8: each why draws its own icon beside the hero (house 5, arrows 6, swords 4 lines)", () => {
  const LINES = { owner: 5, transit: 6, attack: 4 };
  for (const why of Object.keys(LINES)){
    const V = oneHero(1, why);
    assert.equal(heroMark(V, 1).why, why);
    const { ctx, rec } = pathCtx();
    drawPlan(ctx, V, newState(), planLayout(10, 10, 100, 100), COL, SZ);
    assert.equal(rec.lines, LINES[why], why);
  }
  const { ctx, rec } = pathCtx();
  drawPlan(ctx, planView(), newState(), planLayout(10, 10, 100, 100), COL, SZ);
  assert.equal(rec.lines, 0, "none (not an owned maze) draws no icon");
});
test("M5: a hero icon's half size is at most half a cell", () => {
  const V = oneHero(1, "attack"), L = planLayout(10, 10, 40, 40);       // 4 px cells
  const { ctx, rec } = pathCtx();
  drawPlan(ctx, V, newState(), L, COL, { ...SZ, iconSize: 300 });
  const xs = rec.pts.map(p => p[0]), ys = rec.pts.map(p => p[1]);
  assert.ok(Math.max(...xs) - Math.min(...xs) <= L.cell + 1e-9, "icon width <= one cell");
  assert.ok(Math.max(...ys) - Math.min(...ys) <= L.cell + 1e-9, "icon height <= one cell");
});
test("M6: on big cells the route disc covers drawRoute's own ring", () => {
  const L = planLayout(10, 10, 300, 300);                              // 30 px cells
  const { ctx, rec } = pathCtx();
  drawPlan(ctx, planView({ plugins: ROUTE_VIEW }), newState(2), L, COL, SZ);
  // drawRoute's three rings first (in G2 too), then the plan's three discs
  const discs = rec.radii.filter(a => a.style === "G2").map(a => a.r).slice(-3);
  const ring = L.cell * 0.3 + Math.max(1, L.cell / 10) / 2;            // drawRoute's ring, outer edge
  assert.ok(discs.every(r => r >= ring), discs + " >= " + ring);
});
test("M7: the commander (no seat) sees the hero marks from the owner seat", () => {
  const V = planView({ mode: "owned", conquest: { ownerSeat: 0 }, me: -1, plugins: { portals: { transit: [] } } });
  assert.equal(heroMark(V, 0).side, "foreign", "from no seat, the owner's hero is not ours");
  assert.equal(heroMark(V, 0, 0).side, "ours");
  assert.equal(heroMark(V, 1, 0).side, "foreign");
  const { ctx } = fakeCtx();
  const strokes = [];
  ctx.stroke = () => strokes.push(ctx.strokeStyle);
  drawPlan(ctx, V, newState(), planLayout(10, 10, 100, 100), COL, SZ, 0);
  assert.ok(strokes.includes("OURS"));
});
test("review m4: the big dot follows the same seat as the marks (the commander: the owner seat)", () => {
  const V = planView({ mode: "owned", conquest: { ownerSeat: 0 }, me: -1, plugins: { portals: { transit: [] } } });
  const { ctx } = fakeCtx();
  const fills = [];
  ctx.arc = (x, y, r) => { ctx._r = r; };
  ctx.fill = () => fills.push({ style: ctx.fillStyle, r: ctx._r });
  const L = planLayout(10, 10, 100, 100);
  drawPlan(ctx, V, newState(), L, COL, SZ, 0);
  const dot = (h) => fills.find(f => f.style === h).r;
  assert.equal(dot("H0"), L.cell * SZ.meR / 100, "the owner seat's hero is the big one");
  assert.equal(dot("H1"), L.cell * SZ.heroR / 100);
});

// ---- remote command Task 7: the siege towers on the plan ----
test("drawPlan: a tower is filled in its holder's colour, neutral in col.neutral", () => {
  const col = { ghost: () => "g", hero: (i) => "hero" + i, ours: "o", foreign: "f", wall: "w", neutral: "grey" };
  const L = planLayout(10, 10, 100, 100);
  const held = fakeCtx();
  drawPlan(held.ctx, { ...fakeView(), heroes: [], me: 0, siege: { towers: [{ x: 3, y: 4, holder: 1 }] } },
           null, L, col, SZ);
  assert.ok(held.rec.arcFills.includes("hero1"));
  const free = fakeCtx();
  drawPlan(free.ctx, { ...fakeView(), heroes: [], me: 0, siege: { towers: [{ x: 3, y: 4, holder: -1 }] } },
           null, L, col, SZ);
  assert.ok(free.rec.arcFills.includes("grey"));
  const none = fakeCtx();
  drawPlan(none.ctx, { ...fakeView(), heroes: [], me: 0 }, null, L, col, SZ);
  assert.equal(none.rec.arcFills.length, 0);
});

test("the route goes along the maze, dashed and see-through (owner 2026-12-08)", () => {
  const { ctx, rec } = fakeCtx();
  const dashes = [], alphas = [];
  ctx.setLineDash = (d) => dashes.push(d);
  ctx.stroke = () => alphas.push([ctx.strokeStyle, ctx.globalAlpha]);
  const L = planLayout(10, 10, 100, 100);
  drawPlan(ctx, planView({ plugins: ROUTE_VIEW }), newState(2), L, COL, SZ);
  // (1,1) -> (3,1) -> (3,3) -> back: 2 + 2 + 4 cell steps in an open maze
  assert.ok(rec.lines >= 8, "a segment per cell step, not three straight hops: " + rec.lines);
  const dash = L.cell * DEFAULTS.PLAN_PATH_DASH / 100;
  assert.ok(dashes.some(d => d.length === 2 && d[0] === dash), "dashed");
  assert.ok(alphas.some(([st, al]) => st === "G2" && al === DEFAULTS.PLAN_PATH_ALPHA / 100), "see-through");
});

test("two ghosts on one route: each is drawn in its own ghost's colour (owner 2026-12-08)", () => {
  const { ctx } = fakeCtx();
  const styles = [];
  ctx.stroke = () => styles.push(ctx.strokeStyle);
  const R = [[1, 1], [3, 1], [3, 3]];
  const plugins = { "ghost-route": { ghosts: [{ ghost: 1, ci: 1, route: R }, { ghost: 2, ci: 2, route: R }] } };
  drawPlan(ctx, planView({ plugins }), newState(1, 2), planLayout(10, 10, 100, 100), COL, SZ);
  assert.ok(styles.includes("G1") && styles.includes("G2"), "both routes, each in its ghost's colour");
});
