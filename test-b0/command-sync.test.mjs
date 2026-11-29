// command-sync.test.mjs — the COMMAND panel re-reads the picked ghost's
// order from the View (final review M2: syncFromView, settleTick) and
// knows when an order is complete (M3: orderReady, the modifiers dimmed
// before). No DOM: command-orders.js only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";
import { newState, pressGhost, pressType, pressMod, tapCell, orderReady, settleTick, rewindSettle,
         syncFromView } from "../src/adapters/hud-dom/command-orders.js";

/** a 10x10 View at tick, a wall at (0,0), the plugins' entries */
function view(tick, plugins = {}){
  const maze = new Array(100).fill(0); maze[0] = 1;
  return { cols: 10, rows: 10, maze, ghosts: [], plugins, tick };
}
const route = (g, r) => ({ "ghost-route": { ghosts: [{ ghost: g, ci: g, route: r }] } });
const guard = (g, region) => ({ "ghost-patrol": { ghosts: [{ ghost: g, ci: g, region }] } });

test("M3 orderReady: only a complete order", () => {
  const S = newState();
  assert.equal(orderReady(S), false, "no ghost");
  pressGhost(S, view(0), 0, {});
  pressType(S, "patrol", {});
  assert.equal(orderReady(S), false, "PATROL with no point");
  tapCell(S, view(0), [2, 2], {});
  assert.equal(orderReady(S), false, "PATROL with one point");
  tapCell(S, view(0), [4, 2], {});
  assert.equal(orderReady(S), true, "PATROL with two points");
  pressType(S, "hunt", {});
  assert.equal(orderReady(S), true, "HUNT needs no point");
});

test("M2 settleTick: the stamped tick, else the View's, plus the wait", () => {
  assert.equal(settleTick(50, 10), 50 + DEFAULTS.PANEL_SYNC);
  assert.equal(settleTick(true, 10), 10 + DEFAULTS.PANEL_SYNC);
  assert.equal(settleTick(undefined, 10), 10 + DEFAULTS.PANEL_SYNC);
});

test("M2 a refused route: after the settle tick the panel shows the game's order", () => {
  const S = newState(), memo = {};
  pressGhost(S, view(0, guard(1, [1, 1, 4, 4])), 1, memo);
  pressType(S, "patrol", memo);
  tapCell(S, view(0), [2, 2], memo); tapCell(S, view(0), [4, 2], memo);    // sent, then refused by the game
  const at = settleTick(5, 0);
  const V = (t) => view(t, guard(1, [1, 1, 4, 4]));
  assert.equal(syncFromView(S, V(at - 1), false, at), false, "not before the settle tick");
  assert.equal(S.type, "patrol");
  assert.equal(syncFromView(S, V(at), true, at), false, "not while the ghost still waits");
  assert.equal(syncFromView(S, V(at), false, at), true);
  assert.equal(S.type, "guard");
  assert.deepEqual(S.region, [1, 1, 4, 4]);
  assert.deepEqual(S.route, []);
});

test("M2 an order changed elsewhere shows; a ghost with no order loses its type", () => {
  const S = newState();
  pressGhost(S, view(0), 2, {});
  assert.equal(syncFromView(S, view(9, route(2, [[1, 1], [3, 1]])), false, undefined), true);
  assert.equal(S.type, "patrol");
  assert.deepEqual(S.route, [[1, 1], [3, 1]]);
  syncFromView(S, view(10), false, undefined);                              // cleared elsewhere
  assert.equal(S.type, null);
  assert.deepEqual(S.route, []);
});

test("M2 halfway through an order nothing is overwritten; a lit HUNT stays", () => {
  const S = newState(), memo = {}, V = view(99, guard(0, [1, 1, 4, 4]));
  pressGhost(S, V, 0, memo);
  pressType(S, "patrol", memo); tapCell(S, V, [2, 2], memo);               // one point: not complete
  assert.equal(syncFromView(S, V, false, undefined), false);
  assert.deepEqual(S.route, [[2, 2]]);
  const T = newState();
  pressGhost(T, view(0), 1, {});
  pressMod(T, "stealth", {});                                               // a mod before any type
  assert.equal(syncFromView(T, view(99), false, undefined), false);
  assert.equal(T.mod, "stealth");
  const H = newState();
  pressGhost(H, view(0), 3, {}); pressType(H, "hunt", {});
  const mods = { "ghost-mods": { ghosts: [{ ghost: 3, mod: "rush" }] } };
  assert.equal(syncFromView(H, view(99, mods), false, undefined), true);
  assert.equal(H.type, "hunt", "HUNT has no View entry: kept");
  assert.equal(H.mod, "rush", "the modifier from the View");
});

test("review m3 rewindSettle: a View tick that goes back drops the settle ticks", () => {
  const settle = new Map([[1, 500]]);
  let last = rewindSettle(settle, null, 100);
  assert.equal(last, 100); assert.equal(settle.size, 1, "first tick: kept");
  last = rewindSettle(settle, last, 120);
  assert.equal(settle.size, 1, "forward: kept");
  last = rewindSettle(settle, last, 120);
  assert.equal(settle.size, 1, "same tick: kept");
  last = rewindSettle(settle, last, 40);
  assert.equal(last, 40); assert.equal(settle.size, 0, "back: dropped");
  assert.equal(rewindSettle(settle, 40, undefined), 40, "no tick: the last one stays");
});
