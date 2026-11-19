// conquest.test.mjs — SOLID split Task 8: Conquest (a maze changes hands).
// Real relay-world grid via HomeSquares, real MazeRecords, MapKnowledge and
// RelayEvents; fake store, sockets, timeline and core createWorld. Every
// notice (pushLog, socket send, tellCid) goes on one list, so the order of
// each win path is checked as one sequence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Conquest } = require("../server/world/conquest.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RelayEvents } = require("../server/events.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const fakeStore = () => ({
  putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve(),
});
const sock = (order, cid) => {
  const s = { cid, readyState: 1 };
  s.send = (m) => order.push(["send", cid, JSON.parse(m)]);
  return s;
};
const quiet = (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return fn(); } finally { console.log = log; }
};
const make = ({ createWorld } = {}) => {
  const order = [];
  const store = fakeStore();
  const onStoreErr = () => () => {};
  const events = new RelayEvents();
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  events.on("tellCid", (cid, msg) => order.push(["tell", cid, msg]));
  const timeline = { pushLog: (r, e) => order.push(["log", e]) };
  const conquest = new Conquest({
    records, homes, knowledge, timeline, events,
    seatLive: (r, i) => !!r.players[i] && r.players[i].readyState === 1,
    notAttack: new Set(["transit", "enter", "own"]), tagOf: (cid) => "tag-" + cid,
    roomMaps: { geoOf: () => ({}) },
    createWorld: createWorld || (() => ({ cq: { start: { n0: 3 } } })),
  });
  homes.load([]);
  return { conquest, homes, records, order };
};
const kinds = (order) => order.map(([k, cid, m]) =>
  k === "log" ? "log:" + cid.t : k + ":" + m.t + ":" + cid);

test("grey win: lost, then STARTER, then owned, in that order", () => {
  const t = make();
  const sq = t.homes.placeHome("cid-A");             // A's grey home square
  const winner = sock(t.order, "cid-B");
  const r = { code: sq.code, sq: { x: sq.x, y: sq.y, gen: sq.gen }, owner: null, creator: "cid-A",
              players: [winner], seatNick: ["Bo"], seq: 0, worldOpts: {}, map: "" };
  quiet(() => t.conquest.winGrey(r, 0, 100, 42, "cid-B"));
  assert.deepEqual(kinds(t.order),
    ["log:CONQUERED", "tell:lost:cid-A", "log:STARTER", "send:owned:cid-B"]);
  assert.equal(r.owner, "cid-B");
  assert.equal(r.ownerSeat, 0);
  assert.equal(r.host, "Bo");
  assert.equal(t.homes.grid.at(sq.x, sq.y).owner, "cid-B");
  assert.equal(t.records.get(sq.code).cid, "cid-B");
  assert.deepEqual(t.order[3][2], { t: "owned", tick: 100 });
});

test("owned win: OWNER, lost, owned, then STARTER only when the maze has a record", () => {
  // with a record: the square goes with it, the old owner gets a starter
  const t = make();
  const sq = t.homes.placeHome("cid-A");
  t.records.putRec({ code: sq.code, cid: "cid-A", ownerSeat: 0, rules: {}, label: "A",
                     x: sq.x, y: sq.y });
  const r = { code: sq.code, kind: "conquest", rules: {}, owner: "cid-A", ownerSeat: 0,
              players: [], seatNick: [null, "Bo"], seq: 0 };
  quiet(() => t.conquest.winOwned(r, 1, 200, "cid-B"));
  assert.deepEqual(kinds(t.order),
    ["log:OWNER", "tell:lost:cid-A", "tell:owned:cid-B", "log:STARTER"]);
  assert.deepEqual(t.order[2][2], { t: "owned", tick: 200, code: sq.code });
  assert.equal(t.records.get(sq.code).cid, "cid-B");
  assert.equal(t.homes.grid.at(sq.x, sq.y).owner, "cid-B");
  // with no record: no STARTER
  const u = make();
  u.homes.placeHome("cid-A");
  const r2 = { code: "ROOM-1", kind: "conquest", rules: null, owner: "cid-A", ownerSeat: 0,
               players: [], seq: 0 };
  quiet(() => u.conquest.winOwned(r2, 1, 300, "cid-B"));
  assert.deepEqual(kinds(u.order), ["log:OWNER", "tell:lost:cid-A", "tell:owned:cid-B"]);
});

test("STARTER gives the loser a new home square", () => {
  const t = make();
  const sq = t.homes.placeHome("cid-A");
  t.homes.grid.give(sq.x, sq.y, "cid-B");            // A lost its only square
  assert.equal(t.homes.grid.ownedBy("cid-A").length, 0);
  const r = { code: "R", seq: 5 };
  t.conquest.starterFor("cid-A", r);
  const ns = t.homes.homeSq("cid-A");
  assert.ok(ns);
  assert.notEqual(ns.x + "," + ns.y, sq.x + "," + sq.y);
  assert.deepEqual(t.order, [["log", { q: 6, t: "STARTER", кому: "tag-cid-A", x: ns.x, y: ns.y }]]);
  t.conquest.starterFor("cid-A", r);                 // A has a square now: nothing
  assert.equal(t.order.length, 1);
});

test("pinGhosts keeps one ghost set", () => {
  const seen = [];
  const t = make({ createWorld: (o) => { seen.push(o); return { cq: { start: { n0: 3 } } }; } });
  const r = { map: "", seed: 9, pluginSet: null,
              worldOpts: { owned: true, ghosts: 7, nHeroes: 4, speed: 2 } };
  t.conquest.pinGhosts(r);
  t.conquest.pinGhosts(r);
  assert.deepEqual(r.worldOpts, { owned: true, ghosts: 3, nHeroes: 4, speed: 2 });
  for (const o of seen) {
    assert.equal(o.ghosts, undefined);
    assert.equal(o.owned, undefined);
    assert.equal(o.nHeroes, undefined);
    assert.equal(o.mode, "conquest");
  }
});

test("attackersIn counts live attacking seats that are not the owner", () => {
  const t = make();
  const s = (cid) => ({ cid, readyState: 1 });
  const r = { N: 4, owner: "cid-O", players: [s("cid-O"), s("cid-X"), s("cid-Y"), null],
              seatHow: ["own", undefined, "transit", undefined] };
  assert.equal(t.conquest.attackersIn(r), 1);
  assert.equal(t.conquest.seatAttacks(r, 2), false);
  assert.equal(t.conquest.seatAttacks(r, 1), true);
});
