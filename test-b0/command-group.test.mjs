// command-group.test.mjs — the COMMAND panel's logic after the redesign
// (ghost-command Task 5): a group of ghosts, two kinds (PATROL / AMBUSH),
// one tap. No DOM: command-orders.js, command-bait.js, command-queue.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";
import { newState, pressGhost, pressAll, allPicked, pressType, tapCell, pressClear,
         syncFromView } from "../src/adapters/hud-dom/command-orders.js";
import { pickBait, baitBlock } from "../src/adapters/hud-dom/command-bait.js";
import { queueOrders, flushOrders } from "../src/adapters/hud-dom/command-queue.js";

/** a 12x12 View, a wall at (0,0) and (1,0), four ghosts (ghost 3 eaten unless all=true) */
function view({ floor = [], dead = [3] } = {}){
  const maze = new Array(144).fill(0); maze[0] = 1; maze[1] = 1;
  const ghosts = [0, 1, 2, 3].map(i => ({ ci: i, eaten: dead.includes(i) }));
  return { cols: 12, rows: 12, maze, ghosts, plugins: { artifacts: { floor, pack: [] } } };
}
const PACK = [{ type: "bomb", count: 0 }, { type: "jump", count: 2 }, { type: "shield", count: 1 }];
const sel = (S) => [...S.sel].sort();

test("open: every living ghost is picked, PATROL, no bait chosen", () => {
  const S = newState(view());
  assert.deepEqual(sel(S), [0, 1, 2]);
  assert.equal(S.type, "position"); assert.equal(S.baitType, null);   // owner 2026-12-08: POSITION is the default
});
test("a ghost button takes it out; again brings it back; ALL picks every living one", () => {
  const V = view(), S = newState(V);
  assert.deepEqual(pressGhost(S, 1), []);
  assert.deepEqual(sel(S), [0, 2]);
  pressGhost(S, 1); assert.deepEqual(sel(S), [0, 1, 2]);
  pressGhost(S, 0); pressGhost(S, 2);
  assert.deepEqual(pressAll(S, V), []);
  assert.deepEqual(sel(S), [0, 1, 2], "ALL: living only, the eaten ghost 3 stays out");
  assert.deepEqual(pressType(S, "ambush"), []);
  assert.equal(S.type, "ambush");
  pressType(S, "hunt"); assert.equal(S.type, "ambush", "an old kind is not offered");
});
test("ALL toggles: with every living ghost picked it empties the group, then picks all again", () => {
  const V = view(), S = newState(V);
  assert.equal(allPicked(S, V), true, "open: all picked");
  pressAll(S, V);
  assert.deepEqual(sel(S), [], "DESELECT ALL: nobody");
  assert.equal(allPicked(S, V), false);
  pressAll(S, V);
  assert.deepEqual(sel(S), [0, 1, 2]);
  pressGhost(S, 1); assert.equal(allPicked(S, V), false, "one out: the button is ALL again");
  assert.equal(allPicked(newState(view({ dead: [0, 1, 2, 3] })), view({ dead: [0, 1, 2, 3] })), false, "no living ghost: ALL");
});
// owner 2026-12-08: POSITION: one tpl per picked ghost on the tapped point, slot = its place in the group
test("POSITION, 3 picked: one tap gives 3 ghost.position tpl, each its slot", () => {
  const V = view(), S = newState(V);
  const out = tapCell(S, V, [6, 6], PACK);
  assert.equal(out.length, 3);
  out.forEach((i, k) => assert.deepEqual(i, { k: "cmd", c: { k: "tpl", ghost: k, kind: "ghost.position",
    point: [6, 6], range: DEFAULTS.CMD_RANGE_DEF, slot: k } }));
});
// owner 2026-12-08: round patrol: the tpl carries the tapped centre, the area is the world's
test("PATROL, 3 picked: one tap gives 3 tpl, aggressive, centred on the tapped cell", () => {
  const V = view(), S = newState(V); pressType(S, "patrol");
  const out = tapCell(S, V, [6, 6], PACK);
  assert.equal(out.length, 3);
  out.forEach((i, k) => assert.deepEqual(i, { k: "cmd", c: { k: "tpl", ghost: k, kind: "ghost.patrol",
    center: [6, 6], onDetect: "aggressive", range: DEFAULTS.CMD_RANGE_DEF } }));
});
test("a wall tap goes to the nearest open cell (both POSITION and PATROL)", () => {
  const V = view(), S = newState(V);
  assert.deepEqual(tapCell(S, V, [0, 0], PACK)[0].c.point, [0, 1]);   // the open cell (0,1)
  pressType(S, "patrol");
  assert.deepEqual(tapCell(S, V, [0, 0], PACK)[0].c.center, [0, 1]);
});
test("AMBUSH: tplClear for each picked ghost and exactly one bait", () => {
  const V = view(), S = newState(V); pressType(S, "ambush"); pressGhost(S, 2);
  const out = tapCell(S, V, [5, 7], PACK);
  assert.deepEqual(out, [{ k: "cmd", c: { k: "tplClear", ghost: 0 } }, { k: "cmd", c: { k: "tplClear", ghost: 1 } },
                         { k: "bait", type: "jump", x: 5, y: 7 }]);
  assert.equal(S.baitType, "jump", "remembered as the last one");
  assert.equal(out.filter(i => i.k === "bait").length, 1);
});
test("AMBUSH with no item or on a busy cell: [] and baitBlock names why", () => {
  const S = newState(view()); pressType(S, "ambush");
  assert.deepEqual(tapCell(S, view(), [5, 7], []), []);
  assert.equal(baitBlock(S, view(), [5, 7], []), "cmd.bait.none");
  assert.equal(baitBlock(S, view(), [5, 7], null), "cmd.bait.none");
  const busy = view({ floor: [{ x: 5, y: 7, sprite: "x" }] });
  assert.deepEqual(tapCell(S, busy, [5, 7], PACK), []);
  assert.equal(baitBlock(S, busy, [5, 7], PACK), "cmd.bait.busy");
  assert.equal(baitBlock(S, busy, [6, 7], PACK), null);
});
test("an empty group: PATROL sends nothing; a dead ghost in the group gets no order", () => {
  const V = view(), S = newState(V);
  for (const g of [0, 1, 2]) pressGhost(S, g);
  assert.deepEqual(tapCell(S, V, [6, 6], PACK), []);
  pressType(S, "patrol"); assert.deepEqual(tapCell(S, V, [6, 6], PACK), []);
  pressType(S, "ambush");
  assert.deepEqual(tapCell(S, V, [6, 6], PACK), [{ k: "bait", type: "jump", x: 6, y: 6 }], "AMBUSH: the bait still goes");
  pressGhost(S, 3); pressGhost(S, 0);             // eaten ghost 3 joins the group, ghost 0 too
  pressType(S, "patrol");
  assert.deepEqual(tapCell(S, V, [6, 6], PACK).map(i => i.c.ghost), [0], "ghost 3 is eaten: no order; ghost 0 only");
});
test("AMBUSH with no living picked ghost: the bait alone, no tplClear; the bait rules still hold", () => {
  const S = newState(view({ dead: [0, 1, 2, 3] })); pressType(S, "ambush");
  const all = view({ dead: [0, 1, 2, 3] });
  assert.deepEqual(tapCell(S, all, [5, 7], PACK), [{ k: "bait", type: "jump", x: 5, y: 7 }]);
  assert.deepEqual(tapCell(S, all, [5, 7], []), [], "no item: nothing");
  assert.equal(baitBlock(S, all, [5, 7], []), "cmd.bait.none");
  const busy = view({ floor: [{ x: 5, y: 7, sprite: "x" }], dead: [0, 1, 2, 3] });
  assert.deepEqual(tapCell(S, busy, [5, 7], PACK), [], "busy cell: nothing");
  assert.equal(baitBlock(S, busy, [5, 7], PACK), "cmd.bait.busy");
});
test("syncFromView keeps an eaten ghost picked; drops only one gone from the View", () => {
  const S = newState(view({ dead: [] }));
  assert.deepEqual(sel(S), [0, 1, 2, 3]);
  assert.equal(syncFromView(S, view()), false, "ghost 3 is eaten, still picked");
  assert.deepEqual(sel(S), [0, 1, 2, 3]);
  assert.equal(syncFromView(S, { ...view(), ghosts: view().ghosts.slice(0, 3) }), true);
  assert.deepEqual(sel(S), [0, 1, 2]);
});
test("a picked ghost eaten and then revived gets the next order with no extra click", () => {
  const S = newState(view({ dead: [] }));
  assert.deepEqual(tapCell(S, view({ dead: [2] }), [6, 6], PACK).map(i => i.c.ghost), [0, 1, 3]);
  syncFromView(S, view({ dead: [2] }));
  assert.deepEqual(tapCell(S, view({ dead: [] }), [6, 6], PACK).map(i => i.c.ghost), [0, 1, 2, 3]);
});
test("pressClear takes the bait back", () => {
  assert.deepEqual(pressClear(newState(view())), [{ k: "bait", clear: true }]);
});
test("pickBait: the last kind if the pack has it, else the first, else null", () => {
  assert.equal(pickBait(PACK, "shield"), "shield");
  assert.equal(pickBait(PACK, "bomb"), "jump", "the last one is used up: the first with count > 0");
  assert.equal(pickBait(PACK, null), "jump");
  assert.equal(pickBait(PACK, "gone"), "jump");
  assert.equal(pickBait([{ type: "a", count: 0 }], "a"), null);
  assert.equal(pickBait([], null), null);
  assert.equal(pickBait(undefined, "a"), null);
});

// ---- flushOrders: every waiting ghost in one frame ----
const clear = (g) => ({ k: "cmd", c: { k: "tplClear", ghost: g } });
test("flushOrders: 4 waiting ghosts all go out in one frame", () => {
  const pending = new Map(), sent = [];
  for (const g of [0, 1, 2, 3]) queueOrders(pending, [clear(g)]);
  assert.equal(flushOrders(pending, (i) => { sent.push(i.c.ghost); }), 4);
  assert.deepEqual(sent, [0, 1, 2, 3]);
  assert.equal(pending.size, 0);
  assert.equal(flushOrders(pending, () => true), 0);
});
test("flushOrders: stops at the first refusal, keeps it and the rest; refused goes behind", () => {
  const pending = new Map(), sent = [];
  for (const g of [0, 1, 2, 3]) queueOrders(pending, [clear(g)]);
  const send = (i) => { sent.push(i.c.ghost); return i.c.ghost !== 1 && 5; };
  assert.equal(flushOrders(pending, send), 1);
  assert.deepEqual(sent, [0, 1], "stopped at ghost 1");
  assert.deepEqual([...pending.keys()], [2, 3, 1], "the untried wait, the refused is last");
  sent.length = 0;
  assert.equal(flushOrders(pending, (i) => { sent.push(i.c.ghost); return i.c.ghost !== 1 && 5; }), 2);
  assert.deepEqual(sent, [2, 3, 1], "the others are not starved by it");
});
test("a refused tpl keeps its ghost's later commands behind it; bait waits under its kind", () => {
  const pending = new Map(), calls = [];
  queueOrders(pending, [clear(0), { k: "bait", type: "jump", x: 1, y: 2 }, clear(1)]);
  queueOrders(pending, [{ k: "bait", clear: true }]);       // the latest bait intent replaces the first
  let refuse = true;
  const send = (i) => { calls.push(i.k === "bait" ? "bait" : i.c.ghost); return refuse ? false : 3; };
  assert.equal(flushOrders(pending, send), 0);
  assert.deepEqual(calls, [0]);
  refuse = false; calls.length = 0;
  assert.equal(flushOrders(pending, send), 3);
  assert.deepEqual(calls, [1, "bait", 0]);
  assert.equal(pending.size, 0);
});
