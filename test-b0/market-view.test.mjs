// market-view.test.mjs — Market part 2 T5: MarketView.viewOf, the wiring in
// buildEconomy, the lang keys. Fakes for book / listings / knowledge / homes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MarketView } = require("../server/market/market-view.cjs");
const { MarketListings } = require("../server/market/market-listings.cjs");
const { messageTable } = require("../server/compose/message-table.cjs");
const { KEYS } = await import("../src/lang/index.js");
const BG = (await import("../src/lang/bg.js")).default;

const NUMS = { MISSION_PER_SQUARE: 10, MARKET_COURIER_MAX: 3 };
const SQ = { "0,0": { x: 0, y: 0, kind: "market", code: "M" }, "3,0": { x: 3, y: 0, kind: "maze", code: "A" },
             "1,1": { x: 1, y: 1, kind: "maze", code: "B" }, "5,5": { x: 5, y: 5, kind: "maze", code: "C" },
             "2,2": { x: 2, y: 2, kind: "market", code: "N" }, "4,4": { x: 4, y: 4, kind: "maze", code: "D" } };
function make() {
  const recs = [
    { id: "s1", where: "hand", cid: "S", dest: { x: 3, y: 0 }, reward: 30, until: 5000, poster: null },
    { id: "c1", where: "market", code: "M", poster: "P", dest: { x: 1, y: 1 }, reward: 20, until: 9000, cargo: { type: "bombs", count: 2 } },
    { id: "c2", where: "market", code: "OTHER", poster: "P", dest: { x: 1, y: 1 }, reward: 20, until: 9000, cargo: { type: "bombs", count: 1 } },
    { id: "h1", where: "hand", cid: "P", dest: { x: 3, y: 0 }, reward: 30, until: 3000, poster: null },
  ];
  const book = { find: (f) => recs.filter(f), get: (id) => recs.find((r) => r.id === id) || null,
                 carriedBy: (cid) => recs.find((r) => r.where === "hand" && r.cid === cid) || null };
  const listings = new MarketListings();
  listings.put({ id: "s1", seller: "S", code: "M", price: 40 });
  const knowledge = {
    knownOf: () => Object.values(SQ).filter((s) => s.code !== "C").map(({ x, y }) => ({ x, y })).concat([{ x: 9, y: 9 }]),
    ownerOf: (sq) => (sq.code === "D" ? null : sq.kind === "maze" ? "o" : null),
    labelOf: (sq) => "L" + sq.code };
  const homes = { grid: { at: (x, y) => SQ[x + "," + y] || null, byCode: (c) => Object.values(SQ).find((s) => s.code === c) } };
  const view = new MarketView({ book, listings, knowledge, homes, clock: () => 1000, nums: NUMS });
  return { view };
}

test("viewOf lists this market's sale and courier entries with mine flags", () => {
  const { view } = make();
  const v = view.viewOf("S", "M");
  assert.deepEqual(v.missions, [
    { id: "s1", kind: "sale", dest: { x: 3, y: 0, label: "LA" }, reward: 30, left: 4000, price: 40, cargo: null, mine: true, toMe: false },
    { id: "c1", kind: "courier", dest: { x: 1, y: 1, label: "LB" }, reward: 20, left: 8000, price: 0,
      cargo: { type: "bombs", count: 2 }, mine: false, toMe: false }]);
  assert.equal(view.viewOf("P", "M").missions[1].mine, true);
  assert.deepEqual(view.viewOf("P", "M").courier, { max: 3, open: 2 });
});

test("final fix 4: toMe marks a row whose destination is the viewer's own maze", () => {
  const { view } = make();
  assert.deepEqual(view.viewOf("o", "M").missions.map((r) => r.toMe), [true, true]);
  assert.deepEqual(view.viewOf("S", "M").missions.map((r) => r.toMe), [false, false]);
});

test("carrying: the package in hand, listed flag; null without one", () => {
  const { view } = make();
  assert.deepEqual(view.viewOf("P", "M").carrying, { id: "h1", dest: { x: 3, y: 0, label: "LA" }, reward: 30, left: 2000, listed: false });
  assert.equal(view.viewOf("S", "M").carrying.listed, true);
  assert.equal(view.viewOf("guest", "M").carrying, null);
});

test("targets: known, owned, non-market squares with dist and min", () => {
  const { view } = make();
  assert.deepEqual(view.viewOf("P", "M").targets.map((t) => t.label).sort(), ["LA", "LB"]);
  assert.deepEqual(view.viewOf("P", "M").targets.find((t) => t.label === "LA"), { x: 3, y: 0, label: "LA", dist: 3, min: 30 });
});

test("message table carries the five mission messages", () => {
  const calls = [];
  const sale = { onSell: () => calls.push("sell"), onUnsell: () => calls.push("unsell"), onBuy: () => calls.push("buy") };
  const courier = { onPost: () => calls.push("post"), onTake: () => calls.push("take") };
  const { table } = messageTable({ missionSale: sale, courier });
  for (const k of ["sellMission", "unsellMission", "buyMission", "postCourier", "takeCourier"]) table[k]({}, {});
  assert.deepEqual(calls, ["sell", "unsell", "buy", "post", "take"]);
});

test("every new lang key is in KEYS and bg", () => {
  const ks = ["refused.missionNoPack", "refused.missionPrice", "refused.missionGone", "refused.missionOwn", "refused.missionHands",
    "refused.missionFunds", "refused.marketGuest", "refused.courierMax", "refused.courierDest", "refused.courierCargo",
    "refused.courierReward", "market.missions", "market.noMissions", "market.buy", "market.takeFree", "market.unsell",
    "market.sell", "market.sellGet", "market.courier", "market.courierSend", "market.courierMin", "market.missionLeft",
    "market.cargo", "courier.delivered", "courier.back"];
  for (const k of ks) { assert.ok(KEYS.includes(k), k); assert.ok(Object.hasOwn(BG, k), "bg " + k); }
});
