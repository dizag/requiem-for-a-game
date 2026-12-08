// owner-bait.test.mjs — ghost-command Task 4: OwnerBait, the relay takes the
// owner's item from where the backpack lives and stamps it on the maze floor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { OwnerBait } = require("../server/world/owner-bait.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { RelayEvents } = require("../server/events.cjs");

const SQ = { code: "M1", x: 4, y: 5, gen: 1 };
const MAZE = { code: "R-maze", sq: { x: 4, y: 5, gen: 1 }, players: [], plugins: ["mission", "artifacts"], map: "m" };
const SEAT_ROOM = { code: "R-seat", sq: { x: 9, y: 9, gen: 1 }, players: [{ cid: "x" }, { cid: "own" }], plugins: ["mission", "artifacts"], map: "m" };

function build({ packFull = false, noPack = false, seat = null, asleep = false, kit = { type: "bombs", left: null, hp: null }, owner = "own" } = {}) {
  const events = new RelayEvents(), sent = [], stamps = [], kitLog = [];
  const rooms = new Map([["a", MAZE], ["b", SEAT_ROOM]]);
  const s = {
    tickOf: (r) => (r === MAZE && asleep ? null : 7),
    stamp: (r, by, c) => { stamps.push([r.code, by, c]); return r === MAZE && asleep ? null : 7; },
  };
  const kits = {
    seatOf: () => seat,
    kitOf: () => ({ pack: packFull ? [{ type: "bombs", count: 10 }] : kit ? [{ type: kit.type, count: 1 }] : [], hp: 3, rescue: 0 }),
    takeOne: (pid, type) => { kitLog.push(["takeOne", pid, type]); return kit && kit.type === type ? { ...kit } : null; },
    add: (pid, g) => { kitLog.push(["add", pid, g]); },
    giveAt: (r, st, g) => { kitLog.push(["giveAt", r.code, st, g]); return 3; },
  };
  const grid = { byCode: (c) => (c === "M1" ? { ...SQ } : null), at: (x, y) => (x === 4 && y === 5 ? { ...SQ } : null) };
  const records = { recAt: (sq) => (sq && sq.x === 4 ? { cid: owner } : null) };
  const ob = new OwnerBait({ records, homes: { grid }, kits, stamps: s, registry: rooms, events,
                             roomMaps: { rulesMapOf: () => ({ layout: "; c\n" + "########\n".repeat(8) }) },
                             send: (ws, m) => sent.push(m) });
  return { ob, events, sent, stamps, kitLog, rooms, ws: { cid: "own" } };
}
const ask = { t: "bait", code: "M1", type: "bombs", x: 2, y: 3 };

test("a non-owner is refused and nothing is stamped", () => {
  const { ob, sent, stamps, kitLog } = build();
  ob.onBait({ cid: "other" }, ask);
  assert.deepEqual(sent, [{ t: "bait", code: "M1", refused: "refused.baitOwner" }]);
  assert.equal(stamps.length + kitLog.length, 0);
});

test("a sleeping maze is refused and nothing is taken", () => {
  const { ob, ws, sent, stamps, kitLog } = build({ asleep: true });
  ob.onBait(ws, ask);
  assert.equal(sent[0].refused, "refused.baitAsleep");
  assert.equal(stamps.length + kitLog.length, 0);
});

test("an owner who sits nowhere: takeOne, then baitSet into the maze with left/hp", () => {
  const { ob, ws, sent, stamps, kitLog } = build({ kit: { type: "shield", left: null, hp: 4 } });
  ob.onBait(ws, { ...ask, type: "shield" });
  assert.deepEqual(kitLog, [["takeOne", "own", "shield"]]);
  assert.deepEqual(stamps, [["R-maze", null, { k: "baitSet", type: "shield", count: 1, left: null, hp: 4, x: 2, y: 3 }]]);
  assert.deepEqual(sent, [{ t: "bait", code: "M1", ok: true }]);
});

test("no item: refused.baitNoItem, nothing stamped", () => {
  const { ob, ws, sent, stamps } = build({ kit: null });
  ob.onBait(ws, ask);
  assert.equal(sent[0].refused, "refused.baitNoItem");
  assert.equal(stamps.length, 0);
});

test("an owner seated in a room: packTake there, baitSet only after baitTook", () => {
  const { ob, ws, events, stamps, kitLog, sent } = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  ob.onBait(ws, ask);
  assert.deepEqual(stamps, [["R-seat", 1, { k: "packTake", seat: 1, type: "bombs" }]]);
  assert.deepEqual(kitLog, []);
  assert.deepEqual(sent, [{ t: "bait", code: "M1", ok: true }]);
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: { k: "baitTook", seat: 0, type: "bombs", left: null, hp: null } });
  assert.equal(stamps.length, 1, "another seat: nothing");
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: { k: "baitTook", seat: 1, type: "bombs", left: 5, hp: null } });
  assert.deepEqual(stamps[1], ["R-maze", null, { k: "baitSet", type: "bombs", count: 1, left: 5, hp: null, x: 2, y: 3 }]);
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: { k: "baitTook", seat: 1, type: "bombs", left: 5, hp: null } });
  assert.equal(stamps.length, 2, "no pending request: nothing");
});

test("the owner seated in the maze itself: packTake and baitSet both go to that room", () => {
  const seat = { r: MAZE, seat: 0 };
  const { ob, ws, events, stamps } = build({ seat });
  MAZE.players = [{ cid: "own" }];
  ob.onBait(ws, ask);
  events.emit("report", { r: MAZE, tick: 7, e: { k: "baitTook", seat: 0, type: "bombs", left: null, hp: null } });
  assert.deepEqual(stamps.map((s) => [s[0], s[2].k]), [["R-maze", "packTake"], ["R-maze", "baitSet"]]);
  MAZE.players = [];
});

test("two asks in a row: two baitTook give two baitSet in the same order", () => {
  const { ob, ws, events, stamps } = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  ob.onBait(ws, ask);
  ob.onBait(ws, { ...ask, x: 6, y: 7 });
  const took = { k: "baitTook", seat: 1, type: "bombs", left: null, hp: null };
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: took });
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: took });
  const sets = stamps.filter((s) => s[2].k === "baitSet").map((s) => [s[2].x, s[2].y]);
  assert.deepEqual(sets, [[2, 3], [6, 7]]);
});

test("a baitSet that does not land gives the piece back (add, then giveAt if seated)", () => {
  const { ob, ws, events, kitLog } = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  ob.onBait(ws, ask);
  const orig = ob.stamps.stamp;
  ob.stamps.stamp = (r, by, c) => (c.k === "baitSet" ? null : orig(r, by, c));
  events.emit("report", { r: SEAT_ROOM, tick: 7, e: { k: "baitTook", seat: 1, type: "bombs", left: 2, hp: null } });
  assert.deepEqual(kitLog, [["add", "own", { type: "bombs", count: 1 }],
                            ["giveAt", "R-seat", 1, { type: "bombs", count: 1 }]]);
});

test("baitBack goes to whoever owns the square now: add, then giveAt if seated", () => {
  const b = build({ seat: { r: SEAT_ROOM, seat: 1 }, owner: "new" });
  b.events.emit("report", { r: MAZE, tick: 4, e: { k: "baitBack", type: "dash", count: 1, left: 3, hp: null } });
  assert.deepEqual(b.kitLog, [["add", "new", { type: "dash", count: 1 }],
                              ["giveAt", "R-seat", 1, { type: "dash", count: 1 }]]);
  const n = build();
  n.events.emit("report", { r: MAZE, tick: 4, e: { k: "baitBack", type: "dash", count: 1, left: 3, hp: null } });
  assert.deepEqual(n.kitLog, [["add", "own", { type: "dash", count: 1 }]], "not seated: only the kit");
});

test("clear:true from the owner stamps baitClear", () => {
  const { ob, ws, sent, stamps } = build();
  ob.onBait(ws, { t: "bait", code: "M1", clear: true });
  assert.deepEqual(stamps, [["R-maze", null, { k: "baitClear" }]]);
  assert.deepEqual(sent, [{ t: "bait", code: "M1", ok: true }]);
});

test("no message or log line carries a cid", () => {
  const { ob, ws, sent, stamps } = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  ob.onBait(ws, ask);
  ob.onBait({ cid: "zzz" }, ask);
  assert.ok(!JSON.stringify([sent, stamps]).includes("own"));
  assert.ok(!JSON.stringify(sent).includes("zzz"));
});

test("KitBook.takeOne takes one piece, the last one keeps left/hp, a missing one is null", () => {
  const store = { commit: async () => {} };
  const kb = new KitBook({ store, events: new RelayEvents(), stamps: {}, registry: new Map(), queries: {} });
  kb.save("p", { pack: [{ type: "shield", count: 2, left: null, hp: 1 }, { type: "dash", count: 1, left: 9, hp: null }], hp: 3, rescue: 0 });
  const full = kb.takeOne("p", "shield");
  assert.ok(full && full.type === "shield" && full.hp > 1, "not the last: a fresh piece");
  assert.deepEqual(kb.takeOne("p", "dash"), { type: "dash", left: 9, hp: null });
  assert.equal(kb.takeOne("p", "dash"), null);
  assert.equal(kb.kitOf("p").pack.length, 1);
  assert.equal(kb.takeOne("nobody", "dash"), null);
});

test("refused before taking: no artifacts plugin in the maze, or a cell off the map", () => {
  const a = build();
  MAZE.plugins = ["mission"];
  a.ob.onBait(a.ws, { ...ask, x: 1, y: 1 });
  MAZE.plugins = ["mission", "artifacts"];
  assert.equal(a.sent[0].refused, "refused.baitAsleep");
  const b = build();
  for (const [x, y] of [[8, 1], [-1, 1], [1, 8], [1, -1]]) b.ob.onBait(b.ws, { ...ask, x, y });
  assert.deepEqual(b.sent.map((m) => m.refused), Array(4).fill("refused.baitCell"));
  assert.equal(a.stamps.length + a.kitLog.length + b.stamps.length + b.kitLog.length, 0, "nothing taken");
  const c = build();
  c.ob.onBait(c.ws, { ...ask, x: 7, y: 7 });
  assert.equal(c.sent[0].ok, true);
});

test("a stale packTake (no baitTook) does not shift the next placement", () => {
  const { ob, ws, events, stamps } = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  ob.onBait(ws, ask);                       // stamped at tick 7, the world does nothing
  ob.stamps.stamp = (r, by, c) => { stamps.push([r.code, by, c]); return 9; };
  ob.onBait(ws, { ...ask, x: 3, y: 1 });   // stamped at tick 9, this one reports
  events.emit("report", { r: SEAT_ROOM, tick: 9, e: { k: "baitTook", seat: 1, type: "bombs", left: null, hp: null } });
  const sets = stamps.filter((s) => s[2].k === "baitSet").map((s) => [s[2].x, s[2].y]);
  assert.deepEqual(sets, [[3, 1]]);
  assert.equal(ob.waiting.size, 0, "the older entry was dropped when a newer report passed it");
});

test("a waiting entry of a gone room or an old one is dropped on the next ask", () => {
  const b = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  b.ob.onBait(b.ws, ask);
  b.rooms.delete("b");
  b.ob.onBait(b.ws, ask);
  assert.equal(b.ob.waiting.get("own").length, 1, "the gone room's entry is dropped");
  const c = build({ seat: { r: SEAT_ROOM, seat: 1 } });
  c.ob.onBait(c.ws, ask);
  c.ob.stamps.tickOf = (r) => (r === MAZE ? 7 : 7 + 1000);
  c.ob.onBait(c.ws, ask);
  assert.equal(c.ob.waiting.get("own").length, 1, "the old entry is dropped");
});

test("clear, or a new bait over an old one, is refused when the pack has no room for the old", () => {
  const b = build({ packFull: true });
  b.ob.baits.set("M1", "bombs");
  b.ob.onBait(b.ws, { t: "bait", code: "M1", clear: true });
  b.ob.onBait(b.ws, { ...ask, type: "shield" });
  assert.deepEqual(b.sent.map((m) => m.refused), ["refused.baitPackFull", "refused.baitPackFull"]);
  assert.equal(b.stamps.length + b.kitLog.length, 0);
  const c = build();
  c.ob.baits.set("M1", "bombs");
  c.ob.onBait(c.ws, { t: "bait", code: "M1", clear: true });
  assert.equal(c.sent[0].ok, true);
});

test("a capped return writes one log line with count and type, no cid", () => {
  const lines = [], orig = console.log;
  console.log = (l) => lines.push(l);
  try {
    const b = build({ packFull: true });
    b.events.emit("report", { r: MAZE, tick: 4, e: { k: "baitBack", type: "bombs", count: 1, left: null, hp: null } });
  } finally { console.log = orig; }
  assert.equal(lines.length, 1);
  assert.ok(lines[0].includes("bombs") && lines[0].includes("1") && !lines[0].includes("own"));
});
