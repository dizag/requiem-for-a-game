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

// ---- final review I1: the waiting orders (command-queue.js) ----
import { queueOrders, flushOrders } from "../src/adapters/hud-dom/command-queue.js";

/** a send like the client's stamp: at most cap accepted per tick (a tick
 *  number back), false after that; next() moves to the next tick */
function capSend(cap){
  const sent = [];
  let tick = 1, used = 0;
  const send = (i) => { if (used >= cap) return false; used++; sent.push(i.c); return tick; };
  return { send, sent, next(){ tick++; used = 0; } };
}

test("a burst of 7 taps plus CLEAR, 4 per tick: the last state goes out, nothing waits", () => {
  const S = newState(), memo = {}, pending = new Map(), net = capSend(4);
  pressGhost(S, V, 1, memo); pressType(S, "patrol", memo); pressMod(S, "stealth", memo);
  // every tap between two frames, and the tick moves only every 3 frames
  let frame = 0;
  const step = () => { flushOrders(pending, net.send); if (++frame % 3 === 0) net.next(); };
  for (let k = 0; k < 7; k++){ queueOrders(pending, tapCell(S, V, [1 + k, 3], memo)); step(); }
  const route = S.route.map(p => p.slice());
  assert.equal(route.length, 6);
  for (let k = 0; k < 10; k++) step();
  assert.equal(pending.size, 0);
  const last2 = net.sent.slice(-2);
  assert.deepEqual(last2[0].route, route, "the last tpl carries the panel's route");
  assert.deepEqual(last2[1], { k: "mod", ghost: 1, mod: "stealth" }, "its mod after it");
  queueOrders(pending, pressClear(S, memo));
  for (let k = 0; k < 5; k++) step();
  assert.equal(pending.size, 0);
  assert.deepEqual(net.sent.at(-1), { k: "tplClear", ghost: 1 }, "CLEAR is the last sent");
});
test("all taps in one frame: only the latest order goes, tpl before mod", () => {
  const S = newState(), memo = {}, pending = new Map(), net = capSend(4);
  pressGhost(S, V, 2, memo); pressType(S, "patrol", memo); pressMod(S, "rush", memo);
  for (let k = 0; k < 7; k++) queueOrders(pending, tapCell(S, V, [1 + k, 4], memo));
  queueOrders(pending, pressClear(S, memo));
  assert.equal(flushOrders(pending, net.send), 1);
  assert.deepEqual(net.sent, [{ k: "tplClear", ghost: 2 }]);
  assert.equal(pending.size, 0);
});
test("a refused send is kept and retried on the next frame", () => {
  const S = newState(), memo = {}, pending = new Map();
  pressGhost(S, V, 0, memo); pressType(S, "hunt", memo); pressMod(S, "rush", memo);
  queueOrders(pending, pressMod(S, "stealth", memo));          // tpl + mod stealth
  const calls = [];
  let refuse = true;
  const send = (i) => { calls.push(i.c.k); return refuse ? false : 7; };
  assert.equal(flushOrders(pending, send), 0);
  assert.deepEqual(calls, ["tpl"], "the mod waits behind its refused tpl");
  assert.equal(pending.get(0).length, 2);
  refuse = false;
  assert.equal(flushOrders(pending, send), 2);
  assert.deepEqual(calls, ["tpl", "tpl", "mod"]);
  assert.equal(pending.size, 0);
});
test("undefined (a path with no answer) counts as accepted; one ghost per frame", () => {
  const pending = new Map(), sent = [];
  queueOrders(pending, [{ k: "cmd", c: { k: "tplClear", ghost: 0 } }]);
  queueOrders(pending, [{ k: "cmd", c: { k: "tplClear", ghost: 1 } }]);
  const send = (i) => { sent.push(i.c.ghost); };
  assert.equal(flushOrders(pending, send), 1);
  assert.deepEqual(sent, [0]);
  assert.equal(flushOrders(pending, send), 1);
  assert.deepEqual(sent, [0, 1]);
  assert.equal(pending.size, 0);
  assert.equal(flushOrders(pending, send), 0);
});
test("a ghost refused every frame does not starve the others (it goes to the back)", () => {
  const pending = new Map(), sent = [];
  queueOrders(pending, [{ k: "cmd", c: { k: "tplClear", ghost: 0 } }]);
  queueOrders(pending, [{ k: "cmd", c: { k: "tplClear", ghost: 1 } }]);
  queueOrders(pending, [{ k: "cmd", c: { k: "tplClear", ghost: 2 } }]);
  const send = (i) => { sent.push(i.c.ghost); return i.c.ghost !== 0 && 5; };   // ghost 0 always refused
  for (let k = 0; k < 3; k++) flushOrders(pending, send);
  assert.deepEqual(sent, [0, 1, 2], "each ghost gets its turn");
  assert.deepEqual([...pending.keys()], [0], "only the refused one still waits");
});

// ---- remote-command Task 5: the panel's anyMine / onWant / reset ----
import { createCommandPanel } from "../src/adapters/hud-dom/command-panel.js";

// a DOM just big enough for createCommandPanel: the COMMAND button, the
// panel with one ghost button, the plan canvas (no layout: 0 px wide)
function fakeEl(extra = {}){
  const on = {};
  return {
    dataset: {}, style: {}, hidden: false, className: "", textContent: "",
    classList: { toggle(){} },
    addEventListener(t, f){ (on[t] ||= []).push(f); }, removeEventListener(){},
    fire(t, e = {}){ for (const f of on[t] || []) f(e); },
    querySelectorAll: () => [], querySelector: () => null, remove(){},
    ...extra,
  };
}
function fakePanelDom(){
  const dot = fakeEl(), gn = fakeEl();
  const ghost = fakeEl({ querySelector: (s) => (s === ".cmdp-dot" ? dot : gn) });
  ghost.dataset.ghost = "0";
  ghost.closest = () => ghost;
  const plan = fakeEl({ getContext: () => ({}), parentNode: fakeEl({ clientWidth: 0, clientHeight: 0 }) });
  const QA = { "button": [ghost], "button[data-ghost]": [ghost] };
  const panel = fakeEl({ querySelectorAll: (s) => QA[s] || [], querySelector: () => plan, contains: () => true });
  const btn = fakeEl();
  btn.dataset.t = "cmd.button";
  const TPL = { cmdBtnTpl: btn, cmdPanelTpl: panel };
  const doc = { getElementById: (id) => ({ content: { firstElementChild: { cloneNode: () => TPL[id] } } }),
                defaultView: { devicePixelRatio: 1, getComputedStyle: () => ({ color: "" }) } };
  const root = { ownerDocument: doc, append(){} };
  return { root, btn, panel, ghost };
}
const COL = { ghost: () => "#fff", hero: () => "#fff", ours: "#0f0", foreign: "#f00", wall: "#00f", ink: "#000" };
const ownedView = () => ({ mode: "owned", me: 0, conquest: { ownerSeat: 0 }, ghosts: [{ ci: 0 }], plugins: {}, tick: 1 });
const foreignView = () => ({ mode: "conquest", state: "play", me: 1, conquest: { ownerSeat: 0, conquered: false },
                             ghosts: [{ ci: 0 }], plugins: {}, tick: 1 });
const CMD = { cmd: true };

test("anyMine: the button shows on a view not mine; its click asks onWant", () => {
  const d = fakePanelDom();
  let wants = 0;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, anyMine: () => true, onWant: () => { wants++; } });
  p.update(foreignView(), CMD);
  assert.equal(d.btn.hidden, false);
  d.btn.fire("click");
  assert.equal(wants, 1);
  assert.equal(p.isOpen(), false);
});
test("no maze of mine: the button stays hidden on a foreign view", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, anyMine: () => false });
  p.update(foreignView(), CMD);
  assert.equal(d.btn.hidden, true);
});
test("reset() closes the panel and forgets the picked ghost", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  p.update(ownedView(), CMD);
  d.btn.fire("click");
  assert.equal(p.isOpen(), true);
  d.panel.fire("click", { target: d.ghost });
  assert.equal(d.panel.dataset.ghost, "0");
  p.reset();
  assert.equal(p.isOpen(), false);
  assert.equal(d.panel.hidden, true);
  p.update(ownedView(), CMD);
  d.btn.fire("click");
  assert.equal(p.isOpen(), true);
  assert.equal(d.panel.dataset.ghost, "", "the ghost picked before reset is gone");
});
test("openWhenOwned(): opens on the first owned frame, not before", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  p.reset(); p.openWhenOwned();
  assert.equal(p.isOpen(), false);
  p.update(foreignView(), CMD);
  assert.equal(p.isOpen(), false);
  p.update(ownedView(), CMD);
  assert.equal(p.isOpen(), true);
});
test("closing the panel by its button says onClose", () => {
  const d = fakePanelDom();
  let closed = 0;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, onClose: () => { closed++; } });
  p.update(ownedView(), CMD);
  d.btn.fire("click");
  d.btn.fire("click");
  assert.equal(p.isOpen(), false);
  assert.equal(closed, 1);
});
