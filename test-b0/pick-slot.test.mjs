// pick-slot.test.mjs — owner 2026-12-08: a backpack slot is picked directly;
// on the wire that is (to - from) mod n "next" codes (src/app/pick-slot.js).
import { test } from "node:test";
import assert from "node:assert/strict";

const { nextsTo } = await import("../src/app/pick-slot.js");
const { NET_Q_MAX } = await import("../src/app/loop-rules.js");

test("nextsTo: forward, round the end, already there", () => {
  assert.equal(nextsTo(0, 2, 4), 2);
  assert.equal(nextsTo(3, 1, 4), 2, "3 -> 0 -> 1");
  assert.equal(nextsTo(1, 1, 4), 0);
});

test("nextsTo: a bad or stale pick sends nothing; a stale selection counts from 0", () => {
  assert.equal(nextsTo(0, 4, 4), 0, "slot past the end");
  assert.equal(nextsTo(0, 1, 1), 0, "one slot: nothing to pick");
  assert.equal(nextsTo(0, -1, 3), 0);
  assert.equal(nextsTo(0, 1.5, 3), 0);
  assert.equal(nextsTo(9, 2, 3), 2, "selection past the end reads as 0");
});

test("nextsTo never asks for more codes than the net queue holds", () => {
  assert.equal(nextsTo(0, 15, 16), Math.min(15, NET_Q_MAX));
});
