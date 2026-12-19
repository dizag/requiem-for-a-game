// relay-pack.test.mjs — artifacts plan Task 10 (spec §6.9): the relay keeps
// each player's backpack. checkPack (the world's cleanPack on the relay's
// numbers), an agreed {k:"pack"} report sets the kit's pack and hp, a
// dissent leaves it, the shop sells the catalog's priced types into the
// pack, and the kit stamp on join carries pack and hp. Real KitBook, Shop,
// MissionReports, Outcomes, RoomStamps, RoomTimeline, SeatQueries,
// RoomRegistry, RelayEvents and wallets on a memory store; a fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { checkPack } = require("../server/mission/pack-check.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { Shop } = require("../server/mission/shop.cjs");
const { MissionReports } = require("../server/mission/mission-reports.cjs");
const { Outcomes } = require("../server/rooms/outcomes.cjs");
const { RoomStamps } = require("../server/mission/room-stamps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RelayEvents, emitJoined } = require("../server/events.cjs");
const { sendX } = require("../server/protocol/wire.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");

const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1, topAt: 100000 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const clock = { now: () => 100000, setTimeout: () => 0, clearTimeout() {} };
const flush = () => new Promise((res) => setImmediate(res));
const last = (ws) => ws.sent.filter((m) => m.t === "shop").at(-1);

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
  const outcomes = new Outcomes({
    registry, timeline, clock, queries, snapJudge: { noteH: () => {} },
    records: { ownedRec: () => null }, conquests: {}, killRoom: () => {},
    oWait: 2000, oLag: 10, oAhead: 40, oPoll: 200, cmdMax: 1024,
  });
  const reports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                       oPoll: 200, oAhead: 40, cmdMax: 1024 });
  return { store, events, registry, kits, shop, reports };
}
// a running mission room; every seat's frontier at tick 22
const running = (w, players, code = "RP1") => {
  const r = { code, N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5, started: true,
              hot: true, rules: "ab", top: new Map(), cmds: new Map(), free: new Set(), arch: new Map(),
              watch: [], seatCid: players.map((p) => p.cid), plugins: ["artifacts", "mission"] };
  players.forEach((p, i) => { p.room = r; p.idx = i; p.__idx = i; r.top.set(i, 22); });
  w.registry.set(code, r);
  return r;
};
const stamped = (r) => [...r.cmds.values()].flat().map(([, c]) => c);
const K = (tick, e) => ({ t: "K", tick, r: e, h: 7 });
const BUF = { length: 40 };
const bombs = (count) => ({ type: "bombs", count, left: null, hp: null });

test("pack check strips and clamps", () => {
  const out = checkPack(CATALOG, [
    { type: "bombs", count: 99 },                 // over the row's max: 10
    { type: "nope", count: 1 },                   // an unknown type: dropped
    { type: "bombs", count: 2 },                  // a second slot of a type: dropped
    { type: "shield", count: 1, hp: 999, left: -4 },  // hp to the full piece, left to full
    { type: "speed", count: 0 },                  // no count: dropped
    "junk", null,
  ], 99);
  assert.equal(out.hp, SHOP_NUMS.HERO_HP_MAX);
  assert.deepEqual(out.pack.map((s) => [s.type, s.count]), [["bombs", 10], ["shield", 1]]);
  assert.equal(out.pack[1].hp, CATALOG.types.shield.hp);
  assert.equal(out.pack[1].left, CATALOG.types.shield.durTicks);
  assert.equal(checkPack(CATALOG, "x", 0).hp, 1);
  assert.equal(checkPack(CATALOG, [], 2.5).hp, SHOP_NUMS.HERO_HP);
  assert.deepEqual(checkPack(CATALOG, null, 3), { pack: [], hp: 3 });
});

test("agreed pack report sets kit", async () => {
  const w = make();
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  w.kits.load({ A: { pack: [bombs(1)], hp: 5, rescue: 1 } });
  const e = { k: "pack", seat: 0, pack: [{ type: "bombs", count: 4 }, { type: "jump", count: 1 }], hp: 3 };
  w.reports.onReport(a, K(20, e), BUF);
  w.reports.onReport(b, K(20, e), BUF);
  assert.deepEqual(w.kits.kitOf("A"), { pack: [bombs(4), { type: "jump", count: 1, left: null, hp: null }],
                                       hp: 3, rescue: 1 });
  // a death: pack [] is just a pack report
  const dead = { k: "pack", seat: 0, pack: [], hp: 5 };
  w.reports.onReport(a, K(21, dead), BUF);
  w.reports.onReport(b, K(21, dead), BUF);
  assert.deepEqual(w.kits.kitOf("A"), { pack: [], hp: 5, rescue: 1 });
  await flush();
  assert.deepEqual((await w.store.loadKits()).A, { pack: [], hp: 5, rescue: 1 });
  assert.ok(r.kDone.size >= 2);
});

test("dissent leaves kit", () => {
  const w = make();
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  w.kits.load({ A: { pack: [bombs(2)], hp: 5, rescue: 0 } });
  w.reports.onReport(a, K(20, { k: "pack", seat: 0, pack: [{ type: "bombs", count: 9 }], hp: 5 }), BUF);
  w.reports.onReport(b, K(20, { k: "pack", seat: 0, pack: [{ type: "bombs", count: 1 }], hp: 5 }), BUF);
  assert.deepEqual(w.kits.kitOf("A"), { pack: [bombs(2)], hp: 5, rescue: 0 });
  assert.ok(r.log.some((l) => l.t === "K-DROP"));
});

test("shop sells priced types only", () => {
  const w = make({ A: 500 });
  const ws = sock("A");
  w.shop.onBuy(ws, { t: "buy", item: "jump", n: 1 });
  assert.equal(last(ws).refused, "refused.shopItem");
  assert.equal(w.kits.kitOf("A"), null);
  w.shop.onBuy(ws, { t: "buy", item: "bombs", n: 1 });
  assert.equal(last(ws).refused, undefined);
  // the state names every ware the catalog prices, plus rescue
  assert.deepEqual(last(ws).prices, { bombs: CATALOG.types.bombs.shopPrice, rescue: SHOP_NUMS.SHOP_RESCUE_PRICE });
  assert.deepEqual(last(ws).max, { bombs: CATALOG.types.bombs.max, rescue: SHOP_NUMS.SHOP_RESCUE_MAX });
  assert.equal(last(ws).points, 500 - CATALOG.types.bombs.shopPrice);
  // the cap is the row's max
  w.kits.add("A", { type: "bombs", count: CATALOG.types.bombs.max - 1 });
  w.shop.onBuy(ws, { t: "buy", item: "bombs", n: 1 });
  assert.equal(last(ws).refused, "refused.shopMax");
});

test("shop bomb goes to pack", async () => {
  const w = make({ A: 5000 });
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  w.shop.onBuy(a, { t: "buy", item: "bombs", n: 2 });
  assert.deepEqual(w.kits.kitOf("A"), { pack: [bombs(2)], hp: SHOP_NUMS.HERO_HP, rescue: 0 });
  assert.deepEqual(last(a).kit, { pack: [bombs(2)], hp: SHOP_NUMS.HERO_HP, rescue: 0 });
  assert.deepEqual(stamped(r), [{ k: "give", seat: 0, type: "bombs", count: 2 }]);
  w.shop.onBuy(a, { t: "buy", item: "rescue", n: 1 });
  assert.deepEqual(stamped(r).at(-1), { k: "give", seat: 0, rescue: 1 });
  await flush();
  assert.deepEqual((await w.store.loadKits()).A, { pack: [bombs(2)], hp: SHOP_NUMS.HERO_HP, rescue: 1 });
});

test("kit stamp on join carries pack and hp", () => {
  const w = make();
  const a = sock("A");
  const r = running(w, [a]);
  w.kits.load({ A: { pack: [{ type: "bombs", count: 2 }], hp: 4, rescue: 1 } });
  emitJoined(w.events, r, 0, a);
  assert.deepEqual(stamped(r), [{ k: "kit", seat: 0, pack: [bombs(2)], hp: 4, rescue: 1 }]);
  // a player with no kit in a fresh round: known zero, no stamp
  const b = sock("B");
  const r2 = running(w, [b], "RP2");
  emitJoined(w.events, r2, 0, b);
  assert.deepEqual(stamped(r2), []);
  // in a woken round (its hero may hold a stale pack): the zero kit, absolutely
  const c = sock("C");
  const r3 = running(w, [c], "RP3");
  r3.baseAt = 0;
  emitJoined(w.events, r3, 0, c);
  assert.deepEqual(stamped(r3), [{ k: "kit", seat: 0, pack: [], hp: SHOP_NUMS.HERO_HP, rescue: 0 }]);
});

// fix round 1, item 1: only a mission room's hero is the book's
test("non-mission room pack report leaves kit", () => {
  const w = make();
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b], "RP4");
  r.plugins = ["artifacts"];                      // a record-upgraded custom set: no mission
  w.kits.load({ A: { pack: [bombs(5)], hp: 5, rescue: 0 } });
  const e = { k: "pack", seat: 0, pack: [{ type: "bombs", count: 1 }], hp: 4 };
  w.reports.onReport(a, K(20, e), BUF);
  w.reports.onReport(b, K(20, e), BUF);
  assert.ok(r.kDone.size >= 1, "the report was agreed");
  assert.deepEqual(w.kits.kitOf("A"), { pack: [bombs(5)], hp: 5, rescue: 0 });
});

// fix round 1, item 2: a seat that changed hands takes no report of a tick
// before its new player's join (the old hero's pack is not the new player's)
const reseat = (w, r, seat, ws) => {
  r.players[seat] = ws; ws.room = r; ws.idx = seat; ws.__idx = seat;
  r.seatCid[seat] = ws.cid;
  emitJoined(w.events, r, seat, ws);
};
const agree = (w, socks, tick, e) => { for (const s of socks) w.reports.onReport(s, K(tick, e), BUF); };

test("reseat drops the old player's pack report", () => {
  for (const [cid, kit] of [["C", { pack: [bombs(1)], hp: 5, rescue: 0 }], ["D", null]]) {
    const w = make();
    const a = sock("A"), b = sock("B"), c = sock(cid);
    const r = running(w, [a, b], "RS-" + cid);
    r.maxT = 0;                                   // a stamp lands at maxT + 25 here
    r.top.set(0, 30); r.top.set(1, 30);          // within oLag of both reports: they are agreed
    w.kits.load({ A: { pack: [bombs(5)], hp: 5, rescue: 0 }, ...(kit ? { [cid]: kit } : {}) });
    reseat(w, r, 0, c);                           // seat 0: A -> cid, from tick 25
    const since = 25;
    assert.ok(r.log.some((l) => l.t === "RS" && l.tk === since) || !kit, "the kit stamp lands at 25");
    const before = kit ? kit : null;
    // the old hero's report (tick before the join), agreed after it: dropped
    agree(w, [c, b], since - 2, { k: "pack", seat: 0, pack: [{ type: "bombs", count: 7 }], hp: 5 });
    assert.ok(!r.log.some((l) => l.t === "K-DROP"), "the report itself was agreed");
    assert.deepEqual(w.kits.kitOf(cid), before && { ...before, pack: before.pack.map((s) => bombs(s.count)) }, cid);
    assert.deepEqual(w.kits.kitOf("A"), { pack: [bombs(5)], hp: 5, rescue: 0 }, "nor is it A's");
    // the new hero's report: applies to the new player
    agree(w, [c, b], since + 2, { k: "pack", seat: 0, pack: [{ type: "bombs", count: 2 }], hp: 4 });
    assert.ok(!r.log.some((l) => l.t === "K-DROP"));
    assert.deepEqual(w.kits.kitOf(cid), { pack: [bombs(2)], hp: 4, rescue: 0 }, cid);
  }
});
