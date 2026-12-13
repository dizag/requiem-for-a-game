// mission-carry.test.mjs — economy Task 11: MissionCarry (the agreed
// package reports, a carrier's seat out and join, a wiped room) and
// MissionSweep (the hand window and the deadline). A real MissionBook on a
// fake store; fakes for the stamps, the wallets, send, the clock, the
// knowledge and the maps; the real event bus.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionSweep } = require("../server/mission/mission-sweep.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { MISSION_HAND_MS: HAND } = require("../src/config/relay-numbers.cjs");

const LAYOUT = "###\n#.#\n###\n";        // one "." cell: (1, 1)

function make() {
  let now = 1000;
  const clock = { now: () => now, setInterval: () => ({ unref() {} }), clearInterval() {} };
  const stamps = { log: [], stamp(r, seat, c) {
    if (!r || !r.running) return null;
    this.log.push({ code: r.code, seat, c });
    return 7;
  } };
  const paid = [], sent = [];
  const wallets = { add: (cid, n, why, ref) => { paid.push({ cid, n, why, ref }); return true; } };
  const owners = new Map();                         // "x,y" -> owner cid
  const knowledge = {
    whoseOf: (sq, cid) => (owners.has(sq.x + "," + sq.y) ? (owners.get(sq.x + "," + sq.y) === cid ? "mine" : "foreign") : "empty"),
    labelOf: (sq) => "L" + sq.x + sq.y,
    ownerOf: (sq) => owners.get(sq.x + "," + sq.y) || null,
  };
  const homes = { grid: { at: (x, y) => ({ x, y }) } };
  const registry = new Map();
  const maps = { mapOnlyOf: () => ({ layout: LAYOUT }) };
  const events = new RelayEvents();
  const book = new MissionBook({ store: { commit: async () => {} }, clock });
  book.load({});
  const carry = new MissionCarry({ book, stamps, wallets, homes, knowledge, registry, events, maps,
                                   send: (cid, msg) => sent.push({ cid, msg }), handMs: HAND,
                                   clock, rand: () => 0 });
  const sweep = new MissionSweep({ book, carry, clock, every: 1000 });
  const w = { clock, stamps, paid, sent, owners, registry, events, book, carry, sweep,
              at: (t) => { now = t; } };
  return w;
}
// a running mission room on square sq, its seats played by `cids`
function room(w, code, sq, cids, extra = {}) {
  const r = { code, sq, N: cids.length, plugins: ["mission"], cmds: new Map(), running: true,
              players: cids.map((cid) => (cid ? { cid } : null)), ...extra };
  w.registry.set(code, r);
  return r;
}
// a floor mission in room `code` at cell, to dest
function floor(w, id, code, cell, dest = { x: 3, y: 0 }, extra = {}) {
  return w.book.add({ id, from: { x: 0, y: 0 }, dest, dist: 3, reward: 300, until: 600000,
                      where: "floor", code, cell, hint: cell, cid: null, seat: null, handUntil: null,
                      ...extra });
}
const report = (w, r, e) => w.events.emit("report", { r, tick: 5, e });
const kinds = (w) => w.stamps.log.map((s) => s.c.k);

test("agreed pkgTaken: carried, window to taker only", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1", "p2"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 1, x: 4, y: 5, drop: null });
  const m = w.book.get("m1");
  assert.equal(m.where, "carried");
  assert.equal(m.cid, "p2");
  assert.equal(m.seat, 1);
  assert.equal(m.code, "A");
  assert.deepEqual(w.sent, [{ cid: "p2", msg: { t: "mission", id: "m1", dest: { x: 3, y: 0, label: "L30" },
                                                 reward: 300, left: 600000 - 1000 } }]);
  assert.deepEqual(w.paid, []);
});

// owner 2026-12-06: one package at a time, the first stays (the old swap
// ended the first mission with "the package is gone"). The core no longer
// lets a carrier take; a take that still arrives for a carrying seat (its
// carry stamp had not landed) puts the second package back.
test("a second take by a carrier: the first stays carried, the second goes back to its cell", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  floor(w, "m2", "A", { x: 6, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  const sentBefore = w.sent.length;
  report(w, r, { k: "pkgTaken", seat: 0, x: 6, y: 5, drop: null });
  assert.equal(w.book.carriedBy("p1").id, "m1");
  assert.equal(w.book.get("m1").where, "carried");
  const m2 = w.book.get("m2");
  assert.equal(m2.where, "floor");
  assert.equal(m2.cell, null, "until its pkgPlaced");
  assert.deepEqual(m2.hint, { x: 6, y: 5 });
  assert.equal(m2.cid, null);
  assert.deepEqual(w.stamps.log.at(-1), { code: "A", seat: null, c: { k: "pkgPlace", x: 6, y: 5 } });
  assert.equal(w.sent.length, sentBefore, "no window change, nothing gone");
  report(w, r, { k: "pkgPlaced", ref: "6,5", x: 6, y: 6 });
  assert.deepEqual(w.book.get("m2").cell, { x: 6, y: 6 });
  // the room cannot be stamped: the second is lost (placed on its next join)
  floor(w, "m3", "A", { x: 8, y: 5 });
  r.running = false;
  report(w, r, { k: "pkgTaken", seat: 0, x: 8, y: 5, drop: null });
  assert.equal(w.book.get("m3").where, "lost");
  assert.equal(w.book.carriedBy("p1").id, "m1");
});

test("death drop: floor at the death cell", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  report(w, r, { k: "pkgDropped", seat: 0, x: 9, y: 2 });
  const m = w.book.get("m1");
  assert.equal(m.where, "floor");
  assert.deepEqual(m.cell, { x: 9, y: 2 });
  assert.equal(w.book.carriedBy("p1"), null);
  assert.deepEqual(w.sent.at(-1), { cid: "p1", msg: { t: "mission", id: "m1", gone: true } });
  // it lies there: the next taker gets it
  report(w, r, { k: "pkgTaken", seat: 0, x: 9, y: 2, drop: null });
  assert.equal(w.book.get("m1").where, "carried");
});

test("carry through a portal: joined stamps carry 1 in the new room", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  assert.equal(w.book.get("m1").where, "hand");
  assert.equal(w.book.get("m1").handUntil, 1000 + HAND);
  const b = room(w, "B", { x: 1, y: 0 }, [null, "p1"]);
  w.events.emit("joined", { r: b, seat: 1, cid: "p1" });
  assert.deepEqual(w.stamps.log.at(-1), { code: "B", seat: 1, c: { k: "carry", seat: 1, on: 1 } });
  const m = w.book.get("m1");
  assert.equal(m.where, "carried");
  assert.equal(m.code, "B");
  assert.equal(m.seat, 1);
  assert.equal(m.handUntil, null);
  // the agreed carried there (not the destination) keeps it carried in B
  report(w, b, { k: "carried", seat: 1, alive: true });
  assert.equal(w.book.get("m1").where, "carried");
  assert.deepEqual(w.paid, []);
  // past the hand window nothing drops (it is carried)
  w.sweep.sweep(1000 + HAND + 1);
  assert.ok(!kinds(w).includes("pkgDrop"));
});

test("carrier resumes inside the window: still carried, no pkgDrop stamped", () => {
  // a resume emits neither seatOut nor joined: the mission never leaves "carried"
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  w.sweep.sweep(1000 + HAND * 10);
  assert.equal(w.book.get("m1").where, "carried");
  assert.equal(w.book.get("m1").seat, 0);
  assert.ok(!kinds(w).includes("pkgDrop"));
  // a death seatOut is the core's own drop (its pkgDropped report), not a hand
  w.events.emit("seatOut", { r, seat: 0, cid: "p1", dead: true });
  assert.equal(w.book.get("m1").where, "carried");
});

test("carrier gone past the window: pkgDrop stamped in room A", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1", "p2"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  r.players[0] = null;
  w.events.emit("seatOut", { r, seat: 0, cid: "p1", dead: false });
  w.sweep.sweep(1000 + HAND - 1);
  assert.ok(!kinds(w).includes("pkgDrop"));
  w.at(1000 + HAND);
  w.sweep.sweep(1000 + HAND);
  assert.deepEqual(w.stamps.log.at(-1), { code: "A", seat: null, c: { k: "pkgDrop", seat: 0 } });
  // stamped once; a rejoin of the cid now does not carry it again
  w.sweep.sweep(1000 + HAND + 50);
  assert.equal(kinds(w).filter((k) => k === "pkgDrop").length, 1);
  assert.equal(w.book.carriedBy("p1"), null);
  // its agreed pkgDropped lays it on the floor
  report(w, r, { k: "pkgDropped", seat: 0, x: 2, y: 2 });
  const m = w.book.get("m1");
  assert.equal(m.where, "floor");
  assert.deepEqual(m.cell, { x: 2, y: 2 });
});

test("carrier gone, room A closed: lost, placed again on next join there", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  r.players[0] = null;
  w.events.emit("seatOut", { r, seat: 0, cid: "p1", dead: false });
  r.running = false;                                // A closed
  w.sweep.sweep(1000 + HAND);
  assert.equal(w.book.get("m1").where, "lost");
  assert.equal(w.book.carriedBy("p1"), null);
  assert.ok(w.sent.some((s) => s.cid === "p1" && s.msg.gone === true));
  // A opens again: the next join places it on a floor cell of its map
  const a2 = room(w, "A", { x: 0, y: 0 }, ["p9"]);
  w.events.emit("joined", { r: a2, seat: 0, cid: "p9" });
  assert.deepEqual(w.stamps.log.filter((s) => s.c.k === "pkgPlace"),
                   [{ code: "A", seat: null, c: { k: "pkgPlace", x: 1, y: 1 } }]);
  const m = w.book.get("m1");
  assert.equal(m.where, "floor");
  assert.equal(m.cell, null);
  assert.deepEqual(m.hint, { x: 1, y: 1 });
  // its agreed pkgPlaced sets the cell (MissionBook.placed)
  report(w, a2, { k: "pkgPlaced", ref: "1,1", x: 1, y: 1 });
  assert.deepEqual(w.book.get("m1").cell, { x: 1, y: 1 });
});

test("enter the destination: the goal cell is stamped, nothing paid until the carrier stands on it", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  const d = room(w, "D", { x: 3, y: 0 }, ["p1"]);
  w.events.emit("joined", { r: d, seat: 0, cid: "p1" });
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  assert.deepEqual(w.book.get("m1").goal, { x: 1, y: 1 });
  report(w, d, { k: "carried", seat: 0, alive: true });
  assert.deepEqual(w.paid, [], "entering is not delivering");
  report(w, d, { k: "atGoal", seat: 0 });
  assert.deepEqual(w.paid, [{ cid: "p1", n: 300, why: "mission", ref: "m1" }]);
  assert.equal(w.book.get("m1"), null);
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "carry", seat: 0, on: 0 });
  assert.deepEqual(w.sent.at(-1), { cid: "p1", msg: { t: "mission", id: "m1", paid: 300 } });
  report(w, d, { k: "atGoal", seat: 0 });   // an equal one again
  assert.equal(w.paid.length, 1);
});

test("enter own maze as destination: not delivered", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  w.owners.set("3,0", "p1");
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  const d = room(w, "D", { x: 3, y: 0 }, ["p1"]);
  w.events.emit("joined", { r: d, seat: 0, cid: "p1" });
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "carry", seat: 0, on: 1 }, "own maze: no goal");
  report(w, d, { k: "atGoal", seat: 0 });
  assert.deepEqual(w.paid, []);
  assert.equal(w.book.get("m1").where, "carried");
  assert.equal(w.book.get("m1").code, "D");
});

test("enter in a siege attack counts", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  w.owners.set("3,0", "owner");                     // D is another's maze
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  const d = room(w, "D", { x: 3, y: 0 }, ["owner", "p1"], { owner: "owner", sieged: true });
  w.events.emit("joined", { r: d, seat: 1, cid: "p1" });
  report(w, d, { k: "atGoal", seat: 1 });
  assert.deepEqual(w.paid, [{ cid: "p1", n: 300, why: "mission", ref: "m1" }]);
  // an atGoal from another room than where it is carried pays nothing
  const w2 = make();
  const a2 = room(w2, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w2, "m1", "A", { x: 4, y: 5 });
  report(w2, a2, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  const d2 = room(w2, "D", { x: 3, y: 0 }, ["p1"]);
  report(w2, d2, { k: "atGoal", seat: 0 });
  assert.deepEqual(w2.paid, []);
});

test("expire on the floor stamps pkgClear; expire carried stamps carry 0; nobody paid", () => {
  const w = make();
  const r = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 }, undefined, { until: 5000 });
  floor(w, "m2", "A", { x: 6, y: 5 }, undefined, { until: 5000 });
  report(w, r, { k: "pkgTaken", seat: 0, x: 6, y: 5, drop: null });
  w.sweep.sweep(4999);
  assert.equal(w.book.open().length, 2);
  w.sweep.sweep(5000);
  assert.deepEqual(w.book.open(), []);
  const tail = w.stamps.log.slice(-2).map((s) => s.c);
  assert.deepEqual(tail.find((c) => c.k === "pkgClear"), { k: "pkgClear", x: 4, y: 5 });
  assert.deepEqual(tail.find((c) => c.k === "carry"), { k: "carry", seat: 0, on: 0 });
  assert.deepEqual(w.paid, []);
  assert.deepEqual(w.sent.at(-1), { cid: "p1", msg: { t: "mission", id: "m2", gone: true } });
  // a sleeping room's package: nothing now, pkgClear on its next joined
  const w2 = make();
  const s = room(w2, "S", { x: 0, y: 0 }, [null], { running: false });
  floor(w2, "m3", "S", { x: 4, y: 5 }, undefined, { until: 5000 });
  w2.sweep.sweep(5000);
  assert.equal(w2.stamps.log.length, 0);
  assert.equal(w2.book.get("m3"), null);
  s.running = true;
  s.players[0] = { cid: "p5" };
  w2.events.emit("joined", { r: s, seat: 0, cid: "p5" });
  assert.ok(w2.stamps.log.some((x) => x.code === "S" && x.c.k === "pkgClear" && x.c.x === 4 && x.c.y === 5));
});

test("room wiped: floor mission lost; sleeping room: unchanged", () => {
  const w = make();
  room(w, "W", { x: 0, y: 0 }, [null], { running: false });
  room(w, "S", { x: 1, y: 0 }, [null], { running: false });
  floor(w, "m1", "W", { x: 4, y: 5 });
  floor(w, "m2", "S", { x: 4, y: 5 });
  w.events.emit("roomWiped", { code: "W", sq: { x: 0, y: 0 } });
  assert.equal(w.book.get("m1").where, "lost");
  assert.equal(w.book.get("m2").where, "floor");
  assert.deepEqual(w.book.get("m2").cell, { x: 4, y: 5 });
  // the sleeping room wakes: its package is in the snapshot, nothing placed
  const s = w.registry.get("S");
  s.running = true;
  s.players[0] = { cid: "p1" };
  w.events.emit("joined", { r: s, seat: 0, cid: "p1" });
  assert.ok(!kinds(w).includes("pkgPlace"));
});

test("joined: carry 0 only where the seat is not known clear (SeatMarks, T11 ruling)", () => {
  const w = make();
  const carries = () => w.stamps.log.filter((s) => s.c.k === "carry");
  // a fresh round: every seat known clear, a player with no mission gets no stamp
  const f = room(w, "F", { x: 0, y: 0 }, ["p1", "p2"]);
  w.events.emit("joined", { r: f, seat: 0, cid: "p1" });
  assert.deepEqual(carries(), []);
  // a take clears the mark: the next player on that seat gets carry 0
  floor(w, "m1", "F", { x: 4, y: 5 });
  report(w, f, { k: "pkgTaken", seat: 1, x: 4, y: 5, drop: null });
  f.players[1] = { cid: "p3" };
  w.events.emit("joined", { r: f, seat: 1, cid: "p3" });
  assert.deepEqual(carries().map((s) => s.c), [{ k: "carry", seat: 1, on: 0 }]);
  // the landed zero marks it again: no second stamp
  w.events.emit("joined", { r: f, seat: 1, cid: "p3" });
  assert.equal(carries().length, 1);
  // a woken round (a snapshot base): its heroes may be stale, carry 0 stamped
  const k = room(w, "K", { x: 1, y: 0 }, ["p4"], { baseAt: 120 });
  w.events.emit("joined", { r: k, seat: 0, cid: "p4" });
  assert.deepEqual(carries().at(-1), { code: "K", seat: 0, c: { k: "carry", seat: 0, on: 0 } });
  // a room without the mission plugin: nothing
  const n = room(w, "N", { x: 2, y: 0 }, ["p5"], { plugins: ["terrain"], baseAt: 3 });
  w.events.emit("joined", { r: n, seat: 0, cid: "p5" });
  assert.equal(carries().at(-1).code, "K");
});

test("fix 1: seatOut, then a late carried report: still in hand (I1)", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  const c = room(w, "C", { x: 1, y: 0 }, ["p1"], { seatCid: ["p1"] });   // a left seat keeps its cid
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  w.events.emit("joined", { r: c, seat: 0, cid: "p1" });
  assert.equal(w.book.get("m1").code, "C");
  c.players[0] = null;
  w.events.emit("seatOut", { r: c, seat: 0, cid: "p1", dead: false });
  report(w, c, { k: "carried", seat: 0, alive: true });       // late, from C
  const m = w.book.get("m1");
  assert.equal(m.where, "hand");
  assert.equal(m.handUntil, 1000 + HAND);
  w.at(1000 + HAND);
  w.sweep.sweep(1000 + HAND);
  assert.equal(w.book.get("m1").where, "drop");
});

test("fix 1: joined B, then a late carried report from C: code stays B (I1)", () => {
  const w = make();
  const c = room(w, "C", { x: 1, y: 0 }, ["p1"], { seatCid: ["p1"] });   // a left seat keeps its cid
  floor(w, "m1", "C", { x: 4, y: 5 });
  report(w, c, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  c.players[0] = null;
  w.events.emit("seatOut", { r: c, seat: 0, cid: "p1", dead: false });
  const b = room(w, "B", { x: 2, y: 0 }, [null, "p1"]);
  w.events.emit("joined", { r: b, seat: 1, cid: "p1" });
  report(w, c, { k: "carried", seat: 0, alive: true });       // late, from C
  const m = w.book.get("m1");
  assert.equal(m.where, "carried");
  assert.equal(m.code, "B");
  assert.equal(m.seat, 1);
  assert.deepEqual(w.paid, []);
});

test("goal: picked once, the same spot on a second visit; a take in the destination stamps it", () => {
  const w = make();
  const d = room(w, "D", { x: 3, y: 0 }, ["p1"]);
  floor(w, "m1", "D", { x: 1, y: 1 });
  report(w, d, { k: "pkgTaken", seat: 0, x: 1, y: 1, drop: null });
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "carry", seat: 0, on: 1, gx: 1, gy: 1 });
  assert.deepEqual(w.paid, []);
  w.book.set("m1", { goal: { x: 7, y: 8 } });         // as picked before
  w.events.emit("joined", { r: d, seat: 0, cid: "p1" });
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "carry", seat: 0, on: 1, gx: 7, gy: 8 });
  report(w, d, { k: "atGoal", seat: 0 });
  assert.equal(w.paid.length, 1);
});

test("clans part 1: a delivery tells the bus \"delivered\" {cid, id}, once", () => {
  const w = make();
  const got = [];
  w.events.on("delivered", (e) => got.push(e));
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  const d = room(w, "D", { x: 3, y: 0 }, ["p1"]);
  w.events.emit("joined", { r: d, seat: 0, cid: "p1" });
  report(w, d, { k: "carried", seat: 0, alive: true });
  assert.deepEqual(got, [], "entering is not delivering");
  report(w, d, { k: "atGoal", seat: 0 });
  report(w, d, { k: "atGoal", seat: 0 });
  assert.deepEqual(got, [{ cid: "p1", id: "m1", owner: null }]);
});

test("clans trial: \"delivered\" names the owner of the destination maze", () => {
  const w = make();
  const got = [];
  w.events.on("delivered", (e) => got.push(e));
  w.owners.set("3,0", "p9");
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  const d = room(w, "D", { x: 3, y: 0 }, ["p1"]);
  w.events.emit("joined", { r: d, seat: 0, cid: "p1" });
  report(w, d, { k: "carried", seat: 0, alive: true });
  report(w, d, { k: "atGoal", seat: 0 });
  assert.deepEqual(got, [{ cid: "p1", id: "m1", owner: "p9" }]);
});

// owner 2026-12-14: a reload loses the page's mission window; the home ask
// (every socket's first word) brings it back, carried or in hand
test("remind: a carrier's window again; nobody else told", () => {
  const w = make();
  const a = room(w, "A", { x: 0, y: 0 }, ["p1"]);
  floor(w, "m1", "A", { x: 4, y: 5 });
  report(w, a, { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null });
  w.sent.length = 0;
  w.carry.remind("p1");
  assert.deepEqual(w.sent, [{ cid: "p1", msg: { t: "mission", id: "m1", dest: { x: 3, y: 0, label: "L30" },
                                                 reward: 300, left: 600000 - 1000 } }]);
  w.carry.remind("p2");
  w.carry.remind(null);
  assert.equal(w.sent.length, 1);
  // in hand (out of a room alive): still reminded
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  w.carry.remind("p1");
  assert.equal(w.sent.length, 2);
  assert.equal(w.sent[1].msg.id, "m1");
});
