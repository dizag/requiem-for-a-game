// numbers-economy.test.mjs — economy T1: the mission and shop numbers
// (economy spec 2026-11-21, "Numbers" table) live in config.json and
// src/config/numbers.js like every other balance number. Artifacts T1: the
// bomb's price went to src/config/artifacts.json (types.bombs.price).
import { test } from "node:test";
import assert from "node:assert/strict";

const { DEFAULTS, NUMBERS } = await import("../src/config/numbers.js");

test("mission and shop defaults", () => {
  const keys = ["MISSION_EVERY_MS", "MISSION_MAX_OPEN", "MISSION_DIST_MIN",
    "MISSION_DIST_MAX", "MISSION_PER_SQUARE", "MISSION_DEADLINE_MS",
    "SHOP_RESCUE_PRICE", "SHOP_RESCUE_MAX"];
  const got = Object.fromEntries(keys.map(k => [k, DEFAULTS[k]]));
  assert.deepEqual(got, {
    MISSION_EVERY_MS: 60000, MISSION_MAX_OPEN: 3,
    MISSION_DIST_MIN: 2, MISSION_DIST_MAX: 4,
    MISSION_PER_SQUARE: 700, MISSION_DEADLINE_MS: 600000,
    SHOP_RESCUE_PRICE: 4000, SHOP_RESCUE_MAX: 1,
  });
});

test("rows have bounds", () => {
  const bounds = {
    MISSION_DIST_MIN: [1, 20], MISSION_DIST_MAX: [1, 20],
    MISSION_MAX_OPEN: [0, 50],
    MISSION_EVERY_MS: [5000, 3600000],       // 5 .. 3600 s
    MISSION_DEADLINE_MS: [30000, 7200000],   // 30 .. 7200 s
    MISSION_PER_SQUARE: [0, 100000],
    SHOP_RESCUE_PRICE: [0, 100000],
    SHOP_RESCUE_MAX: [0, 9],
  };
  for (const [k, [min, max]] of Object.entries(bounds)){
    assert.ok(NUMBERS[k], k + " exists");
    assert.equal(NUMBERS[k].min, min, k + " min");
    assert.equal(NUMBERS[k].max, max, k + " max");
  }
});

test("a mission dist range is ordered", () => {
  assert.ok(DEFAULTS.MISSION_DIST_MIN <= DEFAULTS.MISSION_DIST_MAX);
});
