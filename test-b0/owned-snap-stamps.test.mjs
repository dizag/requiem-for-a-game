// owned-snap-stamps.test.mjs — economy final review I1: MY MAZE starts on
// the owner's saved close snap (steps-new-room, r.base with no r.baseAt).
// Its heroes may hold paid bombs, a rescue, a safe window or a package, so
// the round is not a fresh one: a zero kit and a carry 0 are stamped on
// the owner's join where the base shows something. Real newRoom, KitBook,
// MissionCarry, MissionBook, SeatMarks; fake stamps, records, clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as NewCore from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { newRoom } = require("../server/join/steps-new-room.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { MissionCarry } = require("../server/mission/mission-carry.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { SeatMarks } = require("../server/mission/seat-marks.cjs");
const { kitClearIn, carryClearIn } = require("../server/mission/base-holds.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");

const OLD = JSON.parse(readFileSync(new URL("./fixtures/pre-economy-owned-snap.json", import.meta.url), "utf8"));
const STD_SET = NewCore.pluginsFor(NewCore.STD_PLUGINS.map((p) => p.id), NewCore.REGISTRY);
const clock = { now: () => 500000, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => ({ unref() {} }), clearInterval: () => {} };

// the owner's close snap of today's set, its hero 0 holding `holds`
// artifacts T9: the kit is the seat's backpack; `paid` {seat: n} is a
// bombs slot of n in the artifacts layer's pack
const packOfPaid = (paid) => Object.fromEntries(Object.entries(paid)
  .map(([seat, n]) => [seat, [{ type: "bombs", count: n, left: null, hp: null }]]));
const artifactsOf = (paid) => ({ pack: packOfPaid(paid), sel: {}, dash: {}, floor: [], bombs: [],
                                 flames: [], hit: {}, nextBomb: 0, told: {} });
function snapData({ paid = {}, rescue = {}, safe = {}, carry = {} } = {}) {
  const d = upgradeSnap(JSON.parse(JSON.stringify(OLD.data)), STD_SET);
  delete d.layers.bombs;
  d.layers.artifacts = artifactsOf(paid);
  Object.assign(d.layers.mission, { rescue, safe, carry });
  return d;
}

// MY MAZE of owner "OWN" on `data`, built by the real newRoom step
function myMaze(data) {
  const own = { code: "MAZE-1", cid: "OWN", ownerSeat: 0, seed: 9, ownedAt: 5, ownedHash: 1,
                snap: { tick: 40, hash: 1, data }, rules: "00000000" };
  const reg = new Map();
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {}, values: () => reg.values() },
    records: { ownedBy: () => own }, siegeSeats: 4, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, gameNums: () => ({}), clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => ({ x: 1, y: 1, gen: 1, seed: 9 }) }, cooldowns: {},
    timeline: { pushLog: () => {} }, conquests: { pinGhosts: (r) => { r.worldOpts.ghosts = 4; } },
    seats: { seatsChanged: () => {} },
  };
  const ctx = { ws: { cid: "OWN" }, m: { proto: 2 }, code: "MAZE-1", nick0: "Ann", conquest: true,
                mRules: "abcd0123", mSet: STD_SET, isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  const r = ctx.r;
  r.players[0] = { cid: "OWN" };
  return { r, registry: f.registry };
}

// a KitBook and a MissionCarry on one bus, their stamps logged
function relay(registry) {
  const log = [];
  const stamps = { stamp(r, seat, c) { log.push(c); return 3; }, tickOf: () => 3 };
  const events = new RelayEvents();
  const store = { commit: async () => {} };
  new KitBook({ store, events, stamps, registry, queries: { seatLive: () => true } });
  const book = new MissionBook({ store, clock });
  book.load({});
  new MissionCarry({ book, stamps, wallets: { add: () => true }, homes: {}, registry, events,
                     knowledge: { whoseOf: () => "empty", labelOf: () => "" }, send: () => {},
                     handMs: 10000, clock, rand: () => 0, maps: { mapOnlyOf: () => null } });
  return { log, events };
}

test("I1: MY MAZE on a snap with paid / safe / carry: zero kit and carry 0 stamped for the owner", () => {
  const { r, registry } = myMaze(snapData({ paid: { 0: 3 }, safe: { 0: 40000 }, carry: { 0: 1 } }));
  assert.ok(r.base && !Number.isInteger(r.baseAt), "the owner's snap base, no wake tick");
  const { log, events } = relay(registry);
  events.emit("joined", { r, seat: 0, cid: "OWN" });
  assert.deepEqual(log.filter((c) => c.k === "kit"), [{ k: "kit", seat: 0, pack: [], hp: 5, rescue: 0 }]);
  assert.deepEqual(log.filter((c) => c.k === "carry"), [{ k: "carry", seat: 0, on: 0 }]);
});

test("I1: MY MAZE on a snap whose hero holds nothing: no zero stamps (as a fresh round)", () => {
  const { r, registry } = myMaze(snapData());
  const { log, events } = relay(registry);
  events.emit("joined", { r, seat: 0, cid: "OWN" });
  assert.deepEqual(log, []);
});

test("I1: SeatMarks reads a saved base (r.savedBase) as it reads a woken one", () => {
  // artifacts T10: a seat is clear only with its hero at full hp (HERO_HP 5)
  const actors = { he: [0, 1, 2, 3].map((id) => ({ id, hp: 5 })) };
  const base = { layers: { artifacts: artifactsOf({ 0: 3 }), actors, mission: { rescue: {}, safe: { 0: 40000 },
                                                                 carry: { 0: 1 } } } };
  const probe = { N: 4, plugins: ["mission"], cmds: new Map(), base, savedBase: true };
  assert.deepEqual([0, 1, 2, 3].map((s) => new SeatMarks(kitClearIn).has(probe, s)), [false, true, true, true]);
  const probe2 = { ...probe, cmds: new Map() };
  assert.equal(new SeatMarks(carryClearIn).has(probe2, 0), false);
});
