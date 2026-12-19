// courier-settle.test.mjs — Market part 2 T4: CourierSettle (a courier mission's
// end: cargo to the target's owner, or everything back to the poster).
// Real homes / records / knowledge on world.json, real wallets, KitBook on a
// memory store, MissionBook / MissionCarry (deliver) / MissionSweep (expiry).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { CourierSettle } = require("../server/market/courier-settle.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionSweep } = require("../server/mission/mission-sweep.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const WORLD = require("../src/config/world.json");

const { worthOf } = await import("../src/plugins/market/price.js");

function make({ points = {}, kits: kitsOf = {} } = {}) {
  let now = 1000;
  const clock = { now: () => now };
  const store = openStore();
  const events = new RelayEvents();
  const onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  const wallets = createWallets(store, () => () => {});
  wallets.load(points);
  for (const [pid, v] of Object.entries(points)) store.addPoints(pid, v, "seed");
  homes.load([]);
  const stamps = { stamp: () => null };
  const kits = new KitBook({ store, events, stamps, registry: new Map(), queries: {} });
  for (const [pid, pack] of Object.entries(kitsOf))
    for (const [type, count] of Object.entries(pack)) kits.add(pid, { type, count });
  const book = new MissionBook({ store: { commit: async () => {} }, clock });
  book.load({});
  const windows = [];
  const carry = new MissionCarry({ book, stamps, wallets, homes, knowledge, registry: new Map(), events,
                                   maps: { mapOnlyOf: () => null }, send: (cid, m) => windows.push([cid, m]),
                                   handMs: RelayNumbers.MISSION_HAND_MS, clock, rand: () => 0 });
  const sweep = new MissionSweep({ book, carry, clock, every: 1000 });
  const told = [];
  const settle = (k = kits) => new CourierSettle({ book, kits: k, wallets, knowledge, homes,
                                                   tell: (cid, m) => told.push([cid, m]), worthOf });
  const s = settle();
  const maze = (cid) => {
    const sq = homes.placeHome(cid);
    records.putRec({ code: sq.code, cid, label: cid, x: sq.x, y: sq.y, rules: "r", plugins: [] });
    return { x: sq.x, y: sq.y };
  };
  let n = 0;
  // a courier record of poster P, carried by T (reward and cargo already left P)
  const courier = (dest, { type = "shield", count = 2, reward = 500, where = "market", until = 1000 + SHOP_NUMS.MISSION_DEADLINE_MS } = {}) => {
    const id = "c" + (n++);
    book.add({ id, from: { x: 0, y: 0 }, dest, dist: 3, reward, until, where, code: "Q", cell: null, hint: null,
               cid: where === "market" ? null : "T", seat: where === "market" ? null : 0, handUntil: null,
               poster: "P", cargo: { type, count } });
    return id;
  };
  // the real delivery: the carrier T at the goal of the destination
  const deliver = (id) => carry.deliver({ code: "Q", cmds: [] }, book.get(id), 0, "T");
  return { events, clock, setNow: (v) => { now = v; }, homes, knowledge, wallets, kits, book, carry, sweep,
           told, settle, maze, courier, deliver, windows, store };
}
const countOf = (kits, pid, type) => {
  const s = (kits.kitOf(pid) || { pack: [] }).pack.find((x) => x.type === type);
  return s ? s.count : 0;
};

test("delivered: the target's owner at delivery time gets the cargo; poster gets no refund", () => {
  const w = make({ points: { P: 1000, T: 0 }, kits: { P: { shield: 1 } } });
  const B = w.maze("B");
  const id = w.courier(B, { where: "carried" });
  w.deliver(id);
  assert.equal(countOf(w.kits, "B", "shield"), 2);
  assert.equal(countOf(w.kits, "P", "shield"), 1);
  assert.equal(w.wallets.points("P"), 1000);
  assert.equal(w.wallets.points("T"), 500);            // the carrier's pay stays as today
  assert.deepEqual(w.told, [["P", { t: "courier", id, why: "delivered" }]]);
});

test("delivered to a seated owner: giveAt stamped with {type, count}", () => {
  const w = make({ points: { P: 1000 } });
  const B = w.maze("B");
  const gave = [];
  const kits = { add: (...a) => w.kits.add(...a), kitOf: (p) => w.kits.kitOf(p),
                 seatOf: (p) => (p === "B" ? { r: "R", seat: 1 } : null),
                 giveAt: (r, seat, g) => gave.push([r, seat, g]) };
  w.settle(kits);
  const id = w.courier(B, { where: "carried" });
  w.book.end(id, "delivered");
  assert.deepEqual(gave, [["R", 1, { type: "shield", count: 2 }]]);
});

test("delivered, target now has no owner: cargo back to poster, reward still the carrier's", () => {
  const w = make({ points: { P: 1000, T: 0 } });
  const N = w.homes.grid.place("N");                    // a placed square, no maze record
  const id = w.courier({ x: N.x, y: N.y }, { where: "carried" });
  w.deliver(id);
  assert.equal(countOf(w.kits, "P", "shield"), 2);
  assert.equal(w.wallets.points("P"), 1000);            // no reward refund
  assert.equal(w.wallets.points("T"), 500);
});

test("expired while waiting at the market: reward and cargo back once", () => {
  const w = make({ points: { P: 1000 }, kits: { P: { shield: 1 } } });
  const B = w.maze("B");
  const id = w.courier(B);                              // reward 500, 2 shields, waiting
  w.setNow(1000 + SHOP_NUMS.MISSION_DEADLINE_MS + 1);
  w.sweep.sweep(w.clock.now());
  w.sweep.sweep(w.clock.now());
  assert.equal(w.book.get(id), null);
  assert.equal(w.wallets.points("P"), 1500);
  assert.equal(countOf(w.kits, "P", "shield"), 3);
  assert.equal(countOf(w.kits, "B", "shield"), 0);
  assert.deepEqual(w.told, [["P", { t: "courier", id, why: "expired" }]]);
});

test("noRoom after a death on a full floor: refunded once", () => {
  const w = make({ points: { P: 1000 } });
  const B = w.maze("B");
  const id = w.courier(B, { where: "carried" });
  w.carry.dropped({ code: "Q", cmds: [], seat: 0 }, { seat: 0, x: -1, y: -1 });   // the real no-free-cell path
  assert.equal(w.book.end(id, "noRoom"), null);
  assert.equal(w.wallets.points("P"), 1500);
  assert.equal(countOf(w.kits, "P", "shield"), 2);
  assert.equal(w.told.length, 1);
  assert.equal(w.told[0][1].why, "noRoom");
});

test("receiver over the cap: surplus to poster; poster over the cap: price x left in points", () => {
  const w = make({ points: { P: 0, T: 0 }, kits: { B: { bombs: 8 } } });
  const B = w.maze("B");
  const id = w.courier(B, { type: "bombs", count: 5, where: "carried" });
  w.deliver(id);                                        // max 10: B takes 2, P gets 3
  assert.equal(countOf(w.kits, "B", "bombs"), 10);
  assert.equal(countOf(w.kits, "P", "bombs"), 3);
  assert.equal(w.wallets.points("P"), 0);
  // the poster is full too: the rest is paid in points
  const w2 = make({ points: { P: 0, T: 0 }, kits: { B: { bombs: 8 }, P: { bombs: 10 } } });
  const B2 = w2.maze("B");
  const id2 = w2.courier(B2, { type: "bombs", count: 5, where: "carried" });
  w2.deliver(id2);
  assert.equal(countOf(w2.kits, "B", "bombs"), 10);
  assert.equal(countOf(w2.kits, "P", "bombs"), 10);
  assert.equal(w2.wallets.points("P"), 1000);             // 3 bombs: price 1000 per 3
});

test("poster full, 1 or 2 bombs left over: whole points rounded up (334, 667)", () => {
  for (const [count, points] of [[1, 334], [2, 667]]) {
    const w = make({ points: { P: 0, T: 0 }, kits: { B: { bombs: 10 }, P: { bombs: 10 } } });
    const B = w.maze("B");
    w.deliver(w.courier(B, { type: "bombs", count, where: "carried" }));
    assert.equal(countOf(w.kits, "P", "bombs"), 10);
    assert.equal(w.wallets.points("P"), points);
  }
});

test("a game mission (no poster) ending changes no wallet", () => {
  const w = make({ points: { P: 1000 }, kits: { P: { shield: 1 } } });
  w.book.add({ id: "g1", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 5000,
               where: "floor", code: "Q", cell: null, hint: null, cid: null, seat: null, handUntil: null });
  w.book.end("g1", "expired");
  w.book.add({ id: "g2", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 5000,
               where: "floor", code: "Q", cell: null, hint: null, cid: null, seat: null, handUntil: null });
  w.book.end("g2", "delivered");
  assert.equal(w.wallets.points("P"), 1000);
  assert.equal(countOf(w.kits, "P", "shield"), 1);
  assert.deepEqual(w.told, []);
});
