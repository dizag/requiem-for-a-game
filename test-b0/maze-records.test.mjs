// maze-records.test.mjs — SOLID split Task 3: MazeRecords (the records of
// the conquered mazes and their writes to the store), and the startup load of
// a data file written before the split (real relay-store over a fake fs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MazeRecords, trimRecords, onSquare } = require("../server/world/maze-records.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { openStore } = require("../relay-store.cjs");
const NetServer = require("../net-server.js");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const fakeStore = (calls) => ({
  putRecord: (rec) => { calls.push(["putRecord", rec]); return Promise.resolve(); },
  dropRecord: (code) => { calls.push(["dropRecord", code]); return Promise.resolve(); },
});
const make = (calls = [], homes = {}) => new MazeRecords({
  store: fakeStore(calls), homeMax: RelayNumbers.HOME_MAX,
  onStoreErr: (what) => () => calls.push(["err", what]),
  homeSq: (cid) => homes[cid] || null,
});
// a record as the owner outcome writes it (net-server putRec call)
const recOf = (code, extra = {}) => ({
  code, cid: "cid-A", ownerSeat: 0, seed: 99, ownedAt: 1000, ownedHash: 42, snap: null,
  rules: "abc", plugins: ["std"], pluginSet: [{ id: "std", fn: () => 1 }], baseOpts: { lives: 3 },
  ghosts: 4, map: "", label: "Ann", ...extra,
});

test("trimRecords is still exported from net-server.js, the same function", () => {
  assert.equal(NetServer.trimRecords, trimRecords);
  assert.equal(onSquare({ x: 0, y: 1 }), true);
  assert.equal(onSquare({ x: 0.5, y: 1 }), false);
});

test("recToStore keeps today's keys", () => {
  const m = make();
  const rec = recOf("MAZE-1", { x: 2, y: 3 });
  const o = m.recToStore(rec);
  assert.deepEqual(Object.keys(o), ["code", "cid", "ownerSeat", "seed", "ownedAt", "ownedHash", "snap",
    "rules", "plugins", "baseOpts", "ghosts", "map", "label", "x", "y"]);
  assert.ok("pluginSet" in rec, "the record itself keeps its plugin set");
  assert.notEqual(o, rec);
});

test("putRec writes the stored copy, then trims to HOME_MAX oldest first", () => {
  const calls = [];
  const m = new MazeRecords({ store: fakeStore(calls), homeMax: 2,
                              onStoreErr: () => () => {}, homeSq: () => null });
  m.putRec(recOf("A", { x: 0, y: 0 }));   // on a square: never dropped
  m.putRec(recOf("B"));
  m.putRec(recOf("C"));
  m.putRec(recOf("D"));
  assert.deepEqual(calls.map((c) => c[0] === "putRecord" ? "put " + c[1].code : "drop " + c[1]),
                   ["put A", "put B", "put C", "drop B", "put D", "drop C"]);
  assert.deepEqual([...m.values()].map((r) => r.code), ["A", "D"]);
  assert.equal(calls[0][1].pluginSet, undefined);
});

test("HOME_MAX default cap comes from relay-numbers", () => {
  const calls = [];
  const m = make(calls);
  for (let i = 0; i <= RelayNumbers.HOME_MAX; i++) m.putRec(recOf("R" + i));
  assert.equal(m.has("R0"), false);
  assert.equal(m.has("R1"), true);
  assert.deepEqual(calls.filter((c) => c[0] === "dropRecord"), [["dropRecord", "R0"]]);
});

test("a record off the grid is kept but not on a cell", () => {
  const m = make();
  const rec = recOf("OFF");
  m.putRec(rec);
  assert.equal(m.get("OFF"), rec);
  assert.equal(m.recAt({ x: 0, y: 0 }), null);
  assert.equal(m.recAt(null), null);
});

test("recAt finds by square; ownedBy is the record on the CID's home", () => {
  const sq = { x: 1, y: 0, code: "MAZE-A26C5B1F" };
  const m = make([], { "cid-A": sq, "cid-B": sq });
  const rec = recOf("MAZE-A26C5B1F", { x: 1, y: 0 });
  m.putRec(rec);
  assert.equal(m.recAt({ x: 1, y: 0 }), rec);
  assert.equal(m.ownedBy("cid-A"), rec);
  assert.equal(m.ownedBy("cid-B"), null);   // the square, not the owner
  assert.equal(m.ownedBy("cid-C"), null);
});

test("ownedRec: a conquest room with rules whose owner holds the record", () => {
  const m = make();
  const rec = recOf("MAZE-X");
  m.putRec(rec);
  const r = { code: "MAZE-X", kind: "conquest", rules: "abc", owner: "cid-A" };
  assert.equal(m.ownedRec(r), rec);
  assert.equal(m.ownedRec({ ...r, owner: "cid-B" }), null);
  assert.equal(m.ownedRec({ ...r, kind: "pvp" }), null);
  assert.equal(m.ownedRec({ ...r, rules: null }), null);
  assert.equal(m.ownedRec(null), null);
});

test("dropRec forgets the record and its cell and drops it from the store", () => {
  const calls = [];
  const m = make(calls);
  const rec = recOf("MAZE-Y", { x: 4, y: 4 });
  m.putRec(rec);
  m.dropRec(rec);
  assert.equal(m.has("MAZE-Y"), false);
  assert.equal(m.recAt({ x: 4, y: 4 }), null);
  assert.deepEqual(calls.at(-1), ["dropRecord", "MAZE-Y"]);
});

test("mazeCodeOf and starterOk", () => {
  const m = make([], { "cid-A": { x: 0, y: 0, code: "MAZE-EF20228C" } });
  const old = m.mazeCodeOf("cid-A");
  assert.match(old, /^MAZE-[0-9A-F]{8}$/);
  assert.equal(m.starterOk("cid-A", old), true);
  assert.equal(m.starterOk("cid-A", "MAZE-EF20228C"), true);
  assert.equal(m.starterOk("cid-B", "MAZE-EF20228C"), false);
  assert.equal(m.starterOk("cid-B", old), false);
});

test("two MazeRecords are independent", () => {
  const a = make(), b = make();
  a.putRec(recOf("ONE", { x: 0, y: 0 }));
  assert.equal(b.has("ONE"), false);
  assert.equal(b.recAt({ x: 0, y: 0 }), null);
});

/* The data file as relay-store.cjs writes it today (v 1): squares keyed
   "x,y" (a square as relay-world's grid gives it, plus its fee slot), records
   keyed by code (recToStore: no pluginSet), known lists, wallets. */
const FIXTURE = {
  v: 1,
  squares: {
    "0,0": { x: 0, y: 0, code: "MAZE-EF20228C", form: "pacman-28x31-portals", owner: "cid-A",
             seed: 12345, gen: 0, idx: 0, placed: "cid-A", fee: null },
    "1,0": { x: 1, y: 0, code: "MAZE-A26C5B1F", form: "weave-50x70-portals", owner: "cid-B",
             seed: 12345, gen: 0, idx: 1, placed: "cid-B", fee: 5 },
  },
  records: {
    "MAZE-EF20228C": { code: "MAZE-EF20228C", cid: "cid-A", ownerSeat: 0, seed: 12345,
                       ownedAt: 1763500000000, ownedHash: 305419896, snap: null, rules: "00ff",
                       plugins: ["std"], baseOpts: { lives: 3 }, ghosts: 4, map: "",
                       label: "Ann", x: 0, y: 0 },
    "MAZE-0BADC0DE": { code: "MAZE-0BADC0DE", cid: "cid-C", ownerSeat: 1, seed: 7,
                       ownedAt: 1763400000000, ownedHash: 1, snap: null, rules: "00ff",
                       plugins: ["gone"], baseOpts: {}, ghosts: 2, map: "", label: "Cy" },
  },
  known: { "cid-A": ["0,0"], "cid-B": ["1,0", "0,0"] },
  wallets: { "cid-A": { points: 10, ledger: [{ delta: 10, why: "win", ref: "MAZE-EF20228C", at: 1 }] } },
};

test("a data file from before the split loads", async () => {
  const store = openStore({ path: "/data.json", flushMs: 1e9,
    fs: { readFileSync: () => JSON.stringify(FIXTURE) } });
  const d = await store.loadAll();
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 1, onStoreErr: () => () => {},
                                  addKnown: () => {} });
  const recs = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr: () => () => {},
                                 homeSq: (cid) => homes.homeSq(cid) });
  homes.load(d.squares);
  const seen = [], logs = [];
  const log = console.log;
  console.log = (s) => logs.push(s);
  try {
    recs.load(d.records, (ids) => {
      if (ids.includes("gone")) throw new Error("no gone");
      return ids.map((id) => ({ id }));
    }, (rec) => seen.push(rec.code));
  } finally { console.log = log; }
  assert.deepEqual(seen, ["MAZE-EF20228C", "MAZE-0BADC0DE"]);
  assert.deepEqual(logs, ["[свят] запис MAZE-0BADC0DE: добавките не се намериха — no gone"]);
  assert.deepEqual(homes.homeSq("cid-B"), FIXTURE.squares["1,0"]);
  const own = recs.ownedBy("cid-A");
  assert.equal(own.code, "MAZE-EF20228C");
  assert.deepEqual(own.pluginSet, [{ id: "std" }]);
  assert.deepEqual(recs.recToStore(own), FIXTURE.records["MAZE-EF20228C"]);
  assert.equal(recs.get("MAZE-0BADC0DE").pluginSet, undefined);
  assert.equal(recs.recAt({ x: 1, y: 0 }), null);
  // the next place goes past the loaded squares
  assert.equal(homes.placeHome("cid-D").idx, 2);
});
