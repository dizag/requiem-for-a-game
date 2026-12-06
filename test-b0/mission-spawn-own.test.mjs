// mission-spawn-own.test.mjs — a mission's destination is never the own maze
// of a player seated in the room (economy spec: "a destination is never the
// carrier's own maze"). Such a package never delivers (MissionCarry.isDest),
// so the child followed the glowing door home and nothing happened. Real
// MissionSpawn, MissionBook, MapKnowledge, RoomStamps, RoomMaps; a fake
// grid, records, clock and a seeded rand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionSpawn } = require("../server/mission/mission-spawn.cjs");
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { RoomStamps } = require("../server/mission/room-stamps.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { openStore } = require("../relay-store.cjs");
const Maps = require("../tools/maps.cjs");
const WORLD = require("../src/config/world.json");
const { DEFAULTS } = require("../src/config/numbers.js");

const clock = { now: () => 700000, setTimeout: () => 0, clearTimeout() {},
                setInterval: () => ({ unref() {} }), clearInterval() {} };
// a rand in [0, 1) that walks every part of it
const stepped = () => { let i = 0; return () => ((i++ * 0.6180339887) % 1); };
const cellOf = (c) => c.x + "," + c.y;
// the grid: every square of x, y in -6..6
const grid = { at: (x, y) => (Math.abs(x) <= 6 && Math.abs(y) <= 6 ? { x, y } : null) };
// every square of the block around (0,0) but (0,0)
const ring = (r) => {
  const out = [];
  for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) if (x || y) out.push(x + "," + y);
  return out;
};

// owned: {"x,y": cid} — the conquered squares' records
function make({ known, owned, canLeave }) {
  const store = openStore(), homes = { grid };
  const registry = new RoomRegistry({ endedMs: 0, clock });
  const queries = new SeatQueries();
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const stamps = new RoomStamps({ timeline, clock, queries, sendX: () => {} });
  const records = { recAt: (sq) => (Object.hasOwn(owned, cellOf(sq)) ? { cid: owned[cellOf(sq)] } : null) };
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr: () => () => {},
                                       tagOf: (c) => c, socketsOf: () => [] });
  knowledge.load(known);
  const maps = new RoomMaps({ maps: Maps, mazesDir: "mazes", fs: null, catchup: null, coreOf: null });
  const book = new MissionBook({ store, clock });
  book.load({});
  const spawn = new MissionSpawn({ book, registry, homes, knowledge, queries, stamps, maps,
                                   nums: { ...DEFAULTS, MISSION_MAX_OPEN: 1 }, clock, rand: stepped(),
                                   ...(canLeave ? { canLeave } : {}) });
  return { registry, book, spawn };
}
// a running conquest room on (0,0), its seats played by `cids`
function room(w, cids) {
  const players = cids.map((cid) => ({ cid, readyState: 1, send() {} }));
  const r = { code: "MS1", N: players.length, players, seq: 0, log: [], maxT: 100, seed: 5, started: true,
              hot: true, cmds: new Map(), free: new Set(), arch: new Map(), watch: [], rules: {},
              map: "", sq: { x: 0, y: 0 }, plugins: ["terrain", "mission"] };
  players.forEach((p, i) => { p.room = r; p.idx = i; });
  w.registry.set(r.code, r);
  return r;
}
// the destinations of n spawns (each mission ended, so the next may spawn)
function destsOf(w, n) {
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const m = w.spawn.tick();
    assert.ok(m, "tick " + i);
    seen.add(cellOf(m.dest));
    w.book.end(m.id, "test");
  }
  return seen;
}

test("a seated player's own maze is never the destination; another's is", () => {
  // A holds two mazes in range, B (seated too) one; C's maze is foreign to both
  const owned = { "2,0": "A", "0,3": "A", "-2,0": "B", "0,-2": "C" };
  const w = make({ known: { A: ring(4), B: ring(4) }, owned });
  room(w, ["A", "B"]);
  const seen = destsOf(w, 400);
  for (const c of ["2,0", "0,3", "-2,0"]) assert.ok(!seen.has(c), c + " is a seated player's own maze");
  assert.ok(seen.has("0,-2"), "another player's maze is a destination");
  assert.ok(seen.has("1,1"), "an empty square is a destination");
});

test("every square in range is the player's own: no mission; a visitor there gets one", () => {
  const all = Object.fromEntries(ring(4).map((c) => [c, "A"]));
  const own = make({ known: { A: ring(4) }, owned: all });
  room(own, ["A"]);
  assert.equal(own.spawn.tick(), null);
  assert.deepEqual(own.book.open(), []);
  const visit = make({ known: { V: ring(4) }, owned: all });
  room(visit, ["V"]);
  assert.ok(visit.spawn.tick());
});

// owner 2026-12-06: a player with no maze of its own has every exit closed
// (portal/controller.js) — a package there could never be delivered
test("no seated player can leave through a portal: no mission; one who can is enough", () => {
  const stuck = make({ known: { A: ring(4), B: ring(4) }, owned: {}, canLeave: () => false });
  room(stuck, ["A", "B"]);
  assert.equal(stuck.spawn.tick(), null);
  assert.deepEqual(stuck.book.open(), []);
  const mixed = make({ known: { A: ring(4), B: ring(4) }, owned: {}, canLeave: (cid) => cid === "B" });
  room(mixed, ["A", "B"]);
  assert.ok(mixed.spawn.tick());
});

test("buildEconomy: canLeave is 'the player owns its maze' (records.ownedBy)", () => {
  const { buildEconomy } = require("../server/compose/economy.cjs");
  const e = buildEconomy({ registry: new RoomRegistry({ endedMs: 0, clock }), queries: new SeatQueries(),
                           outcomes: {}, events: { on() {} }, timeline: {}, clock, sendX: () => {},
                           oPoll: 1, oAhead: 1, cmdMax: 1, store: openStore(), wallets: {}, homes: { grid },
                           knowledge: {}, maps: {},
                           records: { ownedBy: (cid) => (cid === "A" ? { cid } : null) } });
  assert.equal(e.missionSpawn.canLeave("A"), true);
  assert.equal(e.missionSpawn.canLeave("B"), false);
});
