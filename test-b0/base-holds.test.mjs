// base-holds.test.mjs — economy T16: a woken round's SeatMarks start with the
// seats whose hero holds nothing of the kind in the round's base snapshot
// (base-holds.cjs kitClearIn / carryClearIn); an unreadable base marks none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { kitClearIn, carryClearIn } = require("../server/mission/base-holds.cjs");
const { SeatMarks } = require("../server/mission/seat-marks.cjs");

// artifacts T7 (T9 replaces): the paid bombs {seat: n} are a bombs slot of
// the seat's pack in the artifacts layer (the bombs layer is gone)
const packOfPaid = (paid) => Object.fromEntries(Object.entries(paid)
  .map(([seat, n]) => [seat, [{ type: "bombs", count: n, left: null, hp: null }]]));
const base = ({ paid = {}, rescue = {}, safe = {}, carry = {} } = {}) =>
  ({ v: 2, layers: { artifacts: { pack: packOfPaid(paid), sel: {}, dash: {}, floor: [], bombs: [],
                                  flames: [], hit: {}, nextBomb: 0 },
                     mission: { carry, rescue, safe, parcels: [] } } });

test("kitClearIn: no paid, no rescue, no safe window", () => {
  assert.equal(kitClearIn(base(), 0), true);
  assert.equal(kitClearIn(base({ paid: { 0: 2 } }), 0), false);
  assert.equal(kitClearIn(base({ paid: { 0: 2 } }), 1), true);
  assert.equal(kitClearIn(base({ rescue: { 1: 1 } }), 1), false);
  assert.equal(kitClearIn(base({ safe: { 2: 0 } }), 2), false);   // a safe end tick, even 0
  assert.equal(kitClearIn(base({ paid: { 3: 0 } }), 3), true);
  for (const b of [undefined, null, "snap", {}, { layers: {} }, { layers: { artifacts: {}, mission: {} } }, { layers: { bombs: { paid: {} }, mission: {} } }])
    assert.equal(kitClearIn(b, 0), false, JSON.stringify(b));
});

test("carryClearIn: no package", () => {
  assert.equal(carryClearIn(base(), 0), true);
  assert.equal(carryClearIn(base({ carry: { 0: 1 } }), 0), false);
  assert.equal(carryClearIn(base({ carry: { 0: 1 } }), 1), true);
  for (const b of [undefined, "snap", { layers: { mission: {} } }]) assert.equal(carryClearIn(b, 0), false);
});

test("SeatMarks: a woken round starts with its base's clear seats; fresh rounds all; no reader none", () => {
  const woken = { N: 3, cmds: new Map(), baseAt: 40, base: base({ paid: { 1: 1 } }) };
  const kit = new SeatMarks(kitClearIn);
  assert.deepEqual([0, 1, 2].map((s) => kit.has(woken, s)), [true, false, true]);
  const fresh = { N: 2, cmds: new Map(), base: base({ paid: { 0: 1 } }) };
  assert.deepEqual([0, 1].map((s) => kit.has(fresh, s)), [true, true]);
  const plain = new SeatMarks();
  const woken2 = { ...woken, cmds: new Map() };
  assert.deepEqual([0, 1, 2].map((s) => plain.has(woken2, s)), [false, false, false]);
  // decided at the first look: a later base does not change the round
  woken.base = base();
  assert.equal(kit.has(woken, 1), false);
});
