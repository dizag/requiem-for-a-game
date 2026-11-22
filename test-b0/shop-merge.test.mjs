// shop-merge.test.mjs — two backpacks merged at login are summed
// (artifacts follow-up, Change 2): each type stacked and capped at its
// catalog max, hp a + b capped at HERO_HP_MAX, rescues a + b capped at
// SHOP_RESCUE_MAX.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { mergeKits, NO_KIT } = require("../server/mission/shop-items.cjs");
const { SHOP_NUMS } = require("../server/mission/shop-nums.cjs");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");

const slot = (type, count, left = null, hp = null) => ({ type, count, left, hp });
const kit = (pack, hp, rescue) => ({ pack, hp, rescue });
const MAX = SHOP_NUMS.HERO_HP_MAX;

test("mergeKits sums the hp", () => {
  assert.equal(mergeKits(kit([], 2, 0), kit([], 3, 0), SHOP_NUMS).hp, 5);
  assert.equal(mergeKits(kit([], 1, 0), kit([], 1, 0), SHOP_NUMS).hp, 2);
});

test("mergeKits caps the hp at HERO_HP_MAX", () => {
  assert.equal(mergeKits(kit([], MAX - 1, 0), kit([], MAX - 1, 0), SHOP_NUMS).hp, MAX);
  assert.equal(mergeKits(kit([], 3, 0), kit([], 2, 0), { ...SHOP_NUMS, HERO_HP_MAX: 4 }).hp, 4);
});

test("mergeKits stacks each type, capped at the catalog max; rescues keep their cap", () => {
  const bmax = CATALOG.types.bombs.max;
  const out = mergeKits(kit([slot("bombs", bmax - 1), slot("jump", 1)], 1, 2),
                        kit([slot("bombs", 3)], 1, SHOP_NUMS.SHOP_RESCUE_MAX), SHOP_NUMS);
  assert.deepEqual(out.pack, [slot("bombs", bmax), slot("jump", 1)]);
  assert.equal(out.rescue, SHOP_NUMS.SHOP_RESCUE_MAX);
});

test("mergeKits leaves both inputs as they were and gives no `on`", () => {
  const a = kit([slot("shield", 1, 30, 5)], 4, 0), b = kit([], 4, 0);
  const aCopy = structuredClone(a), bCopy = structuredClone(b);
  const out = mergeKits(a, b, SHOP_NUMS);
  assert.deepEqual(a, aCopy);
  assert.deepEqual(b, bCopy);
  assert.equal(Object.hasOwn(out.pack[0], "on"), false);
});

test("a merge into NO_KIT (an account without a kit) keeps the guest's kit as it is", () => {
  const g = kit([slot("bombs", 2)], 3, 1);
  assert.deepEqual(mergeKits(g, NO_KIT, SHOP_NUMS), g);
});
