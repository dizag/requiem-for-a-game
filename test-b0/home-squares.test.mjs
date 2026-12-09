// home-squares.test.mjs — SOLID split Task 3: HomeSquares (the world grid of
// the home squares and its writes to the store). Real relay-world grid,
// fake store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { HomeSquares, cellOf } = require("../server/world/home-squares.cjs");
const WORLD = require("../src/config/world.json");

const fakeStore = (calls) => ({
  putSquare: (sq) => { calls.push(["putSquare", sq]); return Promise.resolve(); },
});
const make = (calls = [], known = []) => new HomeSquares({
  store: fakeStore(calls), world: WORLD, rnd: () => 7,
  onStoreErr: (what) => () => calls.push(["err", what]),
  addKnown: (cid, x, y) => known.push([cid, x, y]),
});

test("cellOf is the x,y key", () => {
  assert.equal(cellOf(3, -2), "3,-2");
  assert.equal(make().cellOf(0, 5), "0,5");
});

test("placeHome gives the same square twice for one CID", () => {
  const h = make();
  h.load([]);
  const a = h.placeHome("cid-A");
  const b = h.placeHome("cid-A");
  assert.deepEqual(a, b);
  assert.deepEqual(h.homeSq("cid-A"), a);
  assert.notDeepEqual(h.placeHome("cid-B"), a);
  assert.equal(h.homeSq(""), null);
});

// Market T9: load writes the grown squares and the market (Rulings 4, 5) —
// all free, the market last at world.json "market"; a reload of the saved
// squares writes nothing
test("load writes the grown squares and the market once", () => {
  const calls = [];
  const h = make(calls);
  h.load([]);
  const sqs = calls.map(([op, sq]) => (assert.equal(op, "putSquare"), sq));
  const market = sqs[sqs.length - 1];
  assert.equal(market.kind, "market");
  assert.deepEqual([market.x, market.y, market.owner], [WORLD.market.x, WORLD.market.y, null]);
  assert.deepEqual(sqs.filter((sq) => sq.owner !== null || sq.kind === "market"), [market]);
  const again = [];
  make(again).load(sqs);
  assert.deepEqual(again, []);
});

test("placeHome writes through the store", () => {
  const calls = [], known = [];
  const h = make(calls, known);
  h.load([]);
  calls.length = 0;                 // Market T9: load's own writes are checked above
  const sq = h.placeHome("cid-A");
  assert.deepEqual(calls, [["putSquare", sq]]);
  assert.deepEqual(known, [["cid-A", sq.x, sq.y]]);
  h.placeHome("cid-A");             // nothing changed: no write, still known
  assert.equal(calls.length, 1);
  assert.equal(known.length, 2);
});

test("a refused square write is reported with its cell", async () => {
  const errs = [];
  const h = new HomeSquares({
    store: { putSquare: () => Promise.reject(new Error("x")) }, world: WORLD, rnd: () => 1,
    onStoreErr: (what) => () => errs.push(what), addKnown: () => {},
  });
  h.load([]);
  await new Promise((r) => setImmediate(r));
  assert.equal(errs.at(-1), "квадрат " + WORLD.market.x + "," + WORLD.market.y);   // Market T9: load's last write is the market
  errs.length = 0;
  h.placeHome("cid-A");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(errs, ["квадрат 0,0"]);
});

test("grid is null until load, then the loaded squares", () => {
  const h = make();
  assert.equal(h.grid, null);
  const sq = { x: 0, y: 0, code: "MAZE-EF20228C", form: "pacman-28x31-portals", owner: "cid-A",
               seed: 12345, gen: 0, idx: 0, placed: "cid-A", fee: null };
  h.load([sq]);
  assert.deepEqual(h.grid.at(0, 0), sq);
  assert.deepEqual(h.homeSq("cid-A"), sq);
});
