// market-price.test.mjs — Market T1: every artifact type has a price, the
// shop sells only `shop: true` types, and the market fee numbers exist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog, CATALOG } from "../src/plugins/artifacts/catalog.js";
import { DEFAULTS } from "../src/config/numbers.js";
import ART from "../src/config/artifacts.json" with { type: "json" };

test("market numbers", () => {
  assert.equal(DEFAULTS.MARKET_FEE_PCT, 10);
  assert.equal(DEFAULTS.MARKET_FEE_STEP_PCT, 1);
  assert.equal(DEFAULTS.MARKET_FEE_MIN_PCT, 3);
});

test("every type has its price; only bombs is shop:true", () => {
  const want = { bombs: 50, shield: 80, speed: 60, dash: 40, jump: 40, life: 70 };
  for (const [n, p] of Object.entries(want)) assert.equal(CATALOG.types[n].price, p, n);
  assert.deepEqual(CATALOG.names.filter((n) => CATALOG.types[n].shop === true), ["bombs"]);
});

test("catalog accepts shop only as a boolean", () => {
  const j = JSON.parse(JSON.stringify(ART));
  j.types.shield.shop = "yes";
  assert.throws(() => loadCatalog(j), /shield\.shop/);
  j.types.shield.shop = true;
  assert.equal(loadCatalog(j).types.shield.shop, true);
});

// ---- Market T5: swap price and kit math ----
import { unitPrice, feePctOf, quote, swapKit } from "../src/plugins/market/price.js";
const NUMS = { MARKET_FEE_PCT: 10, MARKET_FEE_STEP_PCT: 1, MARKET_FEE_MIN_PCT: 3 };
const slot = (type, count, left = null, hp = null) => ({ type, count, left, hp, on: false });
const kitOf = (...pack) => ({ pack, hp: 3, rescue: 0 });
const total = (k) => k.pack.reduce((a, s) => a + s.count, 0);

test("unitPrice and feePctOf", () => {
  assert.equal(unitPrice("shield"), 80);
  assert.ok(Math.abs(unitPrice("bombs") - 50 / 3) < 1e-9);
  assert.equal(unitPrice("nope"), null);
  assert.equal(feePctOf(0, NUMS), 10);
  assert.equal(feePctOf(4, NUMS), 6);
  assert.equal(feePctOf(20, NUMS), 3);
});

test("quote: worked examples", () => {
  const q = (k, g, t, h = 0) => quote(k, g, t, h, NUMS);
  assert.deepEqual(q(kitOf(slot("bombs", 3)), "bombs", "shield"), { cost: 38, gives: 3, takes: 1 });
  assert.deepEqual(q(kitOf(slot("shield", 1, CATALOG.types.shield.durTicks, 5)), "shield", "bombs"), { cost: 5, gives: 1, takes: 3 });
  assert.equal(q(kitOf(slot("bombs", 1)), "bombs", "dash").cost, 28);
  const sh = CATALOG.types.shield.durTicks;
  assert.equal(q(kitOf(slot("shield", 1, sh, 2)), "shield", "speed").cost, 34);
  assert.equal(q(kitOf(slot("bombs", 3)), "bombs", "shield", 20).cost, 33);
});

test("quote: refusals in order", () => {
  const q = (k, g, t) => quote(k, g, t, 0, NUMS).refused;
  const k = kitOf(slot("shield", 1, CATALOG.types.shield.durTicks, 5));
  assert.equal(q(k, "shield", "shield"), "refused.marketSame");
  assert.equal(q(k, "speed", "dash"), "refused.marketGive");
  assert.equal(q(k, "bomb", "dash"), "refused.marketItem");
  assert.equal(q(k, "shield", "__proto__"), "refused.marketItem");
  assert.equal(q(kitOf(slot("shield", 1, 1, 5), slot("bombs", 9)), "shield", "bombs"), "refused.marketMax");
});

test("swapKit: 4 bombs -> shield, and a repeat is refused", () => {
  const k = kitOf(slot("bombs", 4));
  const n = swapKit(k, "bombs", "shield");
  assert.deepEqual(n.pack.map((s) => [s.type, s.count]), [["bombs", 1], ["shield", 1]]);
  assert.equal(k.pack[0].count, 4);
  assert.equal(total(n), total(k) - 3 + 1);
  const k2 = swapKit(kitOf(slot("bombs", 3)), "bombs", "shield");
  assert.equal(quote(k2, "bombs", "shield", 0, NUMS).refused, "refused.marketGive");
});

test("quote: wear by left, no wear on a partial give, table order", () => {
  const sp = CATALOG.types.speed.durTicks;
  assert.equal(quote(kitOf(slot("speed", 1, sp / 2)), "speed", "dash", 0, NUMS).cost, 14);
  const sh = CATALOG.types.shield.durTicks;
  assert.equal(quote(kitOf(slot("shield", 2, sh, 2)), "shield", "speed", 0, NUMS).cost, 6);
  assert.equal(quote(kitOf(slot("shield", 1, sh, 5)), "bomb", "bomb", 0, NUMS).refused, "refused.marketItem");
});

// Market final fix M1: the admin page says what the fee is (on the item taken,
// down per maze held) and the market rows do not split the SHOP_RESCUE pair
test("numbers-table: the market fee rows say taken / maze held, the rescue pair stays together", async () => {
  const { TABLE } = await import("../src/config/numbers-table.js");
  assert.match(TABLE.MARKET_FEE_PCT.note, /taken/);
  assert.match(TABLE.MARKET_FEE_STEP_PCT.note, /each maze .*holds/);
  assert.match(TABLE.MARKET_FEE_MIN_PCT.note, /mazes/);
  const keys = Object.keys(TABLE);
  assert.equal(keys.indexOf("SHOP_RESCUE_MAX"), keys.indexOf("SHOP_RESCUE_PRICE") + 1);
});

test("worthOf: whole points, rounded up (bombs: price 50 per 3)", async () => {
  const { worthOf } = await import("../src/plugins/market/price.js");
  assert.equal(worthOf("bombs", 1), 17);
  assert.equal(worthOf("bombs", 2), 34);
  assert.equal(worthOf("bombs", 3), 50);
  assert.equal(worthOf("nothing", 1), null);
});
