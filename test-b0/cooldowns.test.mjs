// cooldowns.test.mjs — SOLID split Task 6: Cooldowns (ATTACK_COOL and the
// coolTicks clamp). Fake clock, records and timeline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Cooldowns } = require("../server/transit/cooldowns.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");

const COOL_MS = 1000;
const make = ({ attackers = 0, attacks = true } = {}) => {
  const clock = { t: 0, now: () => clock.t };
  const logs = [];
  const cooldowns = new Cooldowns({
    clock, min: RelayNumbers.COOL_MIN, max: RelayNumbers.COOL_MAX, coolMs: COOL_MS,
    records: { ownedRec: (r) => (r.owned ? {} : null) },
    timeline: { pushLog: (r, e) => logs.push(e) },
    seatAttacks: () => attacks, attackersIn: () => attackers,
  });
  return { cooldowns, clock, logs };
};
const room = () => ({ code: "MZ1", owner: "cid-O", owned: true, seq: 0 });

test("cool is clamped to COOL_MIN..COOL_MAX", () => {
  const { cooldowns } = make();
  assert.equal(cooldowns.coolTicksOf(1), RelayNumbers.COOL_MIN);
  assert.equal(cooldowns.coolTicksOf(RelayNumbers.COOL_MAX + 1), RelayNumbers.COOL_MAX);
  assert.equal(cooldowns.coolTicksOf(300), 300);
});

test("coolLeft counts down with the clock", () => {
  const { cooldowns, clock, logs } = make();
  const r = room();
  clock.t = 100;
  cooldowns.coolSeat(r, "cid-A", 0, false, 1);
  assert.deepEqual(logs, [{ q: 1, t: "COOL", ms: COOL_MS }]);
  assert.equal(cooldowns.coolLeft(r, "cid-A"), COOL_MS);
  clock.t = 600;
  assert.equal(cooldowns.coolLeft(r, "cid-A"), 500);
  clock.t = 5000;
  assert.equal(cooldowns.coolLeft(r, "cid-A"), 0);
  assert.equal(cooldowns.coolLeft(r, "cid-B"), 0);
  assert.equal(cooldowns.coolLeft(r, ""), 0);
});

test("the owner's peaceful exit with no attackers is not cooled; a non-attack seat never", () => {
  const a = make();
  a.cooldowns.coolSeat(room(), "cid-O", 0, false, 0);
  assert.equal(a.cooldowns.coolLeft(room(), "cid-O"), 0);
  a.cooldowns.coolSeat(room(), "cid-O", 0, true, 0);         // died: cooled
  assert.equal(a.cooldowns.coolLeft(room(), "cid-O"), COOL_MS);
  const b = make({ attacks: false });
  b.cooldowns.coolSeat(room(), "cid-A", 0, true, 1);
  assert.equal(b.cooldowns.coolLeft(room(), "cid-A"), 0);
  assert.deepEqual(b.logs, []);
});
