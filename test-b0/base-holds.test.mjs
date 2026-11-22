// base-holds.test.mjs — economy T16: a woken round's SeatMarks start with the
// seats whose hero holds nothing of the kind in the round's base snapshot
// (base-holds.cjs kitClearIn / carryClearIn); an unreadable base marks none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { kitClearIn, carryClearIn } = require("../server/mission/base-holds.cjs");
const { SeatMarks } = require("../server/mission/seat-marks.cjs");

// artifacts T9: the kit is the seat's backpack (the artifacts layer's
// pack, {seat: slots}); `paid` {seat: n} is a bombs slot of n
const slot = (type, count, left = null, hp = null) => ({ type, count, left, hp });
const packOfPaid = (paid) => Object.fromEntries(Object.entries(paid)
  .map(([seat, n]) => [seat, [slot("bombs", n)]]));
// artifacts T10: heroes 0..3 on the actors layer, hp 5 (HERO_HP) unless `hp` {seat: n}
const heroes = (hp) => [0, 1, 2, 3].map((id) => ({ id, hp: hp[id] ?? 5 }));
const base = ({ paid = {}, pack = packOfPaid(paid), rescue = {}, safe = {}, carry = {}, floor = [],
                sel = {}, hp = {} } = {}) =>
  ({ v: 3, layers: { actors: { he: heroes(hp) },
                     artifacts: { pack, sel, dash: {}, floor, bombs: [],
                                  flames: [], hit: {}, nextBomb: 0, told: {} },
                     mission: { carry, rescue, safe, parcels: [] } } });

test("kitClearIn: an empty pack, no rescue, no safe window", () => {
  assert.equal(kitClearIn(base(), 0), true);
  assert.equal(kitClearIn(base({ paid: { 0: 2 } }), 0), false);
  assert.equal(kitClearIn(base({ paid: { 0: 2 } }), 1), true);
  assert.equal(kitClearIn(base({ rescue: { 1: 1 } }), 1), false);
  assert.equal(kitClearIn(base({ safe: { 2: 0 } }), 2), false);   // a safe end tick, even 0
  assert.equal(kitClearIn(base({ pack: { 3: [] } }), 3), true);
  assert.equal(kitClearIn(base({ pack: { 0: [slot("shield", 1, 9, 5)] } }), 0), false, "any artifact is kit");
  // artifacts T10: a zero kit also sets hp HERO_HP and sel 0
  assert.equal(kitClearIn(base({ hp: { 0: 3 } }), 0), false, "a hurt hero is not clear");
  assert.equal(kitClearIn(base({ hp: { 0: 3 } }), 1), true);
  assert.equal(kitClearIn(base({ sel: { 2: 1 } }), 2), false, "a selected slot is not clear");
  assert.equal(kitClearIn(base({ sel: { 2: 0 } }), 2), true);
  const noHeroes = base(); delete noHeroes.layers.actors;
  assert.equal(kitClearIn(noHeroes, 0), false, "no hero: unreadable");
  // a pile on the floor is nobody's kit
  assert.equal(kitClearIn(base({ floor: [{ key: 5005, ...slot("bombs", 3) }] }), 0), true);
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
