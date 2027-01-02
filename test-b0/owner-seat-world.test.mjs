// owner-seat-world.test.mjs — owner 2027-01-02: "I attack a maze and its guards are mine". The guards
// obey the world's ownerSeat; the relay keeps r.ownerSeat for the owner. A maze won from seat 1 with no
// snap yet wakes as the clean world, whose owner seat is 0; a maze that changed hands just before all
// left keeps the last owner's snap. The record's number then names another seat than the world, and the
// first stranger got the world's owner seat. The world decides: the room takes the seat from it.
// Real RoomSleep, RoomMaps, SeatQueries, newRoom, core; a fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as Core from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { RoomSleep } = require("../server/rooms/room-sleep.cjs");
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { readPlugins } = require("../server/config/plugins.cjs");
const { newRoom } = require("../server/join/steps-new-room.cjs");
const Maps = require("../tools/maps.cjs");

const SEATS = 4;
const STD = readPlugins({}, new URL("..", import.meta.url).pathname);
const SET = STD.pluginsOf(STD.stdIds);
const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => 0, clearInterval: () => {} };
const sleep = new RoomSleep({
  registry: null, timeline: new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 }),
  clock, records: null, homes: {}, archive: null, transits: null, createWorld: Core.createWorld,
  roomMaps: new RoomMaps({ maps: Maps, mazesDir: "", fs: null, catchup: null, coreOf: () => Core }),
  seats: { seatsChanged: () => {} }, siegeSeats: SEATS, sleepMax: 10, proto: 2 });
const queries = Object.create(SeatQueries.prototype);

// a calm owned maze whose world belongs to `seat`, as a record's snap holds it
function snapOf(seat) {
  const w = Core.createWorld({ mode: "conquest", ghosts: 4, owned: true, plugins: SET, seed: 9,
                               layout: Maps.loadMap(Maps.MAPS.default), nHeroes: SEATS });
  w.applyCmd(seat, { k: "own" });
  const data = JSON.parse(w.serialize());
  data.layers.ownership.os = seat;
  data.layers.siege.flags.fill(seat);
  return { tick: w.tick, hash: 1, data };
}
const record = (ownerSeat, snap) => ({
  code: "MAZE-S", cid: "OWN", ownerSeat, seed: 9, ownedAt: 5, ownedHash: 1, snap, rules: STD.stdRulesHex,
  plugins: STD.stdIds.slice(), pluginSet: SET, baseOpts: { mode: "conquest" }, ghosts: 4, map: "", label: "Ann" });
const worldSeat = (r) => r.snap.data.layers.ownership.os;
const seatOfStranger = (r) => {
  for (let i = 0; i < r.N; i++) if (!queries.reserved(r, i, { cid: "STRANGER" })) return i;
  return -1;
};

for (const [name, recSeat, snap, want] of [
  ["won from seat 1, no snap yet", 1, null, 0],
  ["the record says 1, the world 0", 1, snapOf(0), 0],
  ["the record says 0, the world 1", 0, snapOf(1), 1],
  ["both say 1", 1, snapOf(1), 1],
]) test("a sleeping maze keeps the world's owner seat for its owner: " + name, () => {
  const r = sleep.buildOwnedRoom(record(recSeat, snap));
  assert.equal(worldSeat(r), want);
  assert.equal(r.ownerSeat, want);
  assert.notEqual(seatOfStranger(r), worldSeat(r), "a stranger never commands the guards");
  assert.ok(r.snap.data.layers.siege.flags.every((f) => f === r.ownerSeat), "the flags are the owner's");
});

// MY MAZE made anew on the record's snap (the real newRoom step)
function myMaze(snap) {
  const own = record(0, snap), reg = new Map();
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {}, values: () => reg.values() },
    records: { ownedBy: () => own }, siegeSeats: SEATS, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, gameNums: () => ({}), clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => ({ x: 1, y: 1, gen: 1, seed: 9 }) }, cooldowns: {},
    timeline: { pushLog: () => {} }, conquests: { pinGhosts: (r) => { r.worldOpts.ghosts = 4; } },
    seats: { seatsChanged: () => {} } };
  const ctx = { ws: { cid: "OWN" }, m: { proto: 2 }, code: "MAZE-S", nick0: "Ann", conquest: true,
                mRules: STD.stdRulesHex, mSet: SET, isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  return ctx.r;
}
test("MY MAZE seats its owner where its world has them", () => {
  for (const seat of [0, 1]) {
    const r = myMaze(snapOf(seat));
    assert.equal(r.ownerSeat, seat);
    assert.deepEqual([...r.vac].filter(([, v]) => v.length && v[0][1] === 0), [[seat, [[0, 0]]]],
      "the owner's hero comes in at tick 0");
  }
  assert.equal(myMaze(null).ownerSeat, 0);
});
