// market-courier.test.mjs — Market part 2 T3: Courier (post and take a courier
// mission at a market), kit-gift (sendable / takeFull / giftTo). Set up as
// market-sale.test.mjs: real homes / records / knowledge on world.json, real
// wallets, KitBook on a memory store, MissionBook / MissionCarry, fake sockets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MarketDesk } = require("../server/market/market-desk.cjs");
const { MarketStays } = require("../server/market/market-stays.cjs");
const { Courier } = require("../server/market/courier.cjs");
const { sendable, takeFull, giftTo } = require("../server/market/kit-gift.cjs");
const { PortalEntry } = require("../server/portal/portal-entry.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { RelayEvents } = require("../server/events.cjs");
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
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

const PER_SQ = SHOP_NUMS.MISSION_PER_SQUARE;   // the least reward for one square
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
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const wallets = createWallets(store, () => () => {});
  wallets.load(points);
  for (const [pid, v] of Object.entries(points)) store.addPoints(pid, v, "seed");
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf: (sq) => feeOf(sq ? sq.fee : null),
                                   world: WORLD, notAttack: new Set(["transit", "enter", "own"]) });
  homes.load([]);
  const stamps = { stamp: () => null };
  const kits = new KitBook({ store, events, stamps, registry: new Map(), queries: {} });
  for (const [pid, pack] of Object.entries(kitsOf))
    for (const [type, count] of Object.entries(pack)) kits.add(pid, { type, count });
  const mstore = { commit: async () => {} };
  const book = new MissionBook({ store: mstore, clock });
  book.load({});
  const windows = [];
  const carry = new MissionCarry({ book, stamps, wallets, homes, knowledge, registry: new Map(), events,
                                   maps: { mapOnlyOf: () => null }, send: (cid, m) => windows.push([cid, m]),
                                   handMs: RelayNumbers.MISSION_HAND_MS, clock, rand: () => 0 });
  const stays = new MarketStays();
  const socks = new Map();
  const tell = (cid, msg) => (socks.get(cid) || []).forEach((ws) => ws.send(JSON.stringify(msg)));
  const desk = new MarketDesk({ homes, portal, kits, wallets, carry, stays, events, nums: SHOP_NUMS,
                                heldOf: () => 0, tell });
  const grid = homes.grid;
  const mk = grid.markets()[0];
  const open = Object.keys(WORLD.sides).filter((s) => grid.neighbour(mk.x, mk.y, s));
  const person = (cid, { at = true } = {}) => {
    const ws = sock(cid);
    socks.set(cid, [ws]);
    if (at) desk.onMarketIn(ws, { t: "marketIn", code: mk.code, from: grid.neighbour(mk.x, mk.y, open[0]).code, side: open[0] });
    return ws;
  };
  const mkCourier = (b = book) => new Courier({ book: b, kits, wallets, knowledge, homes, stays, desk, carry,
                                                nums: SHOP_NUMS, clock: clock.now, newId: undefined });
  const courier = mkCourier();
  // a maze of owner `cid`, known to `knower`
  const maze = (cid, knower) => {
    const sq = homes.placeHome(cid);
    records.putRec({ code: sq.code, cid, label: cid, x: sq.x, y: sq.y, rules: "r", plugins: [] });
    if (knower) knowledge.addKnown(knower, sq.x, sq.y);
    return { x: sq.x, y: sq.y };
  };
  return { store, mstore, clock, setNow: (n) => { now = n; }, homes, knowledge, wallets, kits, book, carry, stays, desk, courier, mkCourier,
           mk, person, maze, windows, records };
}
const wearShield = (w, pid) => {
  const kit = w.kits.kitOf(pid);
  const s = kit.pack.find((x) => x.type === "shield");
  s.left = 10; s.hp = 2;
  w.kits.save(pid, kit);
};
const countOf = (w, pid, type) => {
  const s = (w.kits.kitOf(pid) || { pack: [] }).pack.find((x) => x.type === type);
  return s ? s.count : 0;
};

test("post: reward and full pieces leave the poster, record waits at the market", () => {
  const w = make({ points: { P: 10000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const dist = manhattan(w.mk, B);
  const poster = w.person("P");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 2, reward: PER_SQ * dist + 50 });
  const m = w.book.find((o) => o.poster === "P")[0];
  assert.equal(m.where, "market");
  assert.equal(m.reward, PER_SQ * dist + 50);
  assert.deepEqual(m.cargo, { type: "shield", count: 2 });
  assert.deepEqual(m.from, { x: w.mk.x, y: w.mk.y });
  assert.deepEqual(m.dest, B);
  assert.equal(m.dist, dist);
  assert.equal(m.code, w.mk.code);
  assert.equal(m.until, 1000 + SHOP_NUMS.MISSION_DEADLINE_MS);
  assert.equal(m.cid, null);
  assert.equal(w.wallets.points("P"), 10000 - (PER_SQ * dist + 50));
  assert.equal(countOf(w, "P", "shield"), 1);
  assert.equal(lastOf(poster, "market").code, w.mk.code);
});

test("kit-gift: worn current piece is never sent: sendable = count - 1", () => {
  const w = make({ points: { P: 10000 }, kits: { P: { shield: 3 } } });
  assert.equal(sendable(w.kits.kitOf("P"), "shield"), 3);
  wearShield(w, "P");
  assert.equal(sendable(w.kits.kitOf("P"), "shield"), 2);
  assert.equal(takeFull(w.kits, "P", "shield", 3), false);
  assert.equal(countOf(w, "P", "shield"), 3);
  assert.equal(takeFull(w.kits, "P", "shield", 2), true);
  const s = w.kits.kitOf("P").pack.find((x) => x.type === "shield");
  assert.equal(s.count, 1); assert.equal(s.left, 10); assert.equal(s.hp, 2);
  assert.equal(sendable(w.kits.kitOf("P"), "shield"), 0);
  assert.equal(sendable(w.kits.kitOf("P"), "bombs"), 0);
  assert.equal(sendable(null, "shield"), 0);
});

test("kit-gift: a fully fresh slot may go whole and the slot is removed", () => {
  const w = make({ kits: { P: { shield: 2 } } });
  assert.equal(takeFull(w.kits, "P", "shield", 2), true);
  assert.equal(w.kits.kitOf("P"), null);
});

test("kit-gift: giftTo adds up to the cap and stamps a live seat", () => {
  const w = make({ kits: { Q: { bombs: 8 } } });
  assert.equal(giftTo(w.kits, "Q", "bombs", 5), 2);            // max 10
  assert.equal(countOf(w, "Q", "bombs"), 10);
  assert.equal(giftTo(w.kits, "Q", "bombs", 1), 0);
  const gave = [];
  const kits = { add: (...a) => w.kits.add(...a), kitOf: (p) => w.kits.kitOf(p), seatOf: () => ({ r: "R", seat: 1 }),
                 giveAt: (r, seat, g) => gave.push([r, seat, g]) };
  assert.equal(giftTo(kits, "Z", "shield", 2), 2);
  assert.deepEqual(gave, [["R", 1, { type: "shield", count: 2 }]]);
});

test("a worn current piece is never sent through post: n over sendable is refused.courierCargo", () => {
  const w = make({ points: { P: 10000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  wearShield(w, "P");
  const poster = w.person("P");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 3, reward: PER_SQ * 5 });
  assert.equal(lastOf(poster, "market").refused, "refused.courierCargo");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 2, reward: PER_SQ * 5 });
  assert.equal(w.book.find((o) => o.poster === "P").length, 1);
  assert.equal(countOf(w, "P", "shield"), 1);
});

test("reward below the minimum: refused.courierReward; guest: refused.marketGuest; 4th open: refused.courierMax", () => {
  const w = make({ points: { P: 100000, "g-1": 5000 }, kits: { P: { shield: 9 }, "g-1": { shield: 3 } } });
  const B = w.maze("B", "P"); w.knowledge.addKnown("g-1", B.x, B.y);
  const dist = manhattan(w.mk, B), poster = w.person("P"), guest = w.person("g-1");
  for (const reward of [PER_SQ * dist - 1, 1.5, "300", undefined]) {
    w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward });
    assert.equal(lastOf(poster, "market").refused, "refused.courierReward", String(reward));
  }
  assert.equal(w.wallets.points("P"), 100000);
  w.courier.onPost(guest, { dest: B, type: "shield", n: 1, reward: PER_SQ * dist });
  assert.equal(lastOf(guest, "market").refused, "refused.marketGuest");
  for (let i = 0; i < 3; i++) w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: PER_SQ * dist });
  assert.equal(w.book.find((o) => o.poster === "P").length, 3);
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: PER_SQ * dist });
  assert.equal(lastOf(poster, "market").refused, "refused.courierMax");
  assert.equal(w.book.find((o) => o.poster === "P").length, 3);
  const ids = new Set(w.book.find((o) => o.poster === "P").map((o) => o.id));
  assert.equal(ids.size, 3);
});

test("away; funds; bad cargo type / count", () => {
  const w = make({ points: { P: 10 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const away = w.person("P", { at: false });
  w.courier.onPost(away, { dest: B, type: "shield", n: 1, reward: 10000 });
  assert.deepEqual(lastOf(away, "market"), { t: "market", code: null, refused: "refused.marketAway" });
  const poster = w.person("P");
  for (const n of [0, -1, 1.5, "1", undefined, 4]) {
    w.courier.onPost(poster, { dest: B, type: "shield", n, reward: 10000 });
    assert.equal(lastOf(poster, "market").refused, "refused.courierCargo", String(n));
  }
  w.courier.onPost(poster, { dest: B, type: "nothing", n: 1, reward: 10000 });
  assert.equal(lastOf(poster, "market").refused, "refused.courierCargo");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 10000 });
  assert.equal(lastOf(poster, "market").refused, "refused.missionFunds");
  assert.equal(w.wallets.points("P"), 10);
  assert.equal(countOf(w, "P", "shield"), 3);
  w.courier.onPost(poster, null);
  assert.equal(lastOf(poster, "market").refused, "refused.courierDest");
});

test("dest unknown / a market / no owner: refused.courierDest", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const known = w.maze("B", "P");
  const unknown = w.maze("C", null);
  const ownerless = w.homes.grid.place("N");         // a placed square, no maze record
  w.knowledge.addKnown("P", ownerless.x, ownerless.y);
  w.knowledge.addKnown("P", w.mk.x, w.mk.y);
  const poster = w.person("P");
  for (const dest of [unknown, ownerless && { x: ownerless.x, y: ownerless.y }, { x: w.mk.x, y: w.mk.y }, { x: -1, y: -1 }, null]) {
    w.courier.onPost(poster, { dest, type: "shield", n: 1, reward: 5000 });
    assert.equal(lastOf(poster, "market").refused, "refused.courierDest", JSON.stringify(dest));
  }
  assert.equal(w.book.find((o) => o.poster === "P").length, 0);
  w.courier.onPost(poster, { dest: known, type: "shield", n: 1, reward: 5000 });
  assert.equal(w.book.find((o) => o.poster === "P").length, 1);
});

test("take: first free player gets the window; poster: refused.missionOwn; second take: refused.missionGone", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), t1 = w.person("T1"), t2 = w.person("T2");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  const id = w.book.find((o) => o.poster === "P")[0].id;
  w.courier.onTake(poster, { id });
  assert.equal(lastOf(poster, "market").refused, "refused.missionOwn");
  w.courier.onTake(t1, { id: "nope" });
  assert.equal(lastOf(t1, "market").refused, "refused.missionGone");
  w.courier.onTake(t1, { id });
  const m = w.book.get(id);
  assert.equal(m.where, "hand"); assert.equal(m.cid, "T1"); assert.equal(m.handUntil, null);
  assert.equal(m.poster, "P"); assert.deepEqual(m.cargo, { type: "shield", count: 1 });
  assert.equal(w.windows.at(-1)[0], "T1");
  assert.equal(w.windows.at(-1)[1].id, id);
  assert.equal(w.windows.at(-1)[1].dest.x, B.x);
  w.courier.onTake(t2, { id });
  assert.equal(lastOf(t2, "market").refused, "refused.missionGone");
  assert.equal(w.book.get(id).cid, "T1");
});

test("take: a taker already carrying a package: refused.missionHands; away: refused.marketAway; null msg", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), busy = w.person("T"), away = w.person("A", { at: false });
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  const id = w.book.find((o) => o.poster === "P")[0].id;
  w.book.add({ id: "X", from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 999999,
               where: "hand", code: "Q", cell: null, hint: null, cid: "T", seat: 0, handUntil: null });
  w.courier.onTake(busy, { id });
  assert.equal(lastOf(busy, "market").refused, "refused.missionHands");
  w.courier.onTake(away, { id });
  assert.equal(lastOf(away, "market").refused, "refused.marketAway");
  w.courier.onTake(busy, null);
  assert.equal(lastOf(busy, "market").refused, "refused.missionGone");
  assert.equal(w.book.get(id).where, "market");
});

test("a courier record at another market is not takeable here", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), t = w.person("T");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  const id = w.book.find((o) => o.poster === "P")[0].id;
  w.book.set(id, { code: "ELSEWHERE" });
  w.courier.onTake(t, { id });
  assert.equal(lastOf(t, "market").refused, "refused.missionGone");
});

test("restart: a fresh MissionBook loaded from the same store still lists and lets take the courier", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const saved = {};
  const store = { commit: async (ops) => { for (const o of ops) { if (o.k === "mission") saved[o.id] = o.m; if (o.k === "dropMission") delete saved[o.id]; } } };
  const b1 = new MissionBook({ store, clock: w.clock }); b1.load({});
  const c1 = w.mkCourier(b1);
  const poster = w.person("P");
  c1.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  assert.equal(Object.keys(saved).length, 1);
  const b2 = new MissionBook({ store, clock: w.clock }); b2.load(saved);
  const id = b2.find((o) => o.poster === "P")[0].id;
  assert.equal(b2.get(id).where, "market");
  const c2 = w.mkCourier(b2);
  const t = w.person("T");
  c2.onTake(t, { id });
  assert.equal(b2.get(id).where, "hand");
  assert.equal(b2.get(id).cid, "T");
});

// ---- final review fixes ----
test("final fix 2: post and take answer the actor with ack; the others get no ack", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), t = w.person("T");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  assert.equal(lastOf(poster, "market").ack, "postCourier");
  assert.equal(lastOf(t, "market").ack, undefined);
  const id = w.book.find((o) => o.poster === "P")[0].id;
  w.courier.onTake(t, { id });
  assert.equal(lastOf(t, "market").ack, "takeCourier");
  assert.equal(lastOf(poster, "market").ack, undefined);
});

test("final fix 4: a courier to the taker's own maze: refused.missionOwnDest", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), owner = w.person("B");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  const id = w.book.find((o) => o.poster === "P")[0].id;
  w.courier.onTake(owner, { id });
  assert.equal(lastOf(owner, "market").refused, "refused.missionOwnDest");
  assert.equal(w.book.get(id).where, "market");
});

test("final fix 5: a seated taker is refused.marketAway", () => {
  const w = make({ points: { P: 5000 }, kits: { P: { shield: 3 } } });
  const B = w.maze("B", "P");
  const poster = w.person("P"), t = w.person("T");
  w.courier.onPost(poster, { dest: B, type: "shield", n: 1, reward: 5000 });
  const id = w.book.find((o) => o.poster === "P")[0].id;
  const realSeat = w.kits.seatOf.bind(w.kits);
  w.kits.seatOf = (pid) => (pid === "T" ? { r: { code: "R1" }, seat: 0 } : realSeat(pid));
  w.courier.onTake(t, { id });
  assert.equal(lastOf(t, "market").refused, "refused.marketAway");
  assert.equal(w.book.get(id).where, "market");
});
