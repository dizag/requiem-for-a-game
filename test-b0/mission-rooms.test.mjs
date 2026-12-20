// mission-rooms.test.mjs — economy T9/T10 fix: hasMission(r). Only the
// mission plugin applies kit / give / pkg*, so a room without it gets no
// kit stamp on join, and a buy while seated there stays in the kit
// (an out-of-maze buy). Real KitBook, Shop, RoomStamps, RoomTimeline,
// SeatQueries, RoomRegistry, RelayEvents and wallets on a memory store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { hasMission } = require("../server/mission/mission-rooms.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { Shop } = require("../server/mission/shop.cjs");
const { RoomStamps } = require("../server/mission/room-stamps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RelayEvents, emitJoined } = require("../server/events.cjs");
const { sendX } = require("../server/protocol/wire.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
// artifacts T10: a kit is {pack, hp, rescue}; the ware "bombs" goes into the pack
const KIT = (bombs, rescue) => ({ pack: bombs ? [{ type: "bombs", count: bombs, left: null, hp: null }] : [],
                                  hp: SHOP_NUMS.HERO_HP, rescue });

const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout() {} };
const flush = () => new Promise((res) => setImmediate(res));

function make(points = {}) {
  const store = openStore();
  const events = new RelayEvents();
  const registry = new RoomRegistry({ endedMs: 0, clock });
  const queries = new SeatQueries();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const stamps = new RoomStamps({ timeline, clock, queries, sendX });
  const wallets = createWallets(store, () => () => {});
  wallets.load(points);
  for (const [pid, v] of Object.entries(points)) store.addPoints(pid, v, "seed");
  const kits = new KitBook({ store, events, stamps, registry, queries });
  const shop = new Shop({ kits, wallets, stamps, nums: SHOP_NUMS });
  return { events, registry, kits, shop };
}
// a running rules room with the plugin ids `plugins`
const running = (w, players, plugins, code = "MR1") => {
  const r = { code, N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5, started: true,
              hot: true, cmds: new Map(), free: new Set(), arch: new Map(), watch: [],
              seatCid: players.map((p) => p.cid), plugins };
  players.forEach((p, i) => { p.room = r; p.idx = i; });
  w.registry.set(code, r);
  return r;
};
const stamped = (r) => [...r.cmds.values()].flat().map(([, c]) => c);

test("hasMission: only a room whose plugin ids hold mission", () => {
  assert.equal(hasMission({ plugins: ["terrain", "mission"] }), true);
  assert.equal(hasMission({ plugins: ["terrain"] }), false);
  assert.equal(hasMission({}), false);
  assert.equal(hasMission(null), false);
});

test("a room without the mission plugin gets no kit stamp on join", async () => {
  const w = make();
  const a = sock("A");
  const r = running(w, [a], ["terrain", "dots"]);
  w.kits.add("A", { type: "bombs", count: 2 }); w.kits.add("A", { rescue: 1 });
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), []);
  assert.deepEqual(a.sent.filter((m) => m.t === "X"), []);
  assert.deepEqual(w.kits.kitOf("A"), KIT(2, 1));
  // the same join in a mission room stamps it
  const b = sock("A");
  const r2 = running(w, [b], ["terrain", "mission"], "MR2");
  emitJoined(w.events, r2, 0, b);
  assert.deepEqual(stamped(r2), [{ k: "kit", seat: 0, ...KIT(2, 1) }]);
  await flush();
});

test("a buy while seated in a room without the mission plugin stays in the kit", async () => {
  const w = make({ A: 500 });
  const a = sock("A");
  const r = running(w, [a], ["terrain", "dots"]);
  w.shop.onBuy(a, { item: "bombs", n: 1 });
  assert.deepEqual(stamped(r), []);
  assert.equal(w.shop.wallets.points("A"), 500 - 480);
  assert.deepEqual(w.kits.kitOf("A"), KIT(1, 0));
  const last = a.sent.filter((m) => m.t === "shop").at(-1);
  assert.equal(last.refused, undefined);
  assert.deepEqual(last.kit, KIT(1, 0));
  await flush();
});

// ---- ruling 1b: a zero kit is stamped only where the hero may be stale
test("a fresh room with a zero kit gets no stamp; a woken room gets one", async () => {
  const w = make();
  const a = sock("A");
  const r = running(w, [a], ["mission"]);
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), []);
  const b = sock("A");
  const r2 = running(w, [b], ["mission"], "MR2");
  r2.base = "snap"; r2.baseAt = 5;   // woken on a snapshot
  emitJoined(w.events, r2, 0, b);
  assert.deepEqual(stamped(r2), [{ k: "kit", seat: 0, ...KIT(0, 0) }]);
  emitJoined(w.events, r2, 0, b);   // now known zero: no second stamp
  assert.equal(stamped(r2).length, 1);
  await flush();
});

test("an owned maze on its close snap (base, no baseAt) is fresh; a later accepted snap keeps the marks", async () => {
  const w = make();
  const a = sock("A");
  const r = running(w, [a], ["mission"]);
  r.base = "ownSnap";                                  // steps-new-room: own.snap, no baseAt
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), []);
  r.base = "midSnap"; r.baseAt = 40;                   // moveBase: the same archive
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), []);
  await flush();
});

test("a wake (a new archive) forgets the known-zero seats", async () => {
  const w = make();
  const a = sock("A");
  const r = running(w, [a], ["mission"]);
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), []);
  r.cmds = new Map(); r.base = "snap"; r.baseAt = 5;   // RoomWake: a fresh archive on the snap
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), [{ k: "kit", seat: 0, ...KIT(0, 0) }]);
  await flush();
});

test("seat reuse: after a non-zero kit or a give, the next zero player gets a zero stamp", async () => {
  const w = make({ C: 500 });
  const a = sock("A");
  const r = running(w, [a, sock("X")], ["mission"]);
  w.kits.add("A", { type: "bombs", count: 1 });
  emitJoined(w.events, r, 0, a);                         // non-zero: stamped, mark cleared
  const b = sock("B");
  r.players[0] = b; b.room = r; b.idx = 0;               // B takes seat 0, zero kit
  emitJoined(w.events, r, 0, b);
  assert.deepEqual(stamped(r), [{ k: "kit", seat: 0, ...KIT(1, 0) },
                                { k: "kit", seat: 0, ...KIT(0, 0) }]);
  // a give on seat 1 clears its mark too
  const c = sock("C");
  r.players[1] = c; c.room = r; c.idx = 1;
  w.shop.onBuy(c, { item: "bombs", n: 1 });
  assert.deepEqual(stamped(r).at(-1), { k: "give", seat: 1, type: "bombs", count: 1 });
  const d = sock("D");
  r.players[1] = d; d.room = r; d.idx = 1;
  emitJoined(w.events, r, 1, d);
  assert.deepEqual(stamped(r).at(-1), { k: "kit", seat: 1, ...KIT(0, 0) });
  await flush();
});
