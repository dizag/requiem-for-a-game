// hue-book.test.mjs — a player's colour square: HueBook (set once, login
// merge), its store op / section ({k:"hue"}, hues), PlayerMove's commit and
// MapKnowledge's colour that stays when the placed square is lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { HueBook } = require("../server/world/hue-book.cjs");
const { openStore } = require("../relay-store.cjs");
const { checkOp, checkData } = require("../server/store/store-data.cjs");
const { refsOfOps, toDoc, dataOf } = require("../server/store/firestore-layout.cjs");
const { PlayerMove } = require("../server/identity/player-move.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-hue-")), "world.json");
const book = (commits = [], fail = false) => new HueBook({
  store: { commit: (ops) => { commits.push(ops); return fail ? Promise.reject(new Error("x")) : Promise.resolve(); } },
  onStoreErr: (what) => () => commits.push(["err", what]), tagOf: (c) => "tag-" + c });

test("HueBook: claim sets once, commits one op, never changes", () => {
  const commits = [], b = book(commits);
  assert.equal(b.of("a"), null);
  assert.equal(b.claim("a", { x: 1, y: 2 }), true);
  assert.equal(b.claim("a", { x: 5, y: 5 }), false);
  assert.deepEqual(b.of("a"), { x: 1, y: 2 });
  assert.deepEqual(commits, [[{ k: "hue", pid: "a", sq: { x: 1, y: 2 } }]]);
  b.of("a").x = 9;                                  // a copy
  assert.deepEqual(b.of("a"), { x: 1, y: 2 });
  assert.equal(b.claim("", { x: 1, y: 1 }), false);
  assert.equal(b.claim("z", null), false);
});

test("HueBook: a failed commit is logged, the colour stays", async () => {
  const commits = [], b = book(commits, true);
  b.claim("a", { x: 0, y: 0 });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(commits[1], ["err", "цвят на tag-a"]);
  assert.deepEqual(b.of("a"), { x: 0, y: 0 });
});

test("HueBook: load and move (to keeps its own, else takes from's)", () => {
  const b = book();
  b.load({ g: { x: 1, y: 1 }, u: { x: 2, y: 2 }, h: { x: 3, y: 3 } });
  assert.deepEqual(b.move("g", "u"), { x: 2, y: 2 });
  assert.equal(b.of("g"), null);
  assert.deepEqual(b.move("h", "n"), { x: 3, y: 3 });
  assert.deepEqual([b.of("h"), b.of("n")], [null, { x: 3, y: 3 }]);
  assert.equal(b.move("none", "m"), null);
  b.load(null);
});

test("store: hue op round-trips, drops with the player, file keeps it", async () => {
  const s = openStore({});
  await s.commit([{ k: "hue", pid: "u1", sq: { x: 3, y: -1 } }, { k: "hue", pid: "g1", sq: { x: 0, y: 0 } }]);
  assert.deepEqual(await s.loadHues(), { u1: { x: 3, y: -1 }, g1: { x: 0, y: 0 } });
  await s.commit([{ k: "dropPlayer", pid: "g1" }]);
  assert.deepEqual(await s.loadHues(), { u1: { x: 3, y: -1 } });
  const page = await s.exportPage("hues");
  assert.deepEqual(page.items, [["u1", { x: 3, y: -1 }]]);
  const p = tmpFile();
  const f = openStore({ path: p, flushMs: 5 });
  await f.commit([{ k: "hue", pid: "u1", sq: { x: 1, y: 2 } }]);
  await f.close();
  const g = openStore({ path: p });
  assert.deepEqual(await g.loadHues(), { u1: { x: 1, y: 2 } });
  await g.close();
});

test("store: a file without hues loads, and writes none", async () => {
  const p = tmpFile();
  fs.writeFileSync(p, JSON.stringify({ v: 1, squares: {}, records: {}, known: {}, wallets: {} }));
  const s = openStore({ path: p, flushMs: 5 });
  assert.deepEqual(await s.loadHues(), {});
  await s.putKnown("a", ["1,1"]);
  await s.close();
  assert.equal("hues" in JSON.parse(fs.readFileSync(p, "utf8")), false);
});

test("checkOp / checkData refuse a bad hue", () => {
  assert.equal(checkOp({ k: "hue", pid: "u", sq: { x: 1, y: 2 } }), null);
  for (const bad of [{ k: "hue", pid: "", sq: { x: 1, y: 2 } }, { k: "hue", pid: "u" },
    { k: "hue", pid: "u", sq: { x: 1.5, y: 2 } }, { k: "hue", pid: "u", sq: { x: "1", y: 2 } }])
    assert.notEqual(checkOp(bad), null, JSON.stringify(bad));
  const d = { v: 1, squares: {}, records: {}, known: {}, wallets: {}, hues: { u: { x: 1, y: 2 } } };
  assert.equal(checkData(d), null);
  assert.notEqual(checkData({ ...d, hues: { u: { x: 1 } } }), null);
});

test("firestore layout: the hue lives in the player's doc and reads back", () => {
  const data = dataOf({ players: [["u1", { hue: { x: 4, y: 5 } }]] });
  assert.deepEqual(data.hues.u1, { x: 4, y: 5 });
  const ops = [{ k: "hue", pid: "u1", sq: { x: 4, y: 5 } }];
  const [r] = refsOfOps(ops);
  assert.equal(r.key, "players/u1");
  assert.deepEqual(toDoc(data, r), { hue: { x: 4, y: 5 } });
});

test("PlayerMove: the account takes the guest's colour and commits it", async () => {
  const none = () => [], commits = [];
  const hues = book();
  hues.load({ "g-a": { x: 1, y: 1 } });
  const m = new PlayerMove({
    grid: { moveOwner: none }, records: { moveOwner: none }, knowledge: { moveList: none },
    wallets: { moveAll: () => 0 }, homes: { homeSq: () => null }, vacancy: { forget() {} },
    store: { commit: async (ops) => { commits.push(ops); } }, rooms: { values: () => [], nickRoom: () => undefined },
    clients: none, tagOf: (c) => c, onStoreErr: () => (e) => { throw e; }, hues });
  await m.move("g-a", "u1");
  assert.deepEqual(hues.of("u1"), { x: 1, y: 1 });
  assert.ok(commits[0].some((o) => o.k === "hue" && o.pid === "u1" && o.sq.x === 1));
  assert.ok(commits[0].some((o) => o.k === "dropPlayer" && o.pid === "g-a"));
});

function world() {
  const store = { putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
                  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve(),
                  commit: () => Promise.resolve() };
  const onStoreErr = () => () => {};
  const hues = new HueBook({ store, onStoreErr, tagOf: (c) => c });
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr, addKnown: () => {},
                                  claimHue: (cid, sq) => hues.claim(cid, sq) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr, tagOf: (c) => c,
                                       socketsOf: () => [], hues });
  homes.load([]);
  return { homes, records, knowledge, hues };
}

test("MapKnowledge: the colour square stays when the placed square is given away", () => {
  const { homes, records, knowledge: k, hues } = world();
  const a = homes.placeHome("cid-A");
  const first = { x: a.x, y: a.y };
  assert.deepEqual(hues.of("cid-A"), first);
  homes.placeHome("cid-B");
  // cid-A owns a second square, then loses its placed one to cid-B
  const other = homes.placeHome("cid-C");
  homes.grid.give(other.x, other.y, "cid-A");
  records.putRec({ code: "C1", cid: "cid-A", label: "A", x: other.x, y: other.y, rules: "r", plugins: [] });
  assert.deepEqual(k.ownerHome(homes.grid.at(other.x, other.y)), first);
  homes.grid.give(first.x, first.y, "cid-B");
  assert.notDeepEqual(homes.homeSq("cid-A") && { x: homes.homeSq("cid-A").x, y: homes.homeSq("cid-A").y }, first);
  assert.deepEqual(k.ownerHome(homes.grid.at(other.x, other.y)), first, "colour did not move");
  assert.deepEqual(k.seatsOf({ seatCid: ["cid-A", null], N: 2 }), [first, null]);
});

test("MapKnowledge: a player with no colour claims its current home", () => {
  const { homes, knowledge: k, hues } = world();
  homes.claimHue = () => {};                       // an old player: placed before the HueBook
  const a = homes.placeHome("cid-A");
  assert.equal(hues.of("cid-A"), null);
  assert.deepEqual(k.seatsOf({ seatCid: ["cid-A"], N: 1 }), [{ x: a.x, y: a.y }]);
  assert.deepEqual(hues.of("cid-A"), { x: a.x, y: a.y }, "claimed now");
  assert.deepEqual(k.seatsOf({ seatCid: ["nobody"], N: 1 }), [null]);
});
