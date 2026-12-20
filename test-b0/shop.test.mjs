// shop.test.mjs — economy Task 9: KitBook (the paid kits on the relay) and
// Shop ({t:"shop"}, {t:"buy"}). Real RoomStamps, RoomTimeline, SeatQueries,
// RoomRegistry, RelayEvents and wallets on a memory store; a fake clock and
// fake sockets. The kit stamp on "joined" is fed by the real event.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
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
const { PlayerMove } = require("../server/identity/player-move.cjs");
const { buildEconomy } = require("../server/compose/economy.cjs");
// artifacts T1: the bomb's shop price (480) and cap (10) are the artifacts catalog's
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
// artifacts T10: a kit is {pack, hp, rescue}; the ware "bombs" goes into the pack
const BOMB_MAX = CATALOG.types.bombs.max, BOMB_PRICE = CATALOG.types.bombs.shopPrice;
const KIT = (bombs, rescue, hp = SHOP_NUMS.HERO_HP) => ({
  pack: bombs ? [{ type: "bombs", count: bombs, left: null, hp: null }] : [], hp, rescue });
const addKit = (w, pid, bombs, rescue) => {
  if (bombs) w.kits.add(pid, { type: "bombs", count: bombs });
  if (rescue) w.kits.add(pid, { rescue });
};
const { KEYS } = await import("../src/lang/index.js");

const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout() {} };
const xs = (ws) => ws.sent.filter((m) => m.t === "X");
const last = (ws) => ws.sent.filter((m) => m.t === "shop").at(-1);
const flush = () => new Promise((res) => setImmediate(res));

function make({ points = {} } = {}) {
  const store = openStore();
  const events = new RelayEvents();
  const registry = new RoomRegistry({ endedMs: 0, clock });
  const queries = new SeatQueries();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const stamps = new RoomStamps({ timeline, clock, queries, sendX });
  const wallets = createWallets(store, () => () => {});
  wallets.load(points);
  // the store's balances as the wallets' (a refused store move is logged, never thrown)
  for (const [pid, v] of Object.entries(points)) store.addPoints(pid, v, "seed");
  const kits = new KitBook({ store, events, stamps, registry, queries });
  const shop = new Shop({ kits, wallets, stamps, nums: SHOP_NUMS });
  return { store, events, registry, queries, stamps, wallets, kits, shop };
}
// a running room in the registry; players' sockets seated (null = a hole)
const running = (w, players, code = "SH1") => {
  const r = { code, N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5, started: true,
              hot: true, cmds: new Map(), free: new Set(), arch: new Map(), watch: [],
              seatCid: players.map((p) => (p ? p.cid : null)), plugins: ["mission"] };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } else r.free.add(i); });
  w.registry.set(code, r);
  return r;
};
const stamped = (r) => [...r.cmds.values()].flat().map(([, c]) => c);

test("buy a bomb outside a maze: charged 480, kit +1, no stamp", async () => {
  const w = make({ points: { A: 490 } });
  const ws = sock("A");
  w.shop.onBuy(ws, { t: "buy", item: "bombs", n: 1 });
  assert.equal(w.wallets.points("A"), 10);
  assert.deepEqual(w.kits.kitOf("A"), KIT(1, 0));
  assert.deepEqual(xs(ws), []);
  assert.deepEqual(last(ws), { t: "shop", points: 10, kit: KIT(1, 0),
                               prices: { bombs: 480, rescue: 4000 }, max: { bombs: 10, rescue: 1 } });
  await flush();
  assert.deepEqual(await w.store.loadKits(), { A: KIT(1, 0) });
  assert.deepEqual((await w.store.getLedger("A")).filter((e) => e.why === "shop").map((e) => [e.delta, e.why, e.ref]), [[-480, "shop", "bombs"]]);
});

test("an old page's \"bomb\" is the ware \"bombs\" (one alias map)", () => {
  const w = make({ points: { A: 490 } });
  const ws = sock("A");
  w.shop.onBuy(ws, { t: "buy", item: "bomb", n: 1 });
  assert.equal(last(ws).refused, undefined);
  assert.equal(w.wallets.points("A"), 490 - BOMB_PRICE);
  assert.deepEqual(w.kits.kitOf("A"), KIT(1, 0));
  // an unknown name and a prototype key stay refused
  for (const item of ["bombz", "__proto__", "constructor"]) {
    w.shop.onBuy(ws, { item, n: 1 });
    assert.equal(last(ws).refused, "refused.shopItem", item);
  }
});

test("onShop answers the shop state", () => {
  const w = make({ points: { A: 30 } });
  const ws = sock("A");
  w.shop.onShop(ws);
  assert.deepEqual(last(ws), { t: "shop", points: 30, kit: KIT(0, 0),
                               prices: { bombs: 480, rescue: 4000 }, max: { bombs: 10, rescue: 1 } });
  const anon = sock(undefined);
  w.shop.onShop(anon);
  w.shop.onBuy(anon, { item: "bombs", n: 1 });
  assert.deepEqual(anon.sent, []);
});

test("buy over the bombs max refused before charge", () => {
  const w = make({ points: { A: 10000 } });
  const ws = sock("A");
  const max = BOMB_MAX;
  w.shop.onBuy(ws, { item: "bombs", n: max - 1 });
  w.shop.onBuy(ws, { item: "bombs", n: 2 });
  assert.equal(last(ws).refused, "refused.shopMax");
  assert.equal(w.wallets.points("A"), 10000 - (max - 1) * BOMB_PRICE);
  assert.deepEqual(w.kits.kitOf("A"), KIT(max - 1, 0));
});

test("rescue over rescueMax refused", () => {
  const w = make({ points: { A: 1000 } });
  const ws = sock("A");
  w.shop.onBuy(ws, { item: "rescue", n: 2 });
  assert.equal(last(ws).refused, "refused.shopMax");
  assert.equal(w.wallets.points("A"), 1000);
  assert.equal(w.kits.kitOf("A"), null);
});

test("no funds refused, points unchanged", () => {
  const w = make({ points: { A: 199 } });
  const ws = sock("A");
  w.shop.onBuy(ws, { item: "rescue", n: 1 });
  assert.equal(last(ws).refused, "refused.shopFunds");
  assert.equal(w.wallets.points("A"), 199);
  assert.equal(w.kits.kitOf("A"), null);
});

test("n of 0, -1, 1.5, '2' refused as shopItem", () => {
  const w = make({ points: { A: 1000 } });
  const ws = sock("A");
  for (const n of [0, -1, 1.5, "2", 10, undefined, null])
    w.shop.onBuy(ws, { item: "bombs", n });
  for (const item of ["sword", "__proto__", "toString", undefined, 5])
    w.shop.onBuy(ws, { item, n: 1 });
  const shops = ws.sent.filter((m) => m.t === "shop");
  assert.equal(shops.length, 12);
  for (const m of shops) assert.equal(m.refused, "refused.shopItem");
  assert.equal(w.wallets.points("A"), 1000);
  assert.equal(w.kits.kitOf("A"), null);
});

test("buy in a maze stamps give on the buyer's seat", () => {
  const w = make({ points: { B: 5000 } });
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  w.shop.onBuy(b, { item: "rescue", n: 1 });
  assert.deepEqual(stamped(r), [{ k: "give", seat: 1, rescue: 1 }]);
  assert.deepEqual(xs(a).map((m) => [m.seat, m.c]), [[1, { k: "give", seat: 1, rescue: 1 }]]);
  assert.equal(w.wallets.points("B"), 1000);
  assert.deepEqual(w.kits.kitOf("B"), KIT(0, 1));
  assert.deepEqual(w.kits.seatOf("B"), { r, seat: 1 });
  assert.equal(w.kits.seatOf("Z"), null);
});

test("seat leaves at the same moment: stamp null, charged once, item kept in the kit", () => {
  const w = make({ points: { B: 5000 } });
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  // the seat is found live, then it leaves before the stamp lands
  const realStamp = w.stamps.stamp.bind(w.stamps);
  const results = [];
  w.stamps.stamp = (rr, seat, c) => {
    b.readyState = 3;
    const at = realStamp(rr, seat, c);
    results.push(at);
    return at;
  };
  w.shop.onBuy(b, { item: "bombs", n: 1 });
  assert.deepEqual(results, [null]);
  assert.deepEqual(stamped(r), []);
  assert.equal(w.wallets.points("B"), 4520);
  assert.deepEqual(w.kits.kitOf("B"), KIT(1, 0));
  // the next join's kit stamp gives it
  w.stamps.stamp = realStamp;
  b.readyState = 1;
  emitJoined(w.events, r, 1, b);
  assert.deepEqual(stamped(r), [{ k: "kit", seat: 1, ...KIT(1, 0) }]);
  assert.equal(w.wallets.points("B"), 4520);
});

test("capped report keeps the kit, no refund", async () => {
  const w = make({ points: { A: 1000 } });
  const a = sock("A");
  const r = running(w, [a]);
  addKit(w, "A", 3, 1);
  // pre-flight F19: the cut stays in the kit (the next kit stamp gives it)
  w.events.emit("report", { r, tick: 40, e: { k: "capped", seat: 0, item: "bombs", ref: "bomb", n: 2 } });
  w.events.emit("report", { r, tick: 41, e: { k: "capped", seat: 0, item: "rescue", ref: "rescue", n: 1 } });
  assert.deepEqual(w.kits.kitOf("A"), KIT(3, 1));
  assert.equal(w.wallets.points("A"), 1000);
  await flush();
  assert.deepEqual((await w.store.getLedger("A")).filter((e) => e.why === "shop"), []);
  assert.deepEqual(await w.store.loadKits(), { A: KIT(3, 1) });
});

test("spent report lowers the rescue; a spent artifact waits for the pack report", () => {
  const w = make();
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  addKit(w, "B", 2, 1);
  // artifacts T10: the pack is the world's, set by the next {k:"pack"}
  w.events.emit("report", { r, tick: 7, e: { k: "spent", seat: 1, item: "bombs", ref: "bombs" } });
  assert.deepEqual(w.kits.kitOf("B"), KIT(2, 1));
  w.events.emit("report", { r, tick: 8, e: { k: "spent", seat: 1, item: "rescue", ref: "rescue" } });
  assert.deepEqual(w.kits.kitOf("B"), KIT(2, 0));
  // a seat away: its last identity (r.seatCid) still reports
  b.readyState = 3;
  w.events.emit("report", { r, tick: 9, e: { k: "pack", seat: 1, pack: [], hp: SHOP_NUMS.HERO_HP } });
  assert.equal(w.kits.kitOf("B"), null);
  // nothing left, another kind, an unknown item: no change, no throw
  w.events.emit("report", { r, tick: 10, e: { k: "spent", seat: 1, item: "rescue", ref: "rescue" } });
  w.events.emit("report", { r, tick: 11, e: { k: "pkgTaken", seat: 0 } });
  w.events.emit("report", { r, tick: 12, e: { k: "spent", seat: 0, item: "sword" } });
  assert.equal(w.kits.kitOf("A"), null);
  assert.equal(w.kits.kitOf("B"), null);
});

test("join stamps kit absolute, zero too", () => {
  const w = make();
  const a = sock("A"), b = sock("B");
  const r = running(w, [a, b]);
  r.base = "snap"; r.baseAt = 5;   // ruling 1b: a room woken on a snapshot (its heroes may be stale)
  addKit(w, "B", 2, 1);
  emitJoined(w.events, r, 0, a);
  emitJoined(w.events, r, 1, b);
  assert.deepEqual(stamped(r), [{ k: "kit", seat: 0, ...KIT(0, 0) },
                                { k: "kit", seat: 1, ...KIT(2, 1) }]);
  assert.equal(xs(a).length, 2);
});

test("load: the stored kits; an empty one is none", () => {
  const w = make();
  w.kits.load({ A: KIT(1, 0), B: KIT(0, 0), C: { bombs: 1, rescue: 0 } });
  assert.deepEqual(w.kits.kitOf("C"), KIT(1, 0));   // artifacts T10: an old kit upgraded
  assert.deepEqual(w.kits.kitOf("A"), KIT(1, 0));
  assert.equal(w.kits.kitOf("B"), null);
});

test("a guest's kit moves to the account at login (PlayerMove with KitBook)", async () => {
  const w = make();
  addKit(w, "g-a", 2, 1);
  addKit(w, "u1", BOMB_MAX - 1, 0);   // the sum is capped at the max
  const mover = new PlayerMove({ grid: { moveOwner: () => [] }, records: { moveOwner: () => [] },
                                 knowledge: { moveList: () => [] }, wallets: w.wallets,
                                 homes: { homeSq: () => null }, vacancy: { forget() {} }, store: w.store,
                                 rooms: w.registry, clients: () => [], onStoreErr: () => () => {},
                                 tagOf: (x) => x, kits: w.kits, nums: SHOP_NUMS });
  await mover.move("g-a", "u1");
  assert.equal(w.kits.kitOf("g-a"), null);
  // the two kits are summed: hp 5 + 5, capped at HERO_HP_MAX (10)
  const hp = Math.min(2 * SHOP_NUMS.HERO_HP, SHOP_NUMS.HERO_HP_MAX);
  assert.deepEqual(w.kits.kitOf("u1"), KIT(BOMB_MAX, 1, hp));
  await flush();
  const saved = await w.store.loadKits();
  assert.deepEqual(saved.u1, KIT(BOMB_MAX, 1, hp));
  assert.equal(saved["g-a"], undefined);
});

test("buildEconomy builds KitBook and Shop beside the stamps", () => {
  const store = openStore();
  const out = buildEconomy({ registry: new RoomRegistry({ endedMs: 1, clock }), queries: new SeatQueries(),
                             outcomes: {}, events: new RelayEvents(), timeline: new RoomTimeline({
                               logMax: 10, staleMs: 3000, tickMs: 50, margin: 5 }),
                             clock, oPoll: 50, oAhead: 40, cmdMax: 1024, sendX: () => {},
                             store, wallets: createWallets(store, () => () => {}) });
  assert.ok(out.kits instanceof KitBook);
  assert.ok(out.shop instanceof Shop);
  assert.equal(out.kits.stamps, out.roomStamps);
});

test("the shop's refusal keys are in en", () => {
  for (const k of ["refused.shopItem", "refused.shopMax", "refused.shopFunds"]) assert.ok(KEYS.includes(k), k);
});

// Market T1: a price alone does not make a ware; only shop:true types do
test("only shop:true types are wares", async () => {
  const { ITEMS, itemOf } = require("../server/mission/shop-items.cjs");
  assert.deepEqual(Object.keys(ITEMS).sort(), ["bombs", "rescue"]);
  assert.equal(itemOf("shield"), null);
  assert.equal(CATALOG.types.shield.price, 1600);
});
