// vacancy.test.mjs — SOLID split Task 5: Vacancy (freeing abandoned world-map
// squares). Real grid via HomeSquares, real MazeRecords, MapKnowledge and
// RoomRegistry; fake store, sockets and clock (time moves by hand).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Vacancy } = require("../server/world/vacancy.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { RelayEvents } = require("../server/events.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const RESUME = 1000;
const fakeStore = () => ({
  putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve(),
});
const sock = (cid, readyState = 1) => {
  const s = { cid, readyState, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const fakeClock = () => {
  const c = { t: 0, timers: [] };
  c.now = () => c.t;
  c.setInterval = (fn, ms) => { const tm = { fn, ms, unrefd: false, unref() { tm.unrefd = true; } };
                                c.timers.push(tm); return tm; };
  c.clearInterval = () => {};
  c.setTimeout = () => {}; c.clearTimeout = () => {};
  return c;
};
const make = ({ squares = [], vacateMs = RESUME } = {}) => {
  const store = fakeStore(), events = new RelayEvents(), clock = fakeClock();
  const sockets = [], dropped = [];
  const onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid,
                                       socketsOf: (cid) => sockets.filter((s) => s.cid === cid) });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const rooms = new RoomRegistry({ endedMs: 0, clock });
  const dropRoom = (r) => { dropped.push(r.code); rooms.delete(r.code); };
  const vacancy = new Vacancy({ rooms, homes, records, knowledge, clock, resumeMs: RESUME, vacateMs,
                                dropRoom, tagOf: (cid) => "tag-" + cid, clients: () => sockets });
  homes.load(squares);
  return { homes, records, knowledge, rooms, vacancy, clock, sockets, dropped };
};
const owned = (homes, cid) => homes.grid.ownedBy(cid).length;

test("start runs the sweep every sweepMs(resumeMs), unref'd", () => {
  const { vacancy, clock } = make();
  vacancy.start();
  assert.equal(clock.timers.length, 1);
  assert.equal(clock.timers[0].ms, RelayNumbers.sweepMs(RESUME));
  assert.equal(clock.timers[0].unrefd, true);
});

test("an owner offline longer than the limit loses the square", () => {
  const { homes, vacancy, clock } = make();
  homes.placeHome("cid-A");
  vacancy.cidMaybeGone("cid-A");           // no socket: offline from 0
  clock.t = RESUME - 1; vacancy.sweepWorld();
  assert.equal(owned(homes, "cid-A"), 1);
  clock.t = RESUME; vacancy.sweepWorld();  // gone; its square starts quiet now
  assert.equal(owned(homes, "cid-A"), 1);
  clock.t = 2 * RESUME; vacancy.sweepWorld();
  assert.equal(owned(homes, "cid-A"), 0);
  assert.equal(vacancy.offSince.has("cid-A"), false);   // nothing owned: forgotten
});

test("an owner back in time keeps it", () => {
  const { homes, vacancy, clock, sockets } = make();
  homes.placeHome("cid-A");
  vacancy.cidMaybeGone("cid-A");
  clock.t = RESUME / 2;
  sockets.push(sock("cid-A"));
  vacancy.sweepWorld();
  assert.equal(vacancy.offSince.has("cid-A"), false);
  clock.t = 5 * RESUME; vacancy.sweepWorld();
  assert.equal(owned(homes, "cid-A"), 1);
  vacancy.cidMaybeGone("cid-A");            // a socket is still open: online
  assert.equal(vacancy.offSince.has("cid-A"), false);
});

test("a quiet room's square frees after the limit", () => {
  const { homes, rooms, vacancy, clock, sockets, dropped } = make();
  const sq = homes.placeHome("cid-A");
  const s = sock("cid-A");
  sockets.push(s);
  const r = { code: "R1", players: [s] };
  rooms.set("R1", r);
  vacancy.markRoom(r, sq);
  assert.deepEqual(r.sq, { x: sq.x, y: sq.y, gen: sq.gen });
  assert.equal(vacancy.roomLive(r), true);
  clock.t = 10 * RESUME; vacancy.sweepWorld();     // live: kept
  assert.equal(owned(homes, "cid-A"), 1);
  s.readyState = 3;                                 // the room goes quiet (owner online elsewhere)
  sockets.push(sock("cid-A"));
  clock.t = 11 * RESUME; vacancy.sweepWorld();
  clock.t = 12 * RESUME - 1; vacancy.sweepWorld();
  assert.equal(owned(homes, "cid-A"), 1);
  clock.t = 12 * RESUME; vacancy.sweepWorld();     // grey, quiet RESUME: freed
  assert.equal(owned(homes, "cid-A"), 0);
  assert.deepEqual(dropped, ["R1"]);
});

test("freeSquare drops the room and tells the knowers", () => {
  const { homes, records, knowledge, rooms, vacancy, sockets, dropped } = make();
  const sq = homes.placeHome("cid-A");
  const rec = { code: "MZ1", cid: "cid-A", label: "Al", x: sq.x, y: sq.y, rules: "r", plugins: [] };
  records.putRec(rec);
  rooms.set("MZ1", { code: "MZ1", kind: "conquest", rules: "r", owner: "cid-A", players: [] });
  knowledge.addKnown("cid-B", sq.x, sq.y);
  const b = sock("cid-B");
  sockets.push(b);
  vacancy.freeSquare(sq, "test");
  assert.deepEqual(dropped, ["MZ1"]);
  assert.equal(records.recAt(sq), null);
  assert.equal(owned(homes, "cid-A"), 0);
  assert.deepEqual(knowledge.knowersOf(sq.x, sq.y), []);
  assert.equal(b.sent.length, 1);
  assert.equal(b.sent[0].t, "map");
  // Market T9: the market stays on everyone's map; the freed square is gone from it
  assert.deepEqual(b.sent[0].squares.map((s) => [s.x, s.y, s.whose]), [[WORLD.market.x, WORLD.market.y, "market"]]);
});

test("after a restart every owner counts as offline from start", () => {
  const { homes, vacancy, clock } = make();
  homes.placeHome("cid-A");
  homes.placeHome("cid-B");
  clock.t = 500;
  vacancy.ownersOfflineFrom(clock.now());
  assert.deepEqual([...vacancy.offSince], [["cid-A", 500], ["cid-B", 500]]);
  clock.t = 500 + RESUME; vacancy.sweepWorld();
  clock.t = 500 + 2 * RESUME; vacancy.sweepWorld();
  assert.equal(owned(homes, "cid-A"), 0);
  assert.equal(owned(homes, "cid-B"), 0);
});

test("vacate 0 (owner 2026-12-05): no square is ever freed — gone owner, quiet room", () => {
  const { homes, rooms, vacancy, clock, sockets, dropped } = make({ vacateMs: 0 });
  const sq = homes.placeHome("cid-A");
  const s = sock("cid-A");
  sockets.push(s);
  const r = { code: "R1", players: [s] };
  rooms.set("R1", r);
  vacancy.markRoom(r, sq);
  s.readyState = 3;
  vacancy.cidMaybeGone("cid-A");
  for (let t = 1; t <= 50; t++) { clock.t = t * RESUME; vacancy.sweepWorld(); }
  assert.equal(owned(homes, "cid-A"), 1);
  assert.deepEqual(dropped, []);
  assert.equal(rooms.get("R1"), r);
});
