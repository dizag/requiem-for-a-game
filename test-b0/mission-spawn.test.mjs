// mission-spawn.test.mjs — economy Task 10: MissionBook (the relay's open
// missions, kept in the store) and MissionSpawn (a package placed in a
// played maze, its destination a square a seated player knows). Real
// RoomStamps, RoomTimeline, SeatQueries, RoomRegistry, RoomMaps (the real
// map files) and MapKnowledge on a memory store; a fake grid and clock; a
// seeded rand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { MissionSpawn } = require("../server/mission/mission-spawn.cjs");
const { RoomStamps } = require("../server/mission/room-stamps.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { sendX } = require("../server/protocol/wire.cjs");
const { openStore } = require("../relay-store.cjs");
const { loadWorld } = require("../server/compose/world-load.cjs");
const { buildEconomy } = require("../server/compose/economy.cjs");
const Maps = require("../tools/maps.cjs");
const WORLD = require("../src/config/world.json");
const { DEFAULTS } = require("../src/config/numbers.js");

const NOW = 700000;
const clock = { now: () => NOW, setTimeout: () => 0, clearTimeout() {},
                setInterval: () => ({ unref() {} }), clearInterval() {} };
const flush = () => new Promise((res) => setImmediate(res));
// mulberry32: a seeded rand in [0, 1)
const seeded = (s) => () => {
  s = (s + 0x6D2B79F5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sock = (cid) => ({ cid, readyState: 1, send() {} });
// the grid: every square of x, y in -6..6
const grid = { at: (x, y) => (Math.abs(x) <= 6 && Math.abs(y) <= 6 ? { x, y } : null) };

function make({ nums = {}, known = {}, seed = 1 } = {}) {
  const store = openStore();
  const registry = new RoomRegistry({ endedMs: 0, clock });
  const queries = new SeatQueries();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const stamps = new RoomStamps({ timeline, clock, queries, sendX });
  const homes = { grid };
  const knowledge = new MapKnowledge({ homes, records: { recAt: () => null }, store, world: WORLD, onStoreErr: () => () => {},
                                       tagOf: (c) => c, socketsOf: () => [] });
  knowledge.load(known);
  const maps = new RoomMaps({ maps: Maps, mazesDir: "mazes", fs: null, catchup: null, coreOf: null });
  const book = new MissionBook({ store, clock });
  book.load({});
  const spawn = new MissionSpawn({ book, registry, homes, knowledge, queries, stamps, maps,
                                   nums: { ...DEFAULTS, ...nums }, clock, rand: seeded(seed) });
  return { store, registry, book, spawn, knowledge };
}
// a running conquest room on square sq, its seats played by `cids` (null = a hole)
const room = (w, cids, sq = { x: 0, y: 0 }, code = "MS1", extra = {}) => {
  const players = cids.map((c) => (c ? sock(c) : null));
  const r = { code, N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5, started: true,
              hot: true, cmds: new Map(), free: new Set(), arch: new Map(), watch: [], rules: {},
              map: "", sq, plugins: ["terrain", "mission"], ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; } else r.free.add(i); });
  w.registry.set(code, r);
  return r;
};
const stamped = (r) => [...r.cmds.values()].flat().map(([, c]) => c);
const ring = (r) => {   // every cell of the (2r+1)^2 block around (0,0) but (0,0)
  const out = [];
  for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) if (x || y) out.push(x + "," + y);
  return out;
};

test("no room played: no mission", () => {
  const w = make({ known: { A: ring(5) } });
  assert.equal(w.spawn.tick(), null);
  room(w, ["A"], { x: 0, y: 0 }, "MS1", { started: false });   // not running
  assert.equal(w.spawn.tick(), null);
  const r2 = room(w, ["A"], { x: 0, y: 0 }, "MS2");
  r2.players[0].readyState = 3;                                // no live seat
  assert.equal(w.spawn.tick(), null);
  room(w, ["A"], null, "MS3");                                 // not a conquest room
  assert.equal(w.spawn.tick(), null);
  assert.deepEqual(w.book.open(), []);
});

test("maxOpen reached: no mission", () => {
  const w = make({ known: { A: ring(5) }, nums: { MISSION_MAX_OPEN: 2 } });
  const r = room(w, ["A"]);
  assert.ok(w.spawn.tick());
  assert.ok(w.spawn.tick());
  assert.equal(w.spawn.tick(), null);
  assert.equal(w.book.open().length, 2);
  assert.equal(stamped(r).length, 2);
});

test("posted missions do not count toward maxOpen", () => {
  const w = make({ known: { A: ring(5) }, nums: { MISSION_MAX_OPEN: 2 } });
  room(w, ["A"]);
  for (let i = 0; i < 2; i++)
    w.book.add({ id: "p" + i, from: { x: 0, y: 0 }, dest: { x: 2, y: 0 }, dist: 2, reward: 5, until: NOW + 9999,
                 where: "floor", code: "MS1", cell: null, hint: { x: 1, y: 1 }, cid: null, seat: null,
                 handUntil: null, poster: "acc:p" });
  assert.ok(w.spawn.tick());
  assert.ok(w.spawn.tick());
  assert.equal(w.spawn.tick(), null);     // game missions alone reach the cap
});

test("dest is 2..4 squares away, known to a seated player, never the origin", () => {
  // A knows the west half, B (seated) the east half, both but row y = -1;
  // C (not seated) knows all
  const xy = (c) => c.split(",").map(Number);
  const west = ring(6).filter((c) => xy(c)[0] < 0 && xy(c)[1] !== -1);
  const east = ring(6).filter((c) => xy(c)[0] >= 0 && xy(c)[1] !== -1);
  const w = make({ known: { A: west, B: east, C: ring(6) }, nums: { MISSION_MAX_OPEN: 1 }, seed: 42 });
  room(w, ["A", "B"], { x: 1, y: 1 });
  room(w, ["C"], { x: 9, y: 9 }, "OFF", { started: false });
  const knownBy = new Set([...west, ...east]);
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const m = w.spawn.tick();
    assert.ok(m, "tick " + i);
    const d = Math.abs(m.dest.x - 1) + Math.abs(m.dest.y - 1);
    assert.ok(d >= 2 && d <= 4, "dist " + d);
    assert.equal(m.dist, d);
    assert.ok(knownBy.has(m.dest.x + "," + m.dest.y));
    assert.ok(grid.at(m.dest.x, m.dest.y));
    assert.notDeepEqual(m.dest, { x: 1, y: 1 });
    assert.deepEqual(m.from, { x: 1, y: 1 });
    assert.equal(m.code, "MS1");
    seen.add(m.dest.x + "," + m.dest.y);
    w.book.end(m.id, "test");
  }
  assert.ok([...seen].some((c) => +c.split(",")[0] < 0) && [...seen].some((c) => +c.split(",")[0] >= 0),
            "both seated players' knowledge is used");
});

test("no known square in range: no mission", () => {
  // known: only squares 1 or 5+ away, or off the grid
  const w = make({ known: { A: ["1,0", "5,0", "0,5", "3,3", "0,0"], B: ["0,2"] } });
  room(w, ["A"]);
  assert.equal(w.spawn.tick(), null);
  assert.deepEqual(w.book.open(), []);
  // from 3,0: 0,3 is 6 away; 7,0 is 4 away but off the grid
  const w2 = make({ known: { A: ["7,0", "0,3"] } });
  room(w2, ["A"], { x: 3, y: 0 });
  assert.equal(w2.spawn.tick(), null);
});

test("reward is perSquare times dist", () => {
  const w = make({ known: { A: ["3,0"] } });
  room(w, ["A"]);
  const m = w.spawn.tick();
  assert.equal(m.dist, 3);
  assert.equal(m.reward, 3 * DEFAULTS.MISSION_PER_SQUARE);
  assert.equal(m.until, NOW + DEFAULTS.MISSION_DEADLINE_MS);
  assert.equal(m.where, "floor");
  assert.equal(m.cell, null);
  assert.equal(m.cid, null);
  assert.equal(m.seat, null);
  assert.equal(m.handUntil, null);
  assert.match(m.id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.deepEqual(w.book.get(m.id), m);
});

test("place is a floor cell of the map text", () => {
  const text = Maps.loadMap(Maps.MAPS.default);
  const rows = text.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim() !== "" && l[0] !== ";");
  const w = make({ known: { A: ["2,0"] }, nums: { MISSION_MAX_OPEN: 1 }, seed: 9 });
  const r = room(w, ["A"]);
  for (let i = 0; i < 50; i++) {
    const m = w.spawn.tick();
    const c = stamped(r).at(-1);
    assert.equal(c.k, "pkgPlace");
    assert.equal(rows[c.y][c.x], ".", "cell " + c.x + "," + c.y);   // F21: only "." cells
    assert.deepEqual(m.hint, { x: c.x, y: c.y });
    w.book.end(m.id, "test");
  }
  // a room whose map has no text: no mission, nothing stamped
  const w2 = make({ known: { A: ["2,0"] } });
  const r2 = room(w2, ["A"], { x: 0, y: 0 }, "NOMAP", { map: "no-such-map" });
  assert.equal(w2.spawn.tick(), null);
  assert.deepEqual(stamped(r2), []);
});

test("a stamp that does not land: no mission", () => {
  const w = make({ known: { A: ["2,0"] } });
  room(w, ["A"], { x: 0, y: 0 }, "MS1", { cmds: undefined });   // RoomStamps: null without r.cmds
  assert.equal(w.spawn.tick(), null);
  assert.deepEqual(w.book.open(), []);
});

test("pkgPlaced report sets the cell; -1 ends it", async () => {
  const w = make({ known: { A: ["2,0"] } });
  room(w, ["A"]);
  const m = w.spawn.tick();
  const ref = m.hint.x + "," + m.hint.y;
  assert.equal(w.book.placed("OTHER", { k: "pkgPlaced", ref, x: 4, y: 5 }), null);
  const p = w.book.placed("MS1", { k: "pkgPlaced", ref, x: 4, y: 5 });
  assert.deepEqual(p.cell, { x: 4, y: 5 });
  assert.deepEqual(w.book.onFloor("MS1", 4, 5), w.book.get(m.id));
  assert.equal(w.book.placed("MS1", { k: "pkgPlaced", ref, x: 4, y: 5 }), null);   // placed once
  const m2 = w.spawn.tick();
  const gone = w.book.placed("MS1", { k: "pkgPlaced", ref: m2.hint.x + "," + m2.hint.y, x: -1, y: -1 });
  assert.equal(gone.why, "noRoom");
  assert.equal(w.book.get(m2.id), null);
  await flush();
  assert.deepEqual(Object.keys(await w.store.loadMissions()), [m.id]);
});

test("book queries: onFloor, carriedBy, lostIn, expired", () => {
  const w = make();
  const base = { from: { x: 0, y: 0 }, dest: { x: 2, y: 0 }, dist: 2, reward: 200, code: "C1",
                 cell: null, cid: null, seat: null, handUntil: null };
  w.book.add({ ...base, id: "f", where: "floor", cell: { x: 1, y: 2 }, until: NOW + 5 });
  w.book.add({ ...base, id: "c", where: "carried", cid: "A", seat: 0, until: NOW - 1 });
  w.book.add({ ...base, id: "h", where: "hand", cid: "B", seat: 1, handUntil: NOW + 9, until: NOW + 5 });
  w.book.add({ ...base, id: "l", where: "lost", cell: { x: 3, y: 3 }, until: NOW });
  assert.equal(w.book.onFloor("C1", 1, 2).id, "f");
  assert.equal(w.book.onFloor("C2", 1, 2), null);
  assert.equal(w.book.onFloor("C1", 3, 3), null);
  assert.equal(w.book.carriedBy("A").id, "c");
  assert.equal(w.book.carriedBy("B").id, "h");
  assert.equal(w.book.carriedBy("Z"), null);
  assert.deepEqual(w.book.lostIn("C1").map((m) => m.id), ["l"]);
  assert.deepEqual(w.book.expired(NOW).map((m) => m.id).sort(), ["c", "l"]);
  assert.equal(w.book.set("c", { where: "floor", cid: null }).where, "floor");
  assert.equal(w.book.set("nope", { where: "floor" }), null);
  // a copy: changing an answer does not change the book
  w.book.get("f").cell.x = 99;
  assert.equal(w.book.get("f").cell.x, 1);
});

test("book round-trips through the memory store", async () => {
  const w = make({ known: { A: ["2,0", "0,3"] } });
  room(w, ["A"]);
  const a = w.spawn.tick(), b = w.spawn.tick();
  w.book.set(a.id, { where: "carried", cid: "A", seat: 0 });
  w.book.end(b.id, "expired");
  await flush();
  const again = new MissionBook({ store: w.store, clock });
  again.load(await w.store.loadMissions());
  assert.deepEqual(again.open(), w.book.open());
  assert.equal(again.get(a.id).where, "carried");
  assert.equal(again.get(b.id), null);
});

test("the book is loaded before use: ops before load throw, spawn waits", () => {
  const store = openStore();
  const book = new MissionBook({ store, clock });
  assert.equal(book.loaded, false);
  assert.throws(() => book.add({ id: "x" }), /load/);
  assert.throws(() => book.set("x", {}), /load/);
  assert.throws(() => book.end("x", "why"), /load/);
  const spawn = new MissionSpawn({ book, registry: { values: () => [] }, homes: { grid }, knowledge: null,
                                   queries: new SeatQueries(), stamps: null, maps: null, nums: DEFAULTS,
                                   clock, rand: Math.random });
  assert.equal(spawn.tick(), null);
  book.load({});
  assert.equal(book.loaded, true);
  assert.throws(() => book.load({}), /once/);
});

test("loadWorld reads the missions (loadMissions) into the book before the relay listens", async () => {
  const calls = [];
  const nop = { load: () => {} };
  const store = { loadAll: async () => ({ squares: [], records: [], known: {}, wallets: {} }),
                  loadProfiles: async () => ({}),
                  loadMissions: async () => { calls.push("loadMissions"); return { m1: { id: "m1", where: "lost" } }; } };
  const book = new MissionBook({ store, clock });
  const was = console.log;
  console.log = () => {};
  try {
    await loadWorld({ store, homes: nop, records: nop, knowledge: nop, wallets: nop, profiles: nop,
                      registry: { has: () => false }, roomSleep: {}, vacancy: { ownersOfflineFrom: () => {} },
                      clock, pluginsOf: () => null, storeLabel: "x", missions: book });
  } finally { console.log = was; }
  assert.deepEqual(calls, ["loadMissions"]);
  assert.equal(book.loaded, true);
  assert.equal(book.get("m1").where, "lost");
});

test("buildEconomy builds the book and the spawn; the spawn's timer is not started", () => {
  const store = openStore();
  let timers = 0;
  const clk = { ...clock, setInterval: () => { timers++; return { unref() {} }; } };
  const e = buildEconomy({ registry: new RoomRegistry({ endedMs: 0, clock: clk }), queries: new SeatQueries(),
                           outcomes: {}, events: { on() {} }, timeline: {}, clock: clk, sendX,
                           oPoll: 1, oAhead: 1, cmdMax: 1, store, wallets: {}, homes: { grid },
                           knowledge: {}, maps: {} });
  assert.ok(e.missionBook instanceof MissionBook);
  assert.ok(e.missionSpawn instanceof MissionSpawn);
  assert.equal(timers, 0);
  e.missionSpawn.start();
  assert.equal(timers, 1);
  e.missionSpawn.stop();
});
