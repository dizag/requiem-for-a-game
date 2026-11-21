// mission-leave.test.mjs — economy final review M5: a carrier who leaves a
// room alive (a portal hop) leaves a hero there; the relay stamps carry 0
// on that seat, so the old room no longer shows a carrier. The package's
// path is unchanged: in hand, then carried in the next room or dropped by
// pkgDrop after the window. Real MissionBook, MissionCarry, MissionSweep;
// fake stamps (a running room only), clock, maps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionSweep } = require("../server/mission/mission-sweep.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { MISSION_HAND_MS: HAND } = require("../src/config/relay-numbers.cjs");

function make() {
  const clock = { now: () => 1000, setInterval: () => ({ unref() {} }), clearInterval() {} };
  const stamps = { log: [], stamp(r, seat, c) {
    if (!r || !r.running) return null;
    this.log.push({ code: r.code, seat, c });
    return 7;
  } };
  const registry = new Map();
  const events = new RelayEvents();
  const book = new MissionBook({ store: { commit: async () => {} }, clock });
  book.load({});
  const carry = new MissionCarry({ book, stamps, wallets: { add: () => true },
                                   homes: { grid: { at: (x, y) => ({ x, y }) } },
                                   knowledge: { whoseOf: () => "empty", labelOf: () => "L" },
                                   registry, events, maps: { mapOnlyOf: () => null }, send: () => {},
                                   handMs: HAND, clock, rand: () => 0 });
  const sweep = new MissionSweep({ book, carry, clock, every: 1000 });
  return { stamps, registry, events, book, sweep };
}
function room(w, code, cids, extra = {}) {
  const r = { code, sq: { x: 0, y: 0 }, N: cids.length, plugins: ["mission"], cmds: new Map(),
              running: true, players: cids.map((cid) => (cid ? { cid } : null)), ...extra };
  w.registry.set(code, r);
  return r;
}
// p1 carries mission m1 on seat 0 of room A
function carrying(w, a) {
  w.book.add({ id: "m1", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 600000,
               where: "floor", code: a.code, cell: { x: 4, y: 5 }, hint: { x: 4, y: 5 }, cid: null,
               seat: null, handUntil: null });
  w.events.emit("report", { r: a, tick: 5, e: { k: "pkgTaken", seat: 0, x: 4, y: 5, drop: null } });
  w.stamps.log.length = 0;
}

test("M5: a carrier out alive: carry 0 on its old seat; the hand window and pkgDrop as before", () => {
  const w = make();
  const a = room(w, "A", ["p1", "p2"]);
  carrying(w, a);
  a.players[0] = null;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  assert.deepEqual(w.stamps.log, [{ code: "A", seat: null, c: { k: "carry", seat: 0, on: 0 } }]);
  assert.equal(w.book.get("m1").where, "hand");
  // nobody took it on: past the window the package still drops in A
  w.sweep.sweep(1000 + HAND + 1);
  assert.deepEqual(w.stamps.log.at(-1).c, { k: "pkgDrop", seat: 0 });
  // the seat's next player needs no carry 0: the landed one marked it
  a.players[0] = { cid: "p3" };
  const n = w.stamps.log.length;
  w.events.emit("joined", { r: a, seat: 0, cid: "p3" });
  assert.equal(w.stamps.log.slice(n).filter((s) => s.c.k === "carry").length, 0);
});

test("M5: a room that no longer runs gets nothing; a death leaves it to the core", () => {
  const w = make();
  const a = room(w, "A", ["p1"]);
  carrying(w, a);
  a.running = false;
  w.events.emit("seatOut", { r: a, seat: 0, cid: "p1", dead: false });
  assert.deepEqual(w.stamps.log, []);
  assert.equal(w.book.get("m1").where, "hand");
  const w2 = make();
  const b = room(w2, "B", ["p1", "p2"]);
  carrying(w2, b);
  w2.events.emit("seatOut", { r: b, seat: 0, cid: "p1", dead: true });
  assert.deepEqual(w2.stamps.log, []);
});
