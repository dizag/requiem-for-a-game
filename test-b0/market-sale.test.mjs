// market-sale.test.mjs — Market part 2 T2: MissionSale (sell / unsell / buy a
// carried mission at a market), MarketListings, MarketStays.cidsAt. Set up
// as market-desk.test.mjs: real homes / wallets / KitBook / book / carry /
// stays / desk, fake sockets; the desk's tell collects what it sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MarketDesk } = require("../server/market/market-desk.cjs");
const { MarketStays } = require("../server/market/market-stays.cjs");
const { MarketListings } = require("../server/market/market-listings.cjs");
const { MissionSale } = require("../server/market/mission-sale.cjs");
const { PortalEntry } = require("../server/portal/portal-entry.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { RelayEvents, emitJoined } = require("../server/events.cjs");
const { createWallets, feeOf } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const WORLD = require("../src/config/world.json");

const sock = (cid) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const lastOf = (ws, t) => ws.sent.filter((m) => m.t === t).at(-1);

function make({ points = {}, held = {} } = {}) {
  const now = 1000;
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
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const wallets = createWallets(store, () => () => {});
  const spent = [];
  const realAdd = wallets.add;
  wallets.add = (pid, d, why, ref) => { spent.push([pid, d, why, ref]); return realAdd(pid, d, why, ref); };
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
  const windows = [];
  const carry = new MissionCarry({ book, stamps, wallets, homes, knowledge, registry: new Map(), events,
                                   maps: { mapOnlyOf: () => null }, send: (cid, m) => windows.push([cid, m]),
                                   handMs: RelayNumbers.MISSION_HAND_MS, clock, rand: () => 0 });
  const stays = new MarketStays();
  const socks = new Map();
  const tell = (cid, msg) => (socks.get(cid) || []).forEach((ws) => ws.send(JSON.stringify(msg)));
  const desk = new MarketDesk({ homes, portal, kits, wallets, carry, stays, events, nums: SHOP_NUMS,
                                heldOf: (cid) => held[cid] || 0, tell });
  const listings = new MarketListings();
  const sale = new MissionSale({ book, carry, listings, stays, wallets, desk, knowledge, homes,
                                 nums: SHOP_NUMS, events });
  const grid = homes.grid;
  const mk = grid.markets()[0];
  const open = Object.keys(WORLD.sides).filter((s) => grid.neighbour(mk.x, mk.y, s));
  const person = (cid, { at = true } = {}) => {
    const ws = sock(cid);
    socks.set(cid, [ws]);
    if (at) desk.onMarketIn(ws, { t: "marketIn", code: mk.code, from: grid.neighbour(mk.x, mk.y, open[0]).code, side: open[0] });
    return ws;
  };
  const mission = (id, cid, until = 600000) =>
    book.add({ id, from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until,
               where: "hand", code: "Q", cell: null, hint: null, cid, seat: 0, handUntil: null });
  // a maze of owner `cid` -> its square {x, y}
  const maze = (cid) => {
    const sq = homes.placeHome(cid);
    records.putRec({ code: sq.code, cid, label: cid, x: sq.x, y: sq.y, rules: "r", plugins: [] });
    return { x: sq.x, y: sq.y };
  };
  return { spent, events, wallets, book, stays, desk, listings, sale, mk, person, mission, windows, kits, homes, maze,
           grid, open, socks };
}

test("cidsAt lists who stands at a market", () => {
  const s = new MarketStays();
  s.set("A", "C3"); s.set("B", "C3"); s.set("C", "D4");
  assert.deepEqual(s.cidsAt("C3").sort(), ["A", "B"]);
  assert.deepEqual(s.cidsAt("Z9"), []);
});

test("a sale moves the package and the points, fee off the seller", () => {
  const w = make({ points: { S: 50, B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  const before = w.book.get("M");
  w.sale.onSell(seller, { price: 101 });
  assert.equal(lastOf(buyer, "market").code, w.mk.code);
  w.sale.onBuy(buyer, { id: "M", price: 101 });
  assert.equal(w.book.get("M").cid, "B");
  assert.equal(w.wallets.points("B"), 500 - 101);
  assert.equal(w.wallets.points("S"), 50 + 101 - 11);
  assert.equal(w.windows.at(-1)[0], "B");
  assert.equal(w.windows.at(-1)[1].dest.x, before.dest.x);
  assert.equal(lastOf(seller, "mission").gone, true);
  assert.equal(w.book.get("M").until, before.until);
  assert.equal(w.book.get("M").reward, before.reward);
  assert.equal(w.listings.get("M"), null);
});

test("the fee follows the seller's held mazes, not the buyer's", () => {
  const w = make({ points: { S: 0, B: 500 }, held: { S: 3, B: 0 } });   // seller: feePct 10 - 3*1 = 7 (nums step)
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 101 });
  w.sale.onBuy(buyer, { id: "M", price: 101 });
  assert.equal(w.desk.stateOf("S", w.mk.code).feePct, 7);
  assert.equal(w.wallets.points("S"), 101 - Math.ceil((101 * 7) / 100));
  assert.deepEqual(w.spent.filter(([, , why]) => why.startsWith("mission")),
    [["B", -101, "missionBuy", "M"], ["S", 101 - 8, "missionSale", "M"]]);
});

test("a null message is refused, not thrown", () => {
  const w = make({ points: { S: 0 } });
  const seller = w.person("S");
  w.sale.onSell(seller, null);
  assert.equal(lastOf(seller, "market").refused, "refused.missionNoPack");
  w.sale.onBuy(seller, null);
  assert.equal(lastOf(seller, "market").refused, "refused.missionGone");
});

test("double buy: the second gets refused.missionGone, points moved once", () => {
  const w = make({ points: { S: 0, B: 500, C: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), b = w.person("B"), c = w.person("C");
  w.sale.onSell(seller, { price: 100 });
  w.sale.onBuy(b, { id: "M", price: 100 });
  w.sale.onBuy(c, { id: "M", price: 100 });
  assert.equal(lastOf(c, "market").refused, "refused.missionGone");
  assert.equal(w.wallets.points("C"), 500);
  assert.equal(w.wallets.points("B"), 400);
  assert.equal(w.wallets.points("S"), 90);
});

test("the seller leaves (joined): the listing is gone, buying it is refused.missionGone", () => {
  const w = make({ points: { B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 100 });
  emitJoined(w.events, null, 0, seller);
  assert.equal(w.listings.get("M"), null);
  w.sale.onBuy(buyer, { id: "M", price: 100 });
  assert.equal(lastOf(buyer, "market").refused, "refused.missionGone");
});

test("the seller's market socket closes: the listing is gone, the parcel stays in hand, others see the row go", () => {
  const w = make({ points: { B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 100 });
  buyer.sent.length = 0;
  w.events.emit("socketClosed", seller);
  assert.equal(w.listings.get("M"), null);
  assert.equal(w.book.get("M").where, "hand");
  assert.equal(w.book.get("M").cid, "S");
  assert.equal(w.stays.codeOf("S"), w.mk.code);   // the stay stays: a reload reopens the market page
  assert.equal(lastOf(buyer, "market").code, w.mk.code);
  assert.equal(lastOf(buyer, "market").listings?.length ?? 0, 0);
  w.sale.onBuy(buyer, { id: "M", price: 100 });
  assert.equal(lastOf(buyer, "market").refused, "refused.missionGone");
});

test("an unrelated socket of the seller closing (a room tab) leaves the listing and the stay", () => {
  const w = make();
  w.mission("M", "S");
  const seller = w.person("S"), roomTab = sock("S");
  w.sale.onSell(seller, { price: 100 });
  w.events.emit("socketClosed", roomTab);
  assert.ok(w.listings.get("M"));
  assert.equal(w.stays.codeOf("S"), w.mk.code);
});

test("a second tab of the seller asks where I am, then closes: the market tab still stands there, the listing stays", () => {
  const w = make();
  w.mission("M", "S");
  const seller = w.person("S"), tab2 = sock("S");
  w.sale.onSell(seller, { price: 100 });
  w.desk.onMarket(tab2);                     // every new lobby line asks {t:"market"} (start-page.js marketAsking)
  w.events.emit("socketClosed", tab2);
  assert.ok(w.listings.get("M"));
  w.events.emit("socketClosed", seller);     // the last socket at the market: now it comes down
  assert.equal(w.listings.get("M"), null);
});

test("a reload at the market: the new tab asks where I am, then carries the stay; its close drops a new listing", () => {
  const w = make();
  w.mission("M", "S");
  const seller = w.person("S");
  w.events.emit("socketClosed", seller);
  const reloaded = sock("S");
  w.desk.onMarket(reloaded);
  assert.equal(lastOf(reloaded, "market").code, w.mk.code);
  w.sale.onSell(reloaded, { price: 100 });
  assert.ok(w.listings.get("M"));
  w.events.emit("socketClosed", reloaded);
  assert.equal(w.listings.get("M"), null);
});

test("own listing: refused.missionOwn; buyer with a package: refused.missionHands; no funds", () => {
  const w = make({ points: { S: 500, B: 500, P: 5 } });
  w.mission("M", "S"); w.mission("N", "B");
  const seller = w.person("S"), buyer = w.person("B"), poor = w.person("P");
  w.sale.onSell(seller, { price: 100 });
  w.sale.onBuy(seller, { id: "M", price: 100 });
  assert.equal(lastOf(seller, "market").refused, "refused.missionOwn");
  w.sale.onBuy(buyer, { id: "M", price: 100 });
  assert.equal(lastOf(buyer, "market").refused, "refused.missionHands");
  w.sale.onBuy(poor, { id: "M", price: 100 });
  assert.equal(lastOf(poor, "market").refused, "refused.missionFunds");
  assert.equal(w.book.get("M").cid, "S");
});

test("sell refusals: away, no package, bad price; buy: stale price", () => {
  const w = make({ points: { S: 0, B: 500 } });
  const away = w.person("S", { at: false });
  w.sale.onSell(away, { price: 10 });
  assert.deepEqual(lastOf(away, "market"), { t: "market", code: null, refused: "refused.marketAway" });
  const seller = w.person("S");
  w.sale.onSell(seller, { price: 10 });
  assert.equal(lastOf(seller, "market").refused, "refused.missionNoPack");
  w.mission("M", "S");
  for (const price of [0, 1.5, "7", -3, undefined]) {
    w.sale.onSell(seller, { price });
    assert.equal(lastOf(seller, "market").refused, "refused.missionPrice", String(price));
  }
  assert.equal(w.listings.get("M"), null);
  w.sale.onSell(seller, { price: 10 });
  const buyer = w.person("B");
  w.sale.onBuy(buyer, { id: "M", price: 9 });
  assert.equal(lastOf(buyer, "market").refused, "refused.marketPrice");
});

test("unsell takes it back; the mission expiring while listed drops it and pushes the market", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S"); w.mission("N", "T");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 10 });
  w.sale.onUnsell(seller);
  assert.equal(w.listings.get("M"), null);
  w.sale.onSell(seller, { price: 10 });
  const n = buyer.sent.length;
  w.book.end("M", "expired");
  assert.equal(w.listings.get("M"), null);
  assert.ok(buyer.sent.length > n);
  assert.equal(w.listings.at(w.mk.code).length, 0);
});

test("a listing pushes the state to everyone at the market, not to another market", () => {
  const w = make({ points: { S: 0, B: 500, X: 0 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B"), away = w.person("X", { at: false });
  const nb = buyer.sent.length, na = away.sent.length;
  w.sale.onSell(seller, { price: 10 });
  assert.equal(buyer.sent.length, nb + 1);
  assert.equal(away.sent.length, na);
});

// ---- final review fixes ----
const { MISSION_HAND_MS: HAND } = RelayNumbers;

test("final fix 1: a package bought at the market has no hand clock (onSell and the sale clear handUntil)", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.book.set("M", { handUntil: 1000 + HAND });           // the room socket's seatOut, after marketIn
  w.sale.onSell(seller, { price: 10 });
  assert.equal(w.book.get("M").handUntil, null, "listing holds it at the market");
  w.book.set("M", { handUntil: 1000 + HAND });           // a late seatOut while listed
  w.sale.onBuy(buyer, { id: "M", price: 10 });
  assert.equal(w.book.get("M").cid, "B");
  assert.equal(w.book.get("M").handUntil, null, "the buyer's record keeps no hand clock");
});

test("final fix 2: the actor's own reply carries ack, the others' push does not", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 10 });
  assert.equal(lastOf(seller, "market").ack, "sellMission");
  assert.equal(lastOf(buyer, "market").ack, undefined);
  w.sale.onUnsell(seller);
  assert.equal(lastOf(seller, "market").ack, "unsellMission");
  assert.equal(lastOf(buyer, "market").ack, undefined);
  w.sale.onUnsell(seller);                                 // nothing listed: still answered
  assert.equal(lastOf(seller, "market").ack, "unsellMission");
  w.sale.onSell(seller, { price: 10 });
  w.sale.onBuy(buyer, { id: "M", price: 10 });
  assert.equal(lastOf(buyer, "market").ack, "buyMission");
  assert.equal(lastOf(seller, "market").ack, undefined);
  w.sale.onBuy(buyer, { id: "M", price: 10 });              // a refusal: no ack, the refusal
  assert.equal(lastOf(buyer, "market").ack, undefined);
  assert.equal(lastOf(buyer, "market").refused, "refused.missionGone");
});

test("final fix 4: a package addressed to the buyer's own maze: refused.missionOwnDest", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S");
  const B = w.maze("B");
  w.book.set("M", { dest: B });
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 10 });
  w.sale.onBuy(buyer, { id: "M", price: 10 });
  assert.equal(lastOf(buyer, "market").refused, "refused.missionOwnDest");
  assert.equal(w.book.get("M").cid, "S");
  assert.equal(w.wallets.points("B"), 500);
});

test("final fix 5: a seated buyer is refused.marketAway, nothing moves", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 10 });
  w.kits.seatOf = (pid) => (pid === "B" ? { r: { code: "R1" }, seat: 0 } : null);
  w.sale.onBuy(buyer, { id: "M", price: 10 });
  assert.equal(lastOf(buyer, "market").refused, "refused.marketAway");
  assert.equal(w.book.get("M").cid, "S");
  assert.equal(w.wallets.points("B"), 500);
});

test("final fix 6: a market-to-market move drops the listing at the old market and pushes there", () => {
  const w = make({ points: { S: 0, B: 500 } });
  w.mission("M", "S");
  const seller = w.person("S"), buyer = w.person("B");
  w.sale.onSell(seller, { price: 10 });
  assert.equal(w.listings.at(w.mk.code).length, 1);
  // a second market: a placed square the desk's grid reads as a market
  const sq2 = w.homes.placeHome("Z");
  const real = w.desk.homes.grid;
  const grid = { ...real, byCode: (c) => (c === sq2.code ? { ...real.byCode(c), kind: "market" } : real.byCode(c)) };
  w.desk.homes = { world: w.desk.homes.world, grid };
  const side = Object.keys(WORLD.sides).find((s) => real.neighbour(sq2.x, sq2.y, s));
  const nb = buyer.sent.length;
  w.desk.onMarketIn(seller, { t: "marketIn", code: sq2.code, from: real.neighbour(sq2.x, sq2.y, side).code, side });
  assert.equal(w.stays.codeOf("S"), sq2.code);
  assert.equal(w.listings.get("M"), null);
  assert.ok(buyer.sent.length > nb, "the old market is pushed");
  assert.deepEqual(lastOf(buyer, "market").missions ?? [], []);
  assert.equal(w.listings.at(w.mk.code).length, 0);
});
