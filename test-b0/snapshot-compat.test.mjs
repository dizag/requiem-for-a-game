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
  const r = sleepOf().buildOwnedRoom(recOf(OLD.ids, oldData()));
  assert.ok(r, "the old maze's room is built");
  assert.equal(r.N, 8);
  assert.equal(r.sleeping, true);
  assert.deepEqual(r.snap.data.layers.bombs.paid, {});
  assert.ok(!("mission" in r.snap.data.layers));
  // the room's snap is a current snap of its set: it restores as is
  assert.equal(restoresIn(setOf(OLD.ids), r.snap.data, 8).wireHash() >>> 0, r.snap.h);
});

test("a record of today's set with an old snap: missing paid = 0, missing mission layer = empty", () => {
  const r = sleepOf().buildOwnedRoom(recOf(STD_IDS, oldData()));
  assert.ok(r, "the old maze's room is built");
  assert.deepEqual(r.snap.data.layers.bombs.paid, {});
  assert.deepEqual(r.snap.data.layers.mission, { carry: {}, rescue: {}, safe: {}, parcels: [] });
});

test("MY MAZE on an old snap: the new room's base restores in the page's set", () => {
  const own = recOf(OLD.ids, oldData());
  const reg = new Map();
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {} },
    records: { ownedBy: () => own }, siegeSeats: 8, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => ({ x: 1, y: 1, gen: 1, seed: 9 }) }, cooldowns: {},
    timeline: { pushLog: () => {} }, conquests: { pinGhosts: (r) => { r.worldOpts.ghosts = 4; } },
    seats: { seatsChanged: () => {} },
  };
  const ctx = { ws: { cid: "OWN" }, m: { proto: 2 }, code: "MAZE-OLD", nick0: "Ann", conquest: true,
                mRules: "abcd0123", mSet: setOf(STD_IDS), isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  const r = ctx.r;
  assert.ok(r.sieged);
  assert.deepEqual(r.base.layers.bombs.paid, {});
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
  assert.ok(!("mission" in upgradeSnap(oldData(), setOf(OLD.ids)).layers));
  // not a snap: left for restore to refuse
  for (const x of [null, 3, "s", { v: 2 }]) assert.equal(upgradeSnap(x, set), x);
  // a refused shape stays refused: a bombs layer that is not an object
  const bad = oldData(); bad.layers.bombs = 7;
  assert.equal(upgradeSnap(bad, set).layers.bombs, 7);
});
