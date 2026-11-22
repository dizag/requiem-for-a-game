// artifacts-pack.test.mjs — artifacts T4: the backpack slot operations
// (src/plugins/artifacts/pack.js) against the real CATALOG
// (bombs count 3 max 10, shield hp 5, speed durTicks 400).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../src/plugins/artifacts/catalog.js";
import { fresh, addTo, spendOne, nextSel, clampSel, tickSlot, absorb, turnOn } from "../src/plugins/artifacts/pack.js";

const cat = CATALOG;

test("fresh gives full values, null where the type has none", () => {
  assert.deepEqual(fresh(cat, "bombs"), { left: null, hp: null });
  assert.deepEqual(fresh(cat, "jump"), { left: null, hp: null });
  assert.deepEqual(fresh(cat, "shield"), { left: cat.types.shield.durTicks, hp: 5 });
  assert.deepEqual(fresh(cat, "speed"), { left: cat.types.speed.durTicks, hp: null });
  // life's hp is a heal amount (catalog row), not a slot durability
  assert.deepEqual(fresh(cat, "life"), { left: null, hp: null });
});

test("stacks same type", () => {
  const slots = [];
  assert.equal(addTo(slots, cat, "jump", 1), 0);
  assert.equal(addTo(slots, cat, "jump", 1), 0);
  assert.deepEqual(slots, [{ type: "jump", count: 2, left: null, hp: null, on: false }]);
});

test("caps at max and returns leftover", () => {
  const slots = [];
  assert.equal(addTo(slots, cat, "bombs", 9), 0);
  assert.equal(addTo(slots, cat, "bombs", 3), 2);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].count, 10);
  assert.equal(addTo(slots, cat, "bombs", 3), 3);
  assert.equal(slots[0].count, 10);
});

test("pickup order", () => {
  const slots = [];
  addTo(slots, cat, "speed", 1);
  addTo(slots, cat, "bombs", 3);
  addTo(slots, cat, "shield", 1);
  addTo(slots, cat, "speed", 1);
  assert.deepEqual(slots.map((s) => s.type), ["speed", "bombs", "shield"]);
  assert.equal(slots[0].count, 2);
});

test("dropped pile values only set the piece of an empty slot", () => {
  const slots = [];
  addTo(slots, cat, "shield", 2, 7, 3);
  assert.deepEqual(slots[0], { type: "shield", count: 2, left: 7, hp: 3, on: false });
  addTo(slots, cat, "shield", 1, 1, 1);
  assert.deepEqual(slots[0], { type: "shield", count: 3, left: 7, hp: 3, on: false });
});

test("spend removes empty slot", () => {
  const slots = [];
  addTo(slots, cat, "jump", 2);
  addTo(slots, cat, "bombs", 3);
  spendOne(slots, 0, cat);
  assert.equal(slots[0].count, 1);
  spendOne(slots, 0, cat);
  assert.deepEqual(slots.map((s) => s.type), ["bombs"]);
});

test("timed piece rolls over", () => {
  const slots = [];
  addTo(slots, cat, "speed", 2);
  const dur = cat.types.speed.durTicks;
  for (let t = 0; t < dur - 1; t++) tickSlot(slots, 0, cat);
  assert.equal(slots[0].left, 1);
  assert.equal(slots[0].count, 2);
  tickSlot(slots, 0, cat);
  assert.equal(slots[0].count, 1);
  assert.equal(slots[0].left, dur);
});

test("tickSlot leaves an untimed slot alone", () => {
  const slots = [];
  addTo(slots, cat, "bombs", 3);
  tickSlot(slots, 0, cat);
  assert.deepEqual(slots[0], { type: "bombs", count: 3, left: null, hp: null, on: false });
});

test("shield absorbs then breaks", () => {
  const slots = [];
  addTo(slots, cat, "shield", 1);
  assert.equal(slots[0].hp, 5);
  assert.equal(absorb(slots, 0, cat, 2), 0);
  assert.equal(slots[0].hp, 3);
  assert.equal(absorb(slots, 0, cat, 2), 0);
  assert.equal(slots[0].hp, 1);
  assert.equal(absorb(slots, 0, cat, 2), 1);
  assert.equal(slots.length, 0);
});

test("a broken piece does not pass the rest to the next piece", () => {
  const slots = [];
  addTo(slots, cat, "shield", 2);
  slots[0].hp = 1;
  assert.equal(absorb(slots, 0, cat, 2), 1);
  assert.deepEqual(slots[0], { type: "shield", count: 1, left: cat.types.shield.durTicks, hp: 5, on: false });
});

test("absorb with no durability takes nothing", () => {
  const slots = [];
  addTo(slots, cat, "life", 1);
  assert.equal(absorb(slots, 0, cat, 2), 2);
  assert.equal(slots[0].count, 1);
});

test("sel stays valid after spend", () => {
  assert.equal(clampSel([], 3), 0);
  const two = [];
  addTo(two, cat, "jump", 1);
  addTo(two, cat, "bombs", 3);
  assert.equal(clampSel(two, 5), 1);
  assert.equal(clampSel(two, 0), 0);
  assert.equal(nextSel([], 0), 0);
  assert.equal(nextSel(two, 0), 1);
  assert.equal(nextSel(two, 1), 0);
  spendOne(two, 1, cat); spendOne(two, 1, cat); spendOne(two, 1, cat);
  assert.equal(two.length, 1);
  assert.equal(clampSel(two, 1), 0);
  assert.equal(nextSel(two, 0), 0);
});

// follow-up 2026-11-22: a timed slot starts only by hand
test("turnOn: on once; a second call does nothing", () => {
  const slots = [];
  addTo(slots, cat, "speed", 2);
  assert.equal(slots[0].on, false, "a new slot starts off");
  assert.equal(turnOn(slots, 0), true);
  assert.equal(slots[0].on, true);
  assert.equal(turnOn(slots, 0), false);
  addTo(slots, cat, "speed", 1);
  assert.equal(slots[0].on, true, "stacking keeps the current piece on");
  spendOne(slots, 0, cat);
  assert.equal(slots[0].on, false, "the next piece starts off");
});
