// economy-side.test.mjs — economy Task 12: buildEconomySide, the composition
// that turns the economy on (pre-flight F4: it takes the parts buildEconomy
// built, never builds them again).
//  1. it hands back the built parts plus OwnerFees; the parts hear the bus
//     ("report" -> KitBook and MissionCarry, "joined" -> KitBook and
//     MissionCarry);
//  2. start() starts the spawn and the sweep timers once (a second start
//     leaks no timer), stop() clears both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { buildEconomy } = require("../server/compose/economy.cjs");
const { buildEconomySide } = require("../server/compose/economy-side.cjs");
const { OwnerFees } = require("../server/world/owner-fees.cjs");
const { OwnerTempo } = require("../server/world/owner-tempo.cjs");
const { OwnerBait } = require("../server/world/owner-bait.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { MISSION_SWEEP_MS } = require("../src/config/relay-numbers.cjs");
const { DEFAULTS } = await import("../src/config/numbers.js");

// a clock that counts its live intervals
function fakeClock() {
  const live = new Map();
  let next = 0;
  return {
    live,
    now: () => 1000,
    setInterval: (fn, ms) => { const t = { id: ++next, ms, unref() {} }; live.set(t.id, t); return t; },
    clearInterval: (t) => { live.delete(t.id); },
    setTimeout: () => ({ unref() {} }), clearTimeout() {},
  };
}
function build() {
  const events = new RelayEvents(), clock = fakeClock();
  const economy = buildEconomy({ registry: new Map(), queries: { seatLive: () => false }, outcomes: {},
                                 events, timeline: {}, clock, sendX() {}, oPoll: 1, oAhead: 1, cmdMax: 1,
                                 store: {}, wallets: {}, homes: { grid: null }, knowledge: {}, maps: {} });
  const side = buildEconomySide({ economy, records: { recAt: () => null }, homes: { grid: null },
                                  feeOf: (v) => v, send() {}, knowledge: {}, clock,
                                  registry: new Map(), events });
  return { events, clock, economy, side };
}

test("builds all parts and wires report and joined events", () => {
  const { events, economy, side } = build();
  for (const k of ["missionReports", "roomStamps", "kits", "shop", "missionBook", "missionSpawn",
                   "missionCarry", "missionSweep"]) assert.equal(side[k], economy[k], k + " was rebuilt");
  assert.ok(side.ownerFees instanceof OwnerFees);
  assert.ok(side.ownerTempo instanceof OwnerTempo);
  assert.ok(side.ownerBait instanceof OwnerBait);
  assert.equal(side.ownerBait.kits, economy.kits);
  assert.equal(side.ownerTempo.sync, side.tempoSync);
  assert.equal(side.tempoSync.stamps, economy.roomStamps);
  const seen = [];
  side.kits.onReport = (rep) => seen.push(["kits.report", rep.e.k]);
  side.kits.onJoined = (j) => seen.push(["kits.joined", j.cid]);
  side.missionCarry.onReport = (rep) => seen.push(["carry.report", rep.e.k]);
  side.missionCarry.joined = (j) => seen.push(["carry.joined", j.cid]);
  side.tempoSync.onJoin = (r) => seen.push(["tempo.joined", r.code]);
  events.emit("report", { r: {}, tick: 5, e: { k: "spent" } });
  events.emit("joined", { r: { code: "R1" }, seat: 0, cid: "c1" });
  assert.deepEqual(seen, [["kits.report", "spent"], ["carry.report", "spent"],
                          ["kits.joined", "c1"], ["carry.joined", "c1"], ["tempo.joined", "R1"]]);
});

test("start runs the spawn and the sweep once; stop clears them", () => {
  const { clock, side } = build();
  side.start();
  side.start();   // T10 minor: a second start leaks no timer
  assert.deepEqual([...clock.live.values()].map((t) => t.ms).sort((a, b) => a - b),
                   [MISSION_SWEEP_MS, DEFAULTS.MISSION_EVERY_MS].sort((a, b) => a - b));
  side.stop();
  assert.equal(clock.live.size, 0);
  side.start();
  assert.equal(clock.live.size, 2, "a stopped economy does not start again");
  side.stop();
});
