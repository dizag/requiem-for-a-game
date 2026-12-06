// admin-map.test.mjs — admin world map Task 1: AdminMap (the admin's map
// message: every grid square, no fog, never a CID). Real grid via
// HomeSquares, real MazeRecords and MapKnowledge, fake store and registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AdminMap } = require("../server/admin/admin-map.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { HomeSquares, cellOf } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const store = { putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
                putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve() };
const make = (rooms = new Map()) => {
  const onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr, addKnown: () => {} });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr, tagOf: () => "t",
                                       socketsOf: () => [], tempoOf: () => 100, normalOf: () => 160,
                                       attackersOf: (code) => (code === "ATT" ? 2 : 0) });
  const map = new AdminMap({ homes, records, knowledge, registry: rooms,
                             live: (r) => r.players.filter((p) => p && p.readyState === 1).length });
  return { homes, records, map };
};

test("no grid yet: no squares", () => {
  const { map } = make();
  assert.deepEqual(map.message(), { t: "adminMap", squares: [] });
});

test("every grid square; a taken one is foreign with its label, a free one empty; never a CID", () => {
  const { homes, records, map } = make();
  homes.load([]);
  const a = homes.placeHome("cid-SECRET-A");
  const b = homes.placeHome("cid-SECRET-B");
  records.putRec({ code: a.code, cid: "cid-SECRET-A", label: "Ann", x: a.x, y: a.y, rules: "r", plugins: [],
                   ownedAt: 1765000000000, ghosts: 3 });
  const m = map.message();
  assert.equal(m.t, "adminMap");
  assert.equal(m.squares.length, homes.grid.all().length);
  const by = Object.fromEntries(m.squares.map((s) => [cellOf(s.x, s.y), s]));
  const sa = by[cellOf(a.x, a.y)], sb = by[cellOf(b.x, b.y)];
  assert.equal(sa.whose, "foreign");
  assert.equal(sa.label, "Ann");
  assert.equal(sa.code, a.code);
  assert.equal(sa.form, a.form);
  assert.equal(sa.ownedAt, 1765000000000);
  assert.equal(sa.ghosts, 3);
  assert.deepEqual(sa.home, { x: a.x, y: a.y });
  assert.equal(sa.tempo, 100);
  assert.equal(sa.normal, 160, "the badge compares against the map's normal");
  assert.equal(sb.whose, "empty", "a placed starter with no record is free");
  assert.equal(sb.label, "");
  assert.equal(sb.ownedAt, null);
  assert.equal(sb.ghosts, null);
  assert.equal(sb.fee, null);
  assert.ok(!map.out().includes("cid-SECRET"), "no CID in the message");
  assert.equal(m.fog, undefined);
});

test("busy: an awake room at the square's code with a live seat; fee only when set; attackers", () => {
  const rooms = new Map();
  const { homes, map } = make(rooms);
  homes.load([]);
  const a = homes.placeHome("cid-A");
  const b = homes.placeHome("cid-B");
  const c = homes.placeHome("cid-C");
  rooms.set(a.code, { code: a.code, players: [{ readyState: 1 }] });
  rooms.set(b.code, { code: b.code, players: [{ readyState: 1 }], sleeping: true });
  rooms.set(c.code, { code: c.code, players: [null] });
  homes.grid.setFee(a.code, 7);
  const by = Object.fromEntries(map.message().squares.map((s) => [s.code, s]));
  assert.equal(by[a.code].busy, true);
  assert.equal(by[b.code].busy, false, "asleep");
  assert.equal(by[c.code].busy, false, "nobody live");
  assert.equal(by[a.code].fee, 7);
  assert.equal(by[b.code].fee, null);
  assert.equal(by[a.code].attackers, 0);
});
