// vacancy-guest-drop.test.mjs — final fix wave I2 (spec: a guest's CID is
// never persisted beyond today's vacating rules). When Vacancy frees the last
// square of a guest ("g-" id), its player doc goes through the store port's
// dropPlayer op (commit). A non-guest id, or a guest that still owns a
// square, keeps its doc. Without a store (the old wiring) nothing is
// dropped. A failed commit is logged, never thrown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Vacancy } = require("../server/world/vacancy.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const RESUME = 1000;
const fakeClock = () => {
  const c = { t: 0 };
  c.now = () => c.t;
  c.setInterval = () => ({ unref() {} }); c.clearInterval = () => {};
  c.setTimeout = () => {}; c.clearTimeout = () => {};
  return c;
};
const quiet = () => {};
function make({ store, withStore = true, failCommit = false } = {}) {
  const clock = fakeClock(), sockets = [], commits = [], errs = [];
  const port = store || openStore();
  const seen = { ...port, commit: (ops) => { commits.push(ops);
                                             return failCommit ? Promise.reject(new Error("down")) : port.commit(ops); } };
  const onStoreErr = () => () => {};
  const homes = new HomeSquares({ store: seen, world: WORLD, rnd: () => 7, onStoreErr, addKnown: quiet });
  const records = new MazeRecords({ store: seen, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store: seen, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  const rooms = new RoomRegistry({ endedMs: 0, clock });
  const vacancy = new Vacancy({ rooms, homes, records, knowledge, clock, resumeMs: RESUME,
                                dropRoom: (r) => rooms.delete(r.code), tagOf: (cid) => "tag-" + cid,
                                clients: () => sockets,
                                ...(withStore ? { store: seen, onStoreErr: (what) => (e) => errs.push([what, e.message]) } : {}) });
  homes.load([]);
  return { homes, vacancy, clock, port, commits, errs };
}
const goneAndSwept = async ({ vacancy, clock }, cid) => {
  vacancy.cidMaybeGone(cid);
  clock.t += RESUME; vacancy.sweepWorld();
  clock.t += RESUME; vacancy.sweepWorld();
  await new Promise((r) => setImmediate(r));
};

test("a guest's last square vacated: its player doc is dropped through commit", async () => {
  const w = make();
  w.homes.placeHome("g-abc");
  await w.port.addPoints("g-abc", 5, "test");
  await w.port.putKnown("g-abc", ["0,0"]);
  await goneAndSwept(w, "g-abc");
  assert.equal(w.homes.grid.ownedBy("g-abc").length, 0);
  assert.deepEqual(w.commits, [[{ k: "dropPlayer", pid: "g-abc" }]]);
  assert.deepEqual(await w.port.getWallet("g-abc"), { points: 0 });
  assert.deepEqual(await w.port.getKnown("g-abc"), []);
});

test("a non-guest id keeps its doc when its square is vacated", async () => {
  const w = make();
  w.homes.placeHome("cid-A");
  await goneAndSwept(w, "cid-A");
  assert.equal(w.homes.grid.ownedBy("cid-A").length, 0);
  assert.deepEqual(w.commits, []);
});

test("a guest that still owns a square keeps its doc", async () => {
  const w = make();
  w.homes.placeHome("g-two");
  const sq = w.homes.homeSq("g-two");
  // Market T9: the grown squares (Ruling 4) make the cell next door real; a far cell is not
  assert.equal(w.homes.grid.give(sq.x + 99, sq.y, "g-two"), null);   // no such square: nothing given
  const other = w.homes.placeHome("g-other");
  w.homes.grid.give(other.x, other.y, "g-two");        // g-two owns two squares now
  assert.equal(w.homes.grid.ownedBy("g-two").length, 2);
  w.vacancy.freeSquare(w.homes.grid.ownedBy("g-two")[0], "test");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.commits, []);
  w.vacancy.freeSquare(w.homes.grid.ownedBy("g-two")[0], "test");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.commits, [[{ k: "dropPlayer", pid: "g-two" }]]);
});

test("without a store, nothing is dropped (the old wiring)", async () => {
  const w = make({ withStore: false });
  w.homes.placeHome("g-abc");
  await goneAndSwept(w, "g-abc");
  assert.equal(w.homes.grid.ownedBy("g-abc").length, 0);
  assert.deepEqual(w.commits, []);
});

test("a failed drop is logged, never thrown", async () => {
  const w = make({ failCommit: true });
  w.homes.placeHome("g-abc");
  await goneAndSwept(w, "g-abc");
  assert.equal(w.errs.length, 1);
  assert.equal(w.errs[0][1], "down");
});
