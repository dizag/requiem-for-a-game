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
