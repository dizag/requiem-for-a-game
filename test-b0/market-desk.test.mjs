// market-desk.test.mjs — Market T6: MarketDesk ({t:"marketIn"}, {t:"market"},
// {t:"swap"}) and MarketStays. Real HomeSquares / MazeRecords / MapKnowledge
// / PortalEntry on world.json (the market at its spot), real wallets and
// KitBook on a memory store, a real MissionBook / MissionCarry / MissionSweep
// (fake stamps and clock) and the real event bus; fake sockets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MarketDesk } = require("../server/market/market-desk.cjs");
const { MarketStays } = require("../server/market/market-stays.cjs");
const { PortalEntry } = require("../server/portal/portal-entry.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionSweep } = require("../server/mission/mission-sweep.cjs");
const { RelayEvents, emitJoined } = require("../server/events.cjs");
const { createWallets, feeOf } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const { MISSION_HAND_MS: HAND } = RelayNumbers;
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const { buildEconomy } = require("../server/compose/economy.cjs");
const WORLD = require("../src/config/world.json");
const { KEYS } = await import("../src/lang/index.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { fresh } = await import("../src/plugins/artifacts/pack.js");
const BG = (await import("../src/lang/bg.js")).default;

const HP = SHOP_NUMS.HERO_HP;
const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const last = (ws) => ws.sent.filter((m) => m.t === "market").at(-1);
const bombs = (n) => ({ pack: [{ type: "bombs", count: n, left: null, hp: null }], hp: HP, rescue: 0 });

function make({ points = {} } = {}) {
  let now = 1000;
  const clock = { now: () => now, setInterval: () => ({ unref() {} }), clearInterval() {},
                  setTimeout: () => 0, clearTimeout() {} };
  const store = openStore();
  const events = new RelayEvents();
  const onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const wallets = createWallets(store, () => () => {});
  wallets.load(points);
  for (const [pid, v] of Object.entries(points)) store.addPoints(pid, v, "seed");
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf: (sq) => feeOf(sq ? sq.fee : null),
                                   world: WORLD, notAttack: new Set(["transit", "enter", "own"]) });
  homes.load([]);
  homes.placeHome("A");
  const stamps = { stamp: () => null };
  const kits = new KitBook({ store, events, stamps, registry: new Map(), queries: {} });
  const book = new MissionBook({ store: { commit: async () => {} }, clock });
  book.load({});
  const carry = new MissionCarry({ book, stamps, wallets, homes, knowledge, registry: new Map(), events,
                                   maps: { mapOnlyOf: () => null }, send: () => {}, handMs: HAND, clock,
                                   rand: () => 0 });
  const sweep = new MissionSweep({ book, carry, clock, every: 1000 });
  const stays = new MarketStays();
  const desk = new MarketDesk({ homes, portal, kits, wallets, carry, stays, events, nums: SHOP_NUMS,
                                heldOf: () => 0 });
  const grid = homes.grid;
  const mk = grid.markets()[0];
  // the market's open sides (the spot (2,0) with one home placed: N and W)
  const open = Object.keys(WORLD.sides).filter((s) => grid.neighbour(mk.x, mk.y, s));
  const nbOf = (s) => grid.neighbour(mk.x, mk.y, s);
  // came from the neighbour on side s
  const enter = (ws, s = open[0]) => desk.onMarketIn(ws, { t: "marketIn", code: mk.code, from: nbOf(s).code, side: s });
  return { homes, knowledge, clock, store, events, wallets, kits, book, carry, sweep, stays, desk, portal, mk, open, nbOf, enter,
           at: (t) => { now = t; } };
}

test("marketIn from a square that is not that side's neighbour: refused, no stay", () => {
  const w = make({ points: { A: 2000 } });
  const ws = sock("A");
  const [s1, s2] = w.open;
  w.desk.onMarketIn(ws, { t: "marketIn", code: w.mk.code, from: w.nbOf(s2).code, side: s1 });
  assert.deepEqual(last(ws), { t: "market", refused: "refused.marketIn" });
  assert.equal(w.stays.codeOf("A"), null);
  // not a market at all
  w.desk.onMarketIn(ws, { t: "marketIn", code: w.nbOf(s1).code, from: w.mk.code, side: s1 });
  assert.equal(last(ws).refused, "refused.marketIn");
  assert.equal(w.stays.codeOf("A"), null);
});

test("marketIn: the state with all 4 exits (a closed side null), the package in hand stays", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  w.book.add({ id: "m1", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 600000,
               where: "hand", code: "Q", cell: null, hint: null, cid: "A", seat: 0, handUntil: 1000 + HAND });
  const ws = sock("A");
  w.enter(ws);
  assert.equal(w.stays.codeOf("A"), w.mk.code);
  const st = last(ws);
  assert.deepEqual(Object.keys(st.exits).sort(), ["E", "N", "S", "W"]);
  for (const s of Object.keys(WORLD.sides))
    assert.deepEqual(st.exits[s], w.open.includes(s) ? w.portal.toOf(w.nbOf(s), "A") : null, s);
  assert.deepEqual(st, { t: "market", code: w.mk.code, exits: st.exits, kit: bombs(3), points: 2000,
                         prices: { bombs: 1000, dash: 800, jump: 800, life: 1400, shield: 1600, speed: 1200 },
                         counts: { bombs: 3, dash: 1, jump: 1, life: 1, shield: 1, speed: 1 }, feePct: 10 });
  assert.equal(w.book.get("m1").handUntil, null);
  w.sweep.sweep(1000 + HAND * 2);
  assert.equal(w.book.get("m1").where, "hand");
});

test("swap bombs -> shield with 2000 points: 1240 left, the new kit", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 760 });
  assert.equal(w.wallets.points("A"), 1240);
  const kit = { pack: [{ type: "shield", count: 1, ...fresh(CATALOG, "shield") }], hp: HP, rescue: 0 };
  assert.deepEqual(w.kits.kitOf("A"), kit);
  const st = last(ws);
  assert.equal(st.refused, undefined);
  assert.equal(st.points, 1240);
  assert.deepEqual(st.kit, kit);
});

test("swap with a stale cost: refused.marketPrice, nothing moves", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 30 });
  assert.equal(last(ws).refused, "refused.marketPrice");
  assert.equal(w.wallets.points("A"), 2000);
  assert.deepEqual(w.kits.kitOf("A"), bombs(3));
  assert.equal(last(ws).points, 2000);
});

test("swap with 10 points: refused.marketFunds, nothing moves", () => {
  const w = make({ points: { A: 10 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 760 });
  assert.equal(last(ws).refused, "refused.marketFunds");
  assert.equal(w.wallets.points("A"), 10);
  assert.deepEqual(w.kits.kitOf("A"), bombs(3));
});

test("a double swap: the second is refused.marketGive, charged once", async () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  const m = { t: "swap", give: "bombs", take: "shield", cost: 760 };
  w.desk.onSwap(ws, m);
  w.desk.onSwap(ws, m);
  assert.equal(last(ws).refused, "refused.marketGive");
  assert.equal(w.wallets.points("A"), 1240);
  const ledger = (await w.store.getLedger("A")).filter((e) => e.why === "market");
  assert.deepEqual(ledger.map((e) => [e.delta, e.ref]), [[-760, "bombs>shield"]]);
});

test("swap without marketIn: refused.marketAway", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 760 });
  assert.equal(last(ws).refused, "refused.marketAway");
  assert.equal(w.wallets.points("A"), 2000);
  assert.deepEqual(w.kits.kitOf("A"), bombs(3));
});

// Market final fix I2: a player whose hero still has a live seat in a room
// cannot swap (the room's hero keeps the old kit: a bait + a pack report
// would copy artifacts), and a marketIn does not freeze the hand clock then
test("swap while a live seat holds the hero: refused.marketAway, nothing moves", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  w.kits.seatOf = (pid) => (pid === "A" ? { r: { code: "R1" }, seat: 0 } : null);
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 760 });
  assert.equal(last(ws).refused, "refused.marketAway");
  assert.equal(w.wallets.points("A"), 2000);
  assert.deepEqual(w.kits.kitOf("A"), bombs(3));
});

test("marketIn while a live seat holds the hero: the package in hand keeps its clock", () => {
  const w = make({ points: { A: 2000 } });
  w.book.add({ id: "m1", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 600000,
               where: "hand", code: "Q", cell: null, hint: null, cid: "A", seat: 0, handUntil: 1000 + HAND });
  w.kits.seatOf = (pid) => (pid === "A" ? { r: { code: "R1" }, seat: 0 } : null);
  w.enter(sock("A"));
  assert.equal(w.book.get("m1").handUntil, 1000 + HAND);
});

test("a join leaves the market: no stay, {t:market} answers code null", () => {
  const w = make({ points: { A: 2000 } });
  const ws = sock("A");
  w.enter(ws);
  w.desk.onMarket(ws);
  assert.equal(last(ws).code, w.mk.code);
  const r = { code: "R1", players: [ws], seatCid: ["A"] };
  emitJoined(w.events, r, 0, ws);
  assert.equal(w.stays.codeOf("A"), null);
  w.desk.onMarket(ws);
  assert.deepEqual(last(ws), { t: "market", code: null });
});

test("MarketStays: set, codeOf, drop", () => {
  const s = new MarketStays();
  assert.equal(s.codeOf("A"), null);
  s.set("A", "MK");
  assert.equal(s.codeOf("A"), "MK");
  s.drop("A");
  assert.equal(s.codeOf("A"), null);
});

test("buildEconomy builds MarketStays and MarketDesk", () => {
  const w = make();
  const out = buildEconomy({ registry: new Map(), queries: {}, outcomes: {}, events: new RelayEvents(),
                             timeline: {}, clock: w.clock, oPoll: 50, oAhead: 40, cmdMax: 1024,
                             sendX: () => {}, store: openStore(), wallets: w.wallets, homes: w.homes,
                             knowledge: w.knowledge, maps: {}, portal: w.portal });
  assert.ok(out.marketStays instanceof MarketStays);
  assert.ok(out.marketDesk instanceof MarketDesk);
  for (const k of ["marketListings", "missionSale", "courier", "courierSettle", "marketView"]) assert.ok(out[k], k);
  const st = out.marketDesk.stateOf("A", w.mk.code);
  assert.deepEqual(st.missions, []);
  assert.equal(st.carrying, null);
  assert.equal(st.courier.open, 0);
});

test("the market's refusal keys are in en and bg", () => {
  for (const k of ["refused.marketIn", "refused.marketAway", "refused.marketPrice", "refused.marketFunds",
                   "refused.marketItem", "refused.marketSame", "refused.marketGive", "refused.marketMax"]) {
    assert.ok(KEYS.includes(k), k);
    assert.ok(Object.hasOwn(BG, k), "bg " + k);
  }
});

// ---- final review fixes ----
test("final fix 2: a swap's answer carries ack swap; marketIn and the reload answer do not", () => {
  const w = make({ points: { A: 2000 } });
  w.kits.save("A", bombs(3));
  const ws = sock("A");
  w.enter(ws);
  assert.equal(last(ws).ack, undefined);
  w.desk.onSwap(ws, { t: "swap", give: "bombs", take: "shield", cost: 760 });
  assert.equal(last(ws).ack, "swap");
  w.desk.onMarket(ws);
  assert.equal(last(ws).ack, undefined);
});

// final fix 3: a full economy; tellCid collects what each cid is told
function econ() {
  const w = make();
  const events = new RelayEvents();
  const told = [];
  events.on("tellCid", (cid, msg) => told.push([cid, msg]));
  const store = openStore();
  const out = buildEconomy({ registry: new Map(), queries: {}, outcomes: {}, events,
                             timeline: {}, clock: w.clock, oPoll: 50, oAhead: 40, cmdMax: 1024,
                             sendX: () => {}, store, wallets: w.wallets, homes: w.homes,
                             knowledge: w.knowledge, maps: {}, portal: w.portal });
  out.missionBook.load({});
  const courierAt = (code, poster) => out.missionBook.add({ id: "c1", from: { x: w.mk.x, y: w.mk.y }, dest: { x: 0, y: 0 }, dist: 2,
    reward: 77, until: 5000, where: "market", code, cell: null, hint: null, cid: null, seat: null, handUntil: null,
    poster, cargo: { type: "bombs", count: 1 } });
  const marketsTo = (cid) => told.filter(([c, m]) => c === cid && m.t === "market").map(([, m]) => m);
  return { w, out, told, courierAt, marketsTo };
}

test("final fix 3: a courier ending at the market pushes the players there", () => {
  const e = econ();
  e.out.marketStays.set("X", e.w.mk.code);
  e.courierAt(e.w.mk.code, "P");
  e.told.length = 0;
  e.out.missionBook.end("c1", "expired");
  const got = e.marketsTo("X");
  assert.equal(got.length, 1);
  assert.equal(got[0].code, e.w.mk.code);
  assert.deepEqual(got[0].missions, []);
});

test("final fix 3: the poster at a market gets one fresh state after the refund", () => {
  const e = econ();
  e.out.marketStays.set("P", e.w.mk.code);
  e.courierAt(e.w.mk.code, "P");
  e.told.length = 0;
  e.out.missionBook.end("c1", "expired");
  const got = e.marketsTo("P");
  assert.equal(got.length, 1, "deduped: the market and the poster's market are one");
  assert.equal(got[0].points, 77, "the refund is in the state");
  assert.deepEqual(got[0].kit.pack.map((s) => [s.type, s.count]), [["bombs", 1]]);
});

test("final fix 3: a courier that ends in a hand pushes only the poster's market", () => {
  const e = econ();
  e.out.marketStays.set("P", e.w.mk.code);
  e.out.marketStays.set("X", "ELSEWHERE");
  e.courierAt(e.w.mk.code, "P");
  e.out.missionBook.set("c1", { where: "hand", cid: "T", code: "ROOM" });
  e.told.length = 0;
  e.out.missionBook.end("c1", "expired");
  assert.equal(e.marketsTo("P").length, 1);
  assert.equal(e.marketsTo("X").length, 0);
});
