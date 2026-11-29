// command-panel.test.mjs — the COMMAND (ghost control) panel redesign
// (spec docs/superpowers/specs/2026-11-29-command-panel-design.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";

test("config: panel range default and guard half", () => {
  assert.equal(DEFAULTS.CMD_RANGE_DEF, 3);
  assert.equal(DEFAULTS.GUARD_HALF, 3);
  assert.ok(DEFAULTS.CMD_RANGE_DEF >= DEFAULTS.CMD_RANGE_MIN && DEFAULTS.CMD_RANGE_DEF <= DEFAULTS.CMD_RANGE_MAX);
});

// ---- Task 2: what each press does (DOM-free) ----
import { newState, orderInView, pressGhost, pressType, pressDetect, pressMod, tapCell,
         pressClear, clampRange } from "../src/adapters/hud-dom/command-orders.js";

/** a small fake View: 10x10, a wall at (0,0), the plugins' entries */
function fakeView(plugins = {}){
  const maze = new Array(100).fill(0); maze[0] = 1;
  return { cols: 10, rows: 10, maze, ghosts: [], plugins };
}
const V = fakeView();
const cmds = (out) => out.map(i => { assert.equal(i.k, "cmd"); return i.c; });

test("newState: nothing picked, passive, no mod, empty points, default range", () => {
  const S = newState();
  assert.equal(S.ghost, -1); assert.equal(S.type, null);
  assert.equal(S.onDetect, "passive"); assert.equal(S.mod, "none");
  assert.equal(S.region, null); assert.deepEqual(S.route, []); assert.equal(S.home, null);
  assert.equal(S.range, DEFAULTS.CMD_RANGE_DEF);
});
test("range is clamped to CMD_RANGE_MIN..CMD_RANGE_MAX", () => {
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_MAX + 50), DEFAULTS.CMD_RANGE_MAX);
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_MIN - 50), DEFAULTS.CMD_RANGE_MIN);
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_DEF), DEFAULTS.CMD_RANGE_DEF);
});
test("no ghost picked: every press sends nothing", () => {
  const S = newState();
  assert.deepEqual(pressType(S, "hunt", {}), []);
  assert.deepEqual(tapCell(S, V, [5, 5]), []);
  assert.deepEqual(pressMod(S, "rush"), []);
  assert.deepEqual(pressDetect(S, "aggressive"), []);
  assert.deepEqual(pressClear(S), []);
});
test("hunt sends at once", () => {
  const S = newState(); pressGhost(S, V, 2, {});
  assert.deepEqual(pressType(S, "hunt", {}), [{ k: "cmd", c: { k: "tpl", ghost: 2, kind: "ghost.hunt" } }]);
});
test("other types send nothing on press and empty the points", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "patrol", {});
  tapCell(S, V, [2, 2]);
  for (const ty of ["guard", "patrol", "ambush"]) {
    assert.deepEqual(pressType(S, ty, {}), []);
    assert.equal(S.type, ty);
    assert.deepEqual(S.route, []); assert.equal(S.region, null); assert.equal(S.home, null);
  }
});
test("patrol: 1 point sends nothing, 2 points send the route, the 7th is ignored", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "patrol", {});
  assert.deepEqual(tapCell(S, V, [2, 2]), []);
  const out = tapCell(S, V, [4, 2]);
  assert.deepEqual(out[0].c, { k: "tpl", ghost: 1, kind: "ghost.route", route: [[2, 2], [4, 2]], onDetect: "passive", range: 3 });
  const third = cmds(tapCell(S, V, [6, 2]));
  assert.deepEqual(third[0].route, [[2, 2], [4, 2], [6, 2]]);
  for (let x = 5; x < 10; x++) tapCell(S, V, [x, 5]);
  assert.equal(S.route.length, DEFAULTS.ROUTE_MAX);
});
test("ambush: a tap sets the home, another tap moves it", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "ambush", {});
  assert.deepEqual(cmds(tapCell(S, V, [3, 4])), [{ k: "tpl", ghost: 1, kind: "ghost.ambush", home: [3, 4] }]);
  assert.deepEqual(cmds(tapCell(S, V, [6, 7]))[0].home, [6, 7]);
});
test("guard: a tap is a square of ±GUARD_HALF, clamped", () => {
  const S = newState(); pressGhost(S, V, 0, {}); pressType(S, "guard", {});
  assert.deepEqual(tapCell(S, V, [1, 8])[0].c.region, [0, 5, 4, 9]);
  assert.deepEqual(tapCell(S, V, [5, 5])[0].c.region, [2, 2, 8, 8]);
});
test("a type with no tap rule (hunt) ignores taps", () => {
  const S = newState(); pressGhost(S, V, 2, {}); pressType(S, "hunt", {});
  assert.deepEqual(tapCell(S, V, [5, 5]), []);
});
test("a wall tap adds nothing", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "patrol", {});
  assert.deepEqual(tapCell(S, V, [0, 0]), []);
  assert.deepEqual(S.route, []);
});
test("aggressive re-sends the order; on hunt it sends nothing", () => {
  const S = newState(); pressGhost(S, V, 0, {}); pressType(S, "guard", {});
  assert.deepEqual(pressDetect(S, "aggressive"), []);           // no area yet
  tapCell(S, V, [5, 5]);
  const c = cmds(pressDetect(S, "aggressive"));
  assert.equal(c.length, 1);
  assert.equal(c[0].kind, "ghost.patrol"); assert.equal(c[0].onDetect, "aggressive");
  assert.equal(cmds(pressDetect(S, "passive"))[0].onDetect, "passive");
  pressType(S, "hunt", {});
  assert.deepEqual(pressDetect(S, "aggressive"), []);
  pressType(S, "ambush", {}); tapCell(S, V, [3, 3]);
  assert.deepEqual(pressDetect(S, "passive"), []);
});
test("rush toggles: second press sends the tpl alone (mod dropped)", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "patrol", {});
  assert.deepEqual(pressMod(S, "rush"), []);                    // order not complete
  assert.equal(S.mod, "rush");
  pressMod(S, "rush"); assert.equal(S.mod, "none");
  tapCell(S, V, [2, 2]); tapCell(S, V, [4, 2]);
  const on = cmds(pressMod(S, "rush"));
  assert.equal(on.length, 2);
  assert.equal(on[0].kind, "ghost.route");
  assert.deepEqual(on[1], { k: "mod", ghost: 1, mod: "rush" });
  const off = cmds(pressMod(S, "rush"));
  assert.equal(off.length, 1); assert.equal(off[0].kind, "ghost.route");
  assert.equal(S.mod, "none");
  const st = cmds(pressMod(S, "stealth"));
  assert.deepEqual(st[1], { k: "mod", ghost: 1, mod: "stealth" });
});
test("orderInView reads the plugins' entries; null type without one", () => {
  const view = fakeView({
    "ghost-patrol": { ghosts: [{ ghost: 0, ci: 0, region: [1, 1, 4, 4] }] },
    "ghost-route": { ghosts: [{ ghost: 3, ci: 3, route: [[1, 1], [3, 3]] }] },
    "ghost-ambush": { ghosts: [{ ghost: 4, ci: 4, home: [5, 6] }] },
    "ghost-mods": { ghosts: [{ ghost: 3, ci: 3, mod: "stealth" }] },
  });
  assert.deepEqual(orderInView(view, 0), { type: "guard", region: [1, 1, 4, 4], route: [], home: null, mod: "none" });
  assert.deepEqual(orderInView(view, 3), { type: "patrol", region: null, route: [[1, 1], [3, 3]], home: null, mod: "stealth" });
  assert.deepEqual(orderInView(view, 4), { type: "ambush", region: null, route: [], home: [5, 6], mod: "none" });
  assert.equal(orderInView(view, 7).type, null);
});
test("picking ghost B loads B's route from the View, not A's points", () => {
  const view = fakeView({ "ghost-route": { ghosts: [{ ghost: 3, ci: 3, route: [[1, 1], [3, 3]] }] } });
  const S = newState();
  assert.deepEqual(pressGhost(S, view, 0, {}), []);
  pressType(S, "patrol", {}); tapCell(S, view, [5, 5]);
  pressGhost(S, view, 3, {});
  assert.equal(S.ghost, 3); assert.equal(S.type, "patrol");
  assert.deepEqual(S.route, [[1, 1], [3, 3]]);
  pressGhost(S, view, 0, {});
  assert.equal(S.type, null); assert.deepEqual(S.route, []);
});
test("hunt is remembered for a ghost with no View entry", () => {
  const memo = {}; const S = newState(); pressGhost(S, V, 2, memo); pressType(S, "hunt", memo);
  pressGhost(S, V, 0, memo); assert.equal(S.type, null);
  pressGhost(S, V, 2, memo); assert.equal(S.type, "hunt");
});
test("memo records the type a completed tap sends, not a bare press", () => {
  const memo = {}; const S = newState(); pressGhost(S, V, 1, memo);
  pressType(S, "ambush", memo);
  assert.equal(memo[1], undefined);
  tapCell(S, V, [3, 3], memo);
  assert.deepEqual(memo[1], { type: "ambush", onDetect: "passive" });
});
test("clear sends tplClear and empties the points", () => {
  const memo = {}; const S = newState(); pressGhost(S, V, 1, memo); pressType(S, "patrol", memo);
  tapCell(S, V, [2, 2], memo); tapCell(S, V, [4, 2], memo);
  assert.deepEqual(pressClear(S, memo), [{ k: "cmd", c: { k: "tplClear", ghost: 1 } }]);
  assert.deepEqual(S.route, []); assert.equal(S.region, null); assert.equal(S.home, null);
  assert.equal(memo[1], undefined);
});
test("onDetect is per ghost: picking A again restores A's aggressive", () => {
  const memo = {}; const S = newState();
  pressGhost(S, V, 0, memo); pressType(S, "guard", memo);
  pressDetect(S, "aggressive", memo); tapCell(S, V, [5, 5], memo);
  pressGhost(S, V, 1, memo);
  assert.equal(S.onDetect, "passive");
  pressType(S, "guard", memo); pressDetect(S, "passive", memo); tapCell(S, V, [4, 4], memo);
  pressGhost(S, V, 0, memo);
  assert.equal(S.onDetect, "aggressive");
  assert.equal(cmds(tapCell(S, V, [6, 6], memo))[0].onDetect, "aggressive");
});

// ---- Task 2b: who came in by transit, in the View ----
import { buildView } from "../src/core/view.js";
const Weave = (await import("./fixtures/core.mjs")).onMap("weave-50x70-portals");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const WEAVE_E = { x: 49, y: 35 };                // weave's E portal (world.json)

// owned weave, as transit.test.mjs: the owner (0) in, everyone else out
function ownedWeave(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  w.heroes[0].alive = true; w.heroes[0].moving = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
function comeIn(w, seat, how){
  w.applySys(seat, { k: "in" });
  assert.equal(w.applyCmd(seat, { k: "portalIn", ...WEAVE_E, how }), true, how);
}

test("view.plugins.portals lists the transit seats only", () => {
  const w = ownedWeave();
  comeIn(w, 1, "transit");
  comeIn(w, 2, "attack");
  assert.deepEqual(buildView(w, 0).plugins.portals, { transit: [1] });
});
test("view.plugins.portals is absent with nobody in transit", () => {
  const w = ownedWeave();
  comeIn(w, 2, "attack");
  assert.equal(buildView(w, 0).plugins.portals, undefined);
});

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
