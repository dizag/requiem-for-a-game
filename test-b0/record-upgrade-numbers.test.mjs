// record-upgrade-numbers.test.mjs — a conquered maze won before a game
// number changed (config.json: hero / ghost speed, 2026-12-06) opens to an
// attacker on today's page. Its record kept the rules hex of the old
// numbers; the sleeping room built from it refused every join
// (refused.rules) for good. upgradeRecord gives a record the hex its own
// plugin ids have today; loadWorld stores it. Real loadWorld, MazeRecords,
// RoomSleep, RoomMaps, readPlugins, core; a fake store and clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as NewCore from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { RoomSleep } = require("../server/rooms/room-sleep.cjs");
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { loadWorld } = require("../server/compose/world-load.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { readPlugins, rulesHexOf } = require("../server/config/plugins.cjs");
const { roomRules } = require("../server/join/steps-room.cjs");
const { upgradeRecord } = require("../server/world/record-upgrade.cjs");
const Maps = require("../tools/maps.cjs");

const STD = readPlugins({}, new URL("..", import.meta.url).pathname);
// the speeds before commit 8c1509f, in the numbers' internal names
const OLD_NUMBERS = { HERO_PACE: 400, HERO_BY: 8, HERO_MIN: 255, GHOST_PACE: 465, GHOST_BY: 11, GHOST_MIN: 280 };
const OLD_RULES = "0badc0de";                    // the hex of other numbers
const worldOf = (numbers) => NewCore.createWorld({
  mode: "conquest", ghosts: 4, owned: true, layout: Maps.loadMap(Maps.MAPS.default),
  plugins: STD.pluginsOf(STD.stdIds), seed: 9, nHeroes: 1, numbers });
// a maze played under the old speeds, as its record's snap holds it
function oldSnap() {
  const w = worldOf(OLD_NUMBERS);
  for (let t = 0; t < 200; t++) w.stepTick();
  return { tick: w.tick, hash: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) };
}
const stored = (over = {}) => ({
  code: "MAZE-NUM", cid: "OWN", ownerSeat: 0, seed: 9, ownedAt: 5, ownedHash: 1, snap: oldSnap(),
  rules: OLD_RULES, plugins: STD.stdIds.slice(), baseOpts: { mode: "conquest" }, ghosts: 4, map: "",
  label: "Ann", ...over });

const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => 0, clearInterval: () => {} };
const sleepOf = () => new RoomSleep({
  registry: null, timeline: new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 }),
  clock, records: null, homes: {}, roomMaps: new RoomMaps({ maps: Maps, mazesDir: "", fs: null, catchup: null, coreOf: () => NewCore }), archive: null, transits: null,
  seats: { seatsChanged: () => {} }, createWorld: NewCore.createWorld, siegeSeats: 8,
  sleepMax: 10, proto: 2,
});
async function startOn(recs) {
  const puts = [];
  const store = { loadAll: async () => ({ squares: [], records: recs, known: {}, wallets: {} }),
                  loadProfiles: async () => ({}),
                  putRecord: async (rec) => { puts.push(JSON.parse(JSON.stringify(rec))); } };
  const records = new MazeRecords({ store, homeMax: 10, onStoreErr: () => () => {}, homeSq: () => null });
  const reg = new Map(), nop = { load: () => {} };
  const was = console.log;
  console.log = () => {};
  try {
    await loadWorld({ store, homes: { load: () => {}, grid: null }, records, knowledge: nop, wallets: nop,
                      profiles: nop, registry: reg, roomSleep: sleepOf(),
                      vacancy: { ownersOfflineFrom: () => {} }, clock, pluginsOf: STD.pluginsOf,
                      storeLabel: "x", std: STD });
  } finally { console.log = was; }
  return { reg, records, puts };
}

test("the rules hex follows the numbers (why an old record's hex is stale)", () => {
  const set = STD.pluginsOf(STD.stdIds);
  assert.equal(rulesHexOf(set), STD.stdRulesHex);
  const other = (NewCore.sessionHash(NewCore.loadPlugins(set), { HERO_PACE: 400 }) >>> 0)
    .toString(16).padStart(8, "0");
  assert.notEqual(other, STD.stdRulesHex);
});

test("upgradeRecord: a record with today's ids and another hex takes today's hex", () => {
  const rec = stored();
  const up = upgradeRecord(rec, STD);
  assert.notEqual(up, rec);
  assert.equal(up.rules, STD.stdRulesHex);
  assert.deepEqual(up.plugins, STD.stdIds);
  assert.equal(up.snap, rec.snap, "the snap is not touched");
  assert.equal(rec.rules, OLD_RULES, "pure: the input is as it was");
  assert.equal(upgradeRecord(up, STD), up, "once: today's record is the same object");
  // a custom set: the hex of ITS ids, not the standard one
  const ids = STD.stdIds.filter((id) => id !== "portals");
  const custom = upgradeRecord(stored({ plugins: ids }), STD);
  assert.equal(custom.rules, STD.rulesOf(ids));
  assert.notEqual(custom.rules, STD.stdRulesHex);
  // its own numbers (worldOpts.numbers) stay with the maze
  const fast = upgradeRecord(stored({ baseOpts: { mode: "conquest", numbers: { HERO_PACE: 300 } } }), STD);
  assert.deepEqual(fast.baseOpts, { mode: "conquest", numbers: { HERO_PACE: 300 } });
  // left as they are: no rules, ids that are not a list, an id the relay does not know
  const same = (r) => assert.equal(upgradeRecord(r, STD), r);
  same(stored({ rules: undefined }));
  same(stored({ plugins: undefined }));
  same(stored({ plugins: ["core-cmds", "no-such-plugin"] }));
});

test("a snap of the old numbers restores to the same hash under today's", () => {
  const snap = oldSnap();
  const now = worldOf(undefined);
  now.restore(snap.data);
  assert.equal(now.wireHash() >>> 0, snap.hash);
});

test("after a number change the conquered maze lets today's attacker in (loadWorld)", async () => {
  const { reg, records, puts } = await startOn([stored()]);
  const r = reg.get("MAZE-NUM");
  assert.ok(r, "the maze sleeps on its record");
  assert.equal(r.rules, STD.stdRulesHex);
  assert.equal(roomRules.run({ r, mRules: STD.stdRulesHex, code: "MAZE-NUM", m: { t: "join" } }), null);
  assert.equal(roomRules.run({ r, mRules: OLD_RULES, code: "MAZE-NUM", m: { t: "join" } }).refuse, "refused.rules");
  assert.equal(records.get("MAZE-NUM").rules, STD.stdRulesHex);
  assert.equal(puts.length, 1, "stored once with today's hex");
  assert.equal(puts[0].rules, STD.stdRulesHex);
  // the next start: nothing to upgrade, nothing written
  const again = await startOn([puts[0]]);
  assert.equal(again.reg.get("MAZE-NUM").rules, STD.stdRulesHex);
  assert.equal(again.puts.length, 0);
});
