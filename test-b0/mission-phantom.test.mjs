// mission-phantom.test.mjs — economy final review I2: a package drawn in
// the core that the relay does not track (or the other way round) is
// cleared or placed again. MissionCarry with a real MissionBook and
// MissionSweep on the real event bus; fake stamps, wallets, clock, maps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionSweep } = require("../server/mission/mission-sweep.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { parcelsIn } = require("../server/mission/wake-parcels.cjs");

const LAYOUT = "###\n#.#\n###\n";        // one "." cell: (1, 1)
const key = (x, y) => x * 1000 + y;      // the core's keyOf (CELL_KEY 1000)

function make() {
  let now = 1000;
  const clock = { now: () => now, setInterval: () => ({ unref() {} }), clearInterval() {} };
  const stamps = { log: [], stamp(r, seat, c) {
    if (!r || !r.running) return null;
    this.log.push({ code: r.code, seat, c });
    return 7;
  } };
  const sent = [];
  const registry = new Map();
  const events = new RelayEvents();
  const book = new MissionBook({ store: { commit: async () => {} }, clock });
  book.load({});
  const carry = new MissionCarry({ book, stamps, wallets: { add: () => true },
                                   homes: { grid: { at: (x, y) => ({ x, y }) } },
                                   knowledge: { whoseOf: () => "empty", labelOf: () => "L" },
                                   registry, events, maps: { mapOnlyOf: () => ({ layout: LAYOUT }) },
                                   send: (cid, msg) => sent.push({ cid, msg }), handMs: 10000,
                                   clock, rand: () => 0 });
  const sweep = new MissionSweep({ book, carry, clock, every: 1000 });
  return { stamps, sent, registry, events, book, carry, sweep, at: (t) => { now = t; } };
}
function room(w, code, cids, extra = {}) {
  const r = { code, sq: { x: 0, y: 0 }, N: cids.length, plugins: ["mission"], cmds: new Map(),
              running: true, players: cids.map((cid) => (cid ? { cid } : null)), ...extra };
  w.registry.set(code, r);
  return r;
}
function floor(w, id, code, cell, extra = {}) {
  return w.book.add({ id, from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300,
                      until: 600000, where: "floor", code, cell, hint: cell, cid: null, seat: null,
                      handUntil: null, ...extra });
}
const cmdsOf = (w) => w.stamps.log.map((s) => s.c);
const snapBase = (keys) => ({ v: 2, layers: { mission: { carry: {}, rescue: {}, safe: {}, parcels: keys } } });

test("I2: a take of a package no mission lies on: carry 0 for the seat, pkgClear for the cell", () => {
  const w = make();
  const r = room(w, "A", ["p1"]);
  w.events.emit("report", { r, tick: 5, e: { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null } });
  assert.deepEqual(cmdsOf(w), [{ k: "carry", seat: 0, on: 0 }, { k: "pkgClear", x: 4, y: 5 }]);
  assert.deepEqual(w.sent, []);
  // the landed carry 0 marks the seat clear: its next join needs no carry 0
  w.events.emit("joined", { r, seat: 0, cid: "p1" });
  assert.equal(cmdsOf(w).filter((c) => c.k === "carry").length, 1);
});

test("I2: a floor mission never placed (cell null) expires: pkgClear at its hint", () => {
  const w = make();
  room(w, "A", ["p1"]);
  floor(w, "m1", "A", null, { hint: { x: 6, y: 2 }, until: 2000 });
  w.at(3000);
  w.sweep.sweep(3000);
  assert.deepEqual(cmdsOf(w), [{ k: "pkgClear", x: 6, y: 2 }]);
  assert.equal(w.book.get("m1"), null);
});

test("I2: a woken round sets its snapshot's parcels against the book's floor missions", () => {
  const w = make();
  floor(w, "kept", "W", { x: 4, y: 5 });
  floor(w, "missing", "W", { x: 8, y: 9 });            // placed after the snap
  floor(w, "pending", "W", null, { hint: { x: 2, y: 2 } });
  floor(w, "other", "X", { x: 6, y: 7 });              // another room: untouched
  const r = room(w, "W", ["p1"], { baseAt: 120, base: snapBase([key(4, 5), key(6, 7)]) });
  w.events.emit("joined", { r, seat: 0, cid: "p1" });
  const cmds = cmdsOf(w);
  // the untracked parcel (a package taken after the snap) is cleared
  assert.deepEqual(cmds.filter((c) => c.k === "pkgClear"), [{ k: "pkgClear", x: 6, y: 7 }]);
  // the tracked one stays; the missing and the pending are placed again
  assert.equal(w.book.get("kept").where, "floor");
  assert.deepEqual(w.book.get("kept").cell, { x: 4, y: 5 });
  assert.deepEqual(cmds.filter((c) => c.k === "pkgPlace"), [{ k: "pkgPlace", x: 1, y: 1 }]);
  assert.equal(w.book.get("other").where, "floor");
  // once a round: a second join changes nothing
  const n = w.stamps.log.length;
  w.events.emit("joined", { r, seat: 0, cid: "p1" });
  assert.equal(w.stamps.log.filter((s) => s.c.k === "pkgClear").length, 1);
  assert.ok(w.stamps.log.length >= n);
});

test("I2: a fresh round and an unreadable base reconcile nothing", () => {
  const w = make();
  floor(w, "m1", "F", { x: 4, y: 5 });
  const f = room(w, "F", ["p1"]);
  w.events.emit("joined", { r: f, seat: 0, cid: "p1" });
  floor(w, "m2", "U", { x: 4, y: 5 });
  const u = room(w, "U", ["p1"], { baseAt: 50, base: { v: 2, layers: {} } });
  w.events.emit("joined", { r: u, seat: 0, cid: "p1" });
  assert.deepEqual(cmdsOf(w).filter((c) => c.k === "pkgClear" || c.k === "pkgPlace"), []);
  assert.equal(w.book.get("m1").where, "floor");
  assert.equal(w.book.get("m2").where, "floor");
  assert.equal(parcelsIn(null), null);
  assert.deepEqual([...parcelsIn(snapBase([3, "x", 5]))], [3, 5]);
});
