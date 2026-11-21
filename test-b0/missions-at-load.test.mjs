// missions-at-load.test.mjs — economy final review M1: at the relay's
// start (loadWorld) a floor / drop mission whose room code is not in the
// registry turns "lost" (placed again on that code's next join); the
// others stay as stored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { loadWorld } = require("../server/compose/world-load.cjs");

const clock = { now: () => 1000 };
const mission = (id, where, code, extra = {}) =>
  ({ id, from: { x: 0, y: 0 }, dest: { x: 3, y: 0 }, dist: 3, reward: 300, until: 600000, where, code,
     cell: { x: 4, y: 5 }, hint: { x: 4, y: 5 }, cid: null, seat: null, handUntil: null, ...extra });

test("M1: loadWorld turns floor / drop missions of rooms not in the registry lost", async () => {
  const stored = {
    gone: mission("gone", "floor", "OLD"),
    dropGone: mission("dropGone", "drop", "OLD", { seat: 1 }),
    sleeps: mission("sleeps", "floor", "MAZE-1"),
    carried: mission("carried", "carried", "OLD", { cell: null, cid: "p1", seat: 0 }),
  };
  const ops = [];
  const store = { loadAll: async () => ({ squares: [], records: [], known: {}, wallets: {} }),
                  loadProfiles: async () => ({}), loadMissions: async () => stored,
                  commit: async (o) => { ops.push(...o); } };
  const book = new MissionBook({ store, clock });
  const nop = { load: () => {} };
  const was = console.log;
  console.log = () => {};
  try {
    await loadWorld({ store, homes: nop, records: nop, knowledge: nop, wallets: nop, profiles: nop,
                      registry: { has: (c) => c === "MAZE-1" }, roomSleep: {},
                      vacancy: { ownersOfflineFrom: () => {} }, clock, pluginsOf: () => null,
                      storeLabel: "x", missions: book });
  } finally { console.log = was; }
  assert.equal(book.get("gone").where, "lost");
  assert.equal(book.get("gone").cell, null);
  assert.equal(book.get("gone").code, "OLD");
  assert.equal(book.get("dropGone").where, "lost");
  assert.equal(book.get("dropGone").seat, null);
  assert.equal(book.get("sleeps").where, "floor");
  assert.equal(book.get("carried").where, "carried");
  assert.deepEqual(ops.map((o) => o.m && o.m.id).sort(), ["dropGone", "gone"]);
});
