// numbers.test.mjs — the game-numbers table (src/config/numbers.js):
//  1. every entry has an integer default inside [min, max], a unit and a note;
//  2. the defaults equal today's constants (sim.js, base-rules.js, siege, relay);
//  3. mergeNumbers(undefined) is the frozen defaults; an override changes only
//     its own key;
//  4. anything that is not a plain object of known keys with integer values in
//     range is refused with "numbers: <why>" (checkNumbers gives the why).
import { test } from "node:test";
import assert from "node:assert/strict";
import { NUMBERS, DEFAULTS, mergeNumbers, checkNumbers } from "../src/config/numbers.js";

const TODAY = {
  KILL_MC: 550, GSPD: 920, GSPD_FRT: 700, GSPD_DOT: 500, RESPAWN_MS: 3000,
  HPOW: 1100, RECHARGE_TICKS: 1200, ENERG_MAX: 5, COOLDOWN_TICKS: 600,
  CHASE_MC: 14000, SCT_PERIOD: 300, SCT_WINDOW: 140,
  POW_MS: 8000, POW_SHORT_MS: 4000,
  NEED_PCT: 75, DOT_BACK: 400, TOWER_BACK: 600, ATTACK_COOL: 30000,
  SHIELD_TICKS: 60, AWAY_TICKS: 200,
  LAG_CUT: 1000, RESUME_MS: 15000,
  HUNT_GSPD: 850, AMBUSH_SENSE: 7, AMBUSH_CREEP: 450, AMBUSH_RANGE: 3,
  AMBUSH_WAKE_TICKS: 200,
};

test("every entry: integer def in [min, max], unit and note", () => {
  assert.ok(Object.isFrozen(NUMBERS));
  for (const [k, e] of Object.entries(NUMBERS)) {
    assert.ok(Object.isFrozen(e), k + " frozen");
    assert.ok(Number.isInteger(e.def), k + " def int");
    assert.ok(Number.isInteger(e.min) && Number.isInteger(e.max), k + " bounds int");
    assert.ok(e.min <= e.def && e.def <= e.max, k + " def in range");
    assert.ok(typeof e.unit === "string" && e.unit.length > 0, k + " unit");
    assert.ok(typeof e.note === "string" && e.note.trim().length > 0, k + " note");
  }
});

test("defaults equal today's constants, same key set", () => {
  assert.ok(Object.isFrozen(DEFAULTS));
  assert.deepEqual({ ...DEFAULTS }, TODAY);
  assert.deepEqual(Object.keys(NUMBERS).sort(), Object.keys(TODAY).sort());
  assert.equal(DEFAULTS.NEED_PCT, 75);
  assert.equal(DEFAULTS.GSPD, 920);
});

test("mergeNumbers: no override = frozen defaults; one override changes one key", () => {
  const d = mergeNumbers(undefined);
  assert.deepEqual(d, DEFAULTS);
  assert.ok(Object.isFrozen(d));
  assert.deepEqual(mergeNumbers({}), DEFAULTS);
  const m = mergeNumbers({ NEED_PCT: 50 });
  assert.ok(Object.isFrozen(m));
  assert.equal(m.NEED_PCT, 50);
  assert.deepEqual({ ...m, NEED_PCT: 75 }, { ...DEFAULTS });
  assert.equal(DEFAULTS.NEED_PCT, 75, "defaults untouched");
  assert.equal(checkNumbers(undefined), null);
  assert.equal(checkNumbers({ NEED_PCT: 50 }), null);
});

test("bad overrides are refused with numbers: <why>", () => {
  const bad = [
    [],
    null,
    5,
    "x",
    { FOO: 1 },
    { GSPD: "920" },
    { GSPD: 920.5 },
    { GSPD: NaN },
    { NEED_PCT: 0 },
    { NEED_PCT: NUMBERS.NEED_PCT.max + 1 },
    { KILL_MC: NUMBERS.KILL_MC.min - 1 },
    JSON.parse('{"__proto__": {"GSPD": 1}}'),
    { toString: 1 },
  ];
  for (const b of bad) {
    const why = checkNumbers(b);
    assert.equal(typeof why, "string", "checkNumbers " + JSON.stringify(b));
    assert.ok(why.length > 0);
    assert.throws(() => mergeNumbers(b), /^Error: numbers: /, JSON.stringify(b));
    assert.throws(() => mergeNumbers(b), (e) => e.message === "numbers: " + why);
  }
});

test("a non-plain object (class instance) is refused", () => {
  class X { constructor() { this.GSPD = 900; } }
  assert.match(checkNumbers(new X()), /./);
  assert.throws(() => mergeNumbers(new X()), /^Error: numbers: /);
});

test("each override value is read once: the checked value is the merged value", () => {
  // an enumerable getter that answers a legal value first, then a bad one
  let reads = 0;
  const over = {};
  Object.defineProperty(over, "GSPD", {
    enumerable: true,
    get() { reads++; return reads === 1 ? 1000 : 999999; },
  });
  const m = mergeNumbers(over);
  assert.equal(reads, 1, "GSPD read once");
  assert.equal(m.GSPD, 1000, "the merged value is the one that was checked");
});
