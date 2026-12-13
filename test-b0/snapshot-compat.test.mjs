// snapshot-compat.test.mjs — economy plan, Task 16 (part B): an owned maze
// saved before the economy plan opens. Its snap (record.snap, own.snap) has
// no `paid` in the bombs layer and no mission layer. The fixture
// fixtures/pre-economy-owned-snap.json is what the code at 3712bb5 (the
// plan's start) serialized for an owned 1-hero world (seed 9, the default
// map), with its standard plugin ids of that time. Real RoomSleep, RoomMaps,
// RoomTimeline, core and plugins; fake clock, records, homes, seats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as NewCore from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { RoomSleep } = require("../server/rooms/room-sleep.cjs");
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { newRoom } = require("../server/join/steps-new-room.cjs");
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");
const Maps = require("../tools/maps.cjs");

const OLD = JSON.parse(readFileSync(new URL("./fixtures/pre-economy-owned-snap.json", import.meta.url), "utf8"));
const oldData = () => JSON.parse(JSON.stringify(OLD.data));
const STD_IDS = NewCore.STD_PLUGINS.map((p) => p.id);
// artifacts plan T10 (spec §6.11): the plugin "bombs" is "artifacts" today;
// the fixture's set under today's names (what upgradeRecord gives a custom
// set) and the artifacts layer the fixture's empty bombs layer becomes
const OLD_NOW = OLD.ids.map((id) => (id === "bombs" ? "artifacts" : id));
const EMPTY_ART = { pack: {}, sel: {}, dash: {}, floor: [], bombs: [], flames: [], hit: {}, nextBomb: 0, told: {} };
const setOf = (ids) => NewCore.pluginsFor(ids, NewCore.REGISTRY);
const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => 0, clearInterval: () => {} };
const roomMaps = () => new RoomMaps({ maps: Maps, mazesDir: "", fs: null, catchup: null, coreOf: () => NewCore });
const sleepOf = () => new RoomSleep({
  registry: null, timeline: new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 }),
  clock, records: null, homes: {}, roomMaps: roomMaps(), archive: null, transits: null,
  seats: { seatsChanged: () => {} }, createWorld: NewCore.createWorld, siegeSeats: 8,
  sleepMax: 10, proto: 2,
});
const recOf = (ids, snapData) => ({
  code: "MAZE-OLD", cid: "OWN", ownerSeat: 0, seed: 9, ownedAt: 5, ownedHash: 1,
  snap: { tick: 40, hash: 1, data: snapData }, rules: "00000000", plugins: ids,
  pluginSet: setOf(ids), baseOpts: { mode: "conquest" }, ghosts: 4, map: "", label: "Ann",
});
// the page's restore (loop.js fromSnap) / the catch-up's: createWorld, restore
const restoresIn = (set, data, nHeroes) => {
  const w = NewCore.createWorld({ mode: "conquest", ghosts: 4, layout: Maps.loadMap(Maps.MAPS.default),
                                  plugins: set, seed: 9, nHeroes });
  w.restore(data);
  return w;
};

test("the fixture is the pre-plan shape: no bombs.paid, no mission layer", () => {
  assert.equal(OLD.data.v, 2);
  assert.ok(!OLD.ids.includes("mission"));
  assert.ok(OLD.data.layers.bombs && !("paid" in OLD.data.layers.bombs));
  assert.ok(!("mission" in OLD.data.layers));
});

test("a stored record of the old plugin set with an old snap sleeps again (buildOwnedRoom)", () => {
  const r = sleepOf().buildOwnedRoom(recOf(OLD_NOW, oldData()));
  assert.ok(r, "the old maze's room is built");
  assert.equal(r.N, 8);
  assert.equal(r.sleeping, true);
  assert.equal(r.snap.data.v, 3);
  assert.ok(!("bombs" in r.snap.data.layers));
  assert.deepEqual(r.snap.data.layers.artifacts, EMPTY_ART);
  assert.ok(!("mission" in r.snap.data.layers));
  // the room's snap is a current snap of its set: it restores as is
  assert.equal(restoresIn(setOf(OLD_NOW), r.snap.data, 8).wireHash() >>> 0, r.snap.h);
});

test("a record of today's set with an old snap: bombs layer = artifacts layer, missing mission layer = empty", () => {
  const r = sleepOf().buildOwnedRoom(recOf(STD_IDS, oldData()));
  assert.ok(r, "the old maze's room is built");
  assert.deepEqual(r.snap.data.layers.artifacts, EMPTY_ART);
  assert.deepEqual(r.snap.data.layers.mission, { carry: {}, rescue: {}, safe: {}, parcels: [] });
});

test("MY MAZE on an old snap: the new room's base restores in the page's set", () => {
  const own = recOf(OLD_NOW, oldData());
  const reg = new Map();
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {} },
    records: { ownedBy: () => own }, siegeSeats: 8, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, gameNums: () => ({}), clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => ({ x: 1, y: 1, gen: 1, seed: 9 }) }, cooldowns: {},
    timeline: { pushLog: () => {} }, conquests: { pinGhosts: (r) => { r.worldOpts.ghosts = 4; } },
    seats: { seatsChanged: () => {} },
  };
  const ctx = { ws: { cid: "OWN" }, m: { proto: 2 }, code: "MAZE-OLD", nick0: "Ann", conquest: true,
                mRules: "abcd0123", mSet: setOf(STD_IDS), isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  const r = ctx.r;
  assert.ok(r.sieged);
  assert.deepEqual(r.base.layers.artifacts, EMPTY_ART);
  assert.deepEqual(r.base.layers.mission, { carry: {}, rescue: {}, safe: {}, parcels: [] });
  assert.doesNotThrow(() => restoresIn(r.pluginSet, r.base, r.N));
  // the stored record keeps its snap as it was written
  assert.ok(!("paid" in own.snap.data.layers.bombs));
});

test("upgradeSnap: deterministic, no mutation, a current snap and a foreign shape pass unchanged", () => {
  const set = setOf(STD_IDS);
  const d = oldData();
  const a = upgradeSnap(d, set), b = upgradeSnap(oldData(), set);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual(d, OLD.data);
  // a snap that already has both: the same content
  assert.deepEqual(upgradeSnap(a, set), a);
  // a set without the mission plugin gets no mission layer
  assert.ok(!("mission" in upgradeSnap(oldData(), setOf(OLD_NOW)).layers));
  // not a snap: left for restore to refuse
  for (const x of [null, 3, "s", { v: 2 }]) assert.equal(upgradeSnap(x, set), x);
  // a refused shape stays refused: a bombs layer that is not an object
  const bad = oldData(); bad.layers.bombs = 7;
  assert.equal(upgradeSnap(bad, set).layers.bombs, 7);
});

/* Controller ruling on concern 1: a pre-plan record takes today's standard
   rules and plugin ids at load (record-upgrade.cjs, loadWorld). Real
   loadWorld, MazeRecords, RoomSleep, readPlugins; a fake store. */
const { loadWorld } = require("../server/compose/world-load.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { readPlugins } = require("../server/config/plugins.cjs");
const { roomRules } = require("../server/join/steps-room.cjs");
const { upgradeRecord, PRE_ECONOMY_IDS } = require("../server/world/record-upgrade.cjs");

const STD = readPlugins({}, new URL("..", import.meta.url).pathname);
const OLD_RULES = (3249412582).toString(16);   // a pre-plan rules hex (not today's)
// what the store held before the plan: the record as recToStore wrote it
const storedOld = () => ({
  code: "MAZE-OLD", cid: "OWN", ownerSeat: 0, seed: 9, ownedAt: 5, ownedHash: 1,
  snap: { tick: 40, hash: 1, data: oldData() }, rules: OLD_RULES, plugins: OLD.ids.slice(),
  baseOpts: { mode: "conquest" }, ghosts: 4, map: "", label: "Ann",
});
// one relay start on `stored`: the registry it builds and the records it writes
async function startOn(stored, std = STD) {
  const puts = [];
  const store = { loadAll: async () => ({ squares: [], records: stored, known: {}, wallets: {} }),
                  loadProfiles: async () => ({}),
                  putRecord: async (rec) => { puts.push(JSON.parse(JSON.stringify(rec))); } };
  const records = new MazeRecords({ store, homeMax: 10, onStoreErr: () => () => {}, homeSq: () => null });
  const reg = new Map();
  const nop = { load: () => {} };
  const was = console.log;
  console.log = () => {};
  try {
    await loadWorld({ store, homes: { load: () => {}, grid: null }, records, knowledge: nop, wallets: nop,
                      profiles: nop, registry: reg, roomSleep: sleepOf(),
                      vacancy: { ownersOfflineFrom: () => {} }, clock, pluginsOf: STD.pluginsOf,
                      storeLabel: "x", std });
  } finally { console.log = was; }
  return { reg, records, puts };
}

test("an old record is joinable by an attacker on today's rules (loadWorld upgrades it)", async () => {
  assert.notEqual(OLD_RULES, STD.stdRulesHex);
  const { reg, records, puts } = await startOn([storedOld()]);
  const r = reg.get("MAZE-OLD");
  assert.ok(r, "the old maze sleeps on its record");
  assert.equal(r.rules, STD.stdRulesHex);
  assert.deepEqual(r.plugins, STD.stdIds);
  assert.deepEqual(r.snap.data.layers.mission, { carry: {}, rescue: {}, safe: {}, parcels: [] });
  // the join's room check: today's page is let in, the old hex is not
  assert.equal(roomRules.run({ r, mRules: STD.stdRulesHex, code: "MAZE-OLD", m: { t: "join" } }), null);
  assert.ok(roomRules.run({ r, mRules: OLD_RULES, code: "MAZE-OLD", m: { t: "join" } }).refuse);
  // the record is upgraded in memory and stored so (the store saves on change)
  assert.equal(records.get("MAZE-OLD").rules, STD.stdRulesHex);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].rules, STD.stdRulesHex);
  assert.deepEqual(puts[0].plugins, STD.stdIds);
  assert.ok(!("pluginSet" in puts[0]));
});

test("a restart after the owner plays the old maze still rebuilds its sleeping room", async () => {
  const first = await startOn([storedOld()]);
  // the owner played it today: the accepted snap is of today's set (a mission layer)
  const today = NewCore.createWorld({ mode: "conquest", ghosts: 4, owned: true,
                                      layout: Maps.loadMap(Maps.MAPS.default),
                                      plugins: STD.pluginsOf(STD.stdIds), seed: 9, nHeroes: 1 });
  const played = { ...first.puts[0], snap: { tick: 90, hash: 1, data: JSON.parse(today.serialize()) } };
  assert.ok("mission" in played.snap.data.layers);
  const again = await startOn([played]);
  assert.ok(again.reg.get("MAZE-OLD"), "the room is built again after the restart");
  assert.equal(again.reg.get("MAZE-OLD").rules, STD.stdRulesHex);
  assert.equal(again.puts.length, 0, "an upgraded record is not written again");
  // the same snap on a record that kept the old set is refused (what the upgrade prevents)
  const kept = { ...storedOld(), snap: played.snap };
  assert.equal((await startOn([kept], null)).reg.get("MAZE-OLD"), undefined);
});

test("upgradeRecord: only the pre-plan standard set; pure; others come back as they are", () => {
  assert.deepEqual([...PRE_ECONOMY_IDS], OLD.ids);
  const old = storedOld();
  const a = upgradeRecord(old, STD), b = upgradeRecord(storedOld(), STD);
  assert.deepEqual(a, b);
  assert.equal(old.rules, OLD_RULES);
  assert.deepEqual(old.plugins, OLD.ids);
  assert.equal(a.snap, old.snap, "the snap is left for upgradeSnap");
  const same = (rec) => assert.equal(upgradeRecord(rec, STD), rec);
  same({ ...storedOld(), plugins: STD.stdIds.slice(), rules: STD.stdRulesHex });  // today's set
  // classic, custom, other order: the ids stay, with their own rules of today
  const own = (plugins) => ({ ...storedOld(), plugins, rules: STD.rulesOf(plugins) });
  same(own(["core-cmds"]));
  same(own(OLD_NOW.filter((id) => id !== "portals")));
  same(own([...OLD_NOW].reverse()));
  // artifacts T10: a custom set naming "bombs" is renamed, with its set's rules
  const custom = upgradeRecord({ ...storedOld(), plugins: OLD.ids.filter((id) => id !== "portals") }, STD);
  assert.deepEqual(custom.plugins, OLD_NOW.filter((id) => id !== "portals"));
  assert.equal(custom.rules, STD.rulesOf(custom.plugins));
  same({ ...storedOld(), rules: undefined });                                      // no rules
  same(null);
  assert.equal(upgradeRecord(old, null), old);
});

/* Fix round 1 (C1): the owner's page gets the record's snap as it is
   ({t:"home"}) and runs loop.js fromSnap on it: makeWorld(seed, SIEGE_SEATS,
   the welcome's rules) (src/app/rules.js worldMaker), restore, wireHash ===
   snap.hash, mode "owned", rebase. The upgraded old record's snap must pass
   that (no owned.snapMismatch fallback) and be the relay's base. */
const { WorldQueries } = require("../server/world/world-queries.cjs");
const { worldMaker } = await import("../src/app/rules.js");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

test("MY MAZE on an upgraded old record: the page's fromSnap restores the {t:\"home\"} snap and its hash matches", async () => {
  const { records } = await startOn([storedOld()]);
  const own = records.get("MAZE-OLD");
  const sq = { x: 1, y: 1, gen: 1, seed: 9, code: "MAZE-OLD", form: "" };
  // {t:"home"} as the relay sends it to the owner
  let home = null;
  new WorldQueries({ homes: { placeHome: () => sq }, records: { ownedBy: () => own }, knowledge: {}, wallets: {} })
    .onHome({ cid: "OWN", send: (s) => { home = JSON.parse(s); } });
  assert.ok(home.owned && home.snap, "the home carries the record's snap");
  // MY MAZE: the room the welcome describes (its seed, worldOpts, plugin ids) and its base
  const reg = new Map();
  const log = [];
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {} },
    records: { ownedBy: () => own }, siegeSeats: SIEGE_SEATS, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, gameNums: () => ({}), clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => sq }, cooldowns: {},
    timeline: { pushLog: (r, e) => log.push(e) }, conquests: { pinGhosts: (r) => { r.worldOpts.ghosts = 4; } },
    seats: { seatsChanged: () => {} },
  };
  const ctx = { ws: { cid: "OWN" }, m: { proto: 2, worldOpts: { mode: "conquest" } }, code: "MAZE-OLD",
                nick0: "Ann", conquest: true, mRules: STD.stdRulesHex, mSet: STD.pluginsOf(STD.stdIds),
                isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  const r = ctx.r;
  // the page's fromSnap steps (loop.js), with its own world maker
  const makeWorld = worldMaker({ core: NewCore, shell: { mapOpts: () => ({ layout: Maps.loadMap(Maps.MAPS.default) }) },
                                 registry: NewCore.REGISTRY });
  const w = makeWorld(r.seed, SIEGE_SEATS, { ...r.worldOpts, plugins: r.plugins });
  w.restore(home.snap.data);
  assert.equal(w.wireHash() >>> 0, home.snap.hash >>> 0, "the page's hash check");
  assert.equal(w.mode, "owned");
  assert.doesNotThrow(() => w.rebase());
  // one world for every seat: the relay's base and the BASE hash are the home's
  assert.deepEqual(r.base, home.snap.data);
  assert.equal(log.find((e) => e.t === "BASE").hash >>> 0, home.snap.hash >>> 0);
  // the old maze is kept, not a clean one: the upgraded snap is the old data
  assert.deepEqual(upgradeSnap(oldData(), r.pluginSet), home.snap.data);
});
