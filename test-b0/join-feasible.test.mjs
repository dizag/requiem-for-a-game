// join-feasible.test.mjs — owner 2026-11-28: "само едно от децата може да
// влезе в лабиринта не и аз". A late taker's archive starts at its BACK
// tick (its empty window is in r.vac); the room must still be joinable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { seatOk } = require("../server/rooms/archive-dense.cjs");

const dense = (from, to) => new Map(Array.from({ length: to - from }, (_, i) => [from + i, 0]));
const room = (arch, vac, extra = {}) => ({ N: 2, free: new Set(), arch: new Map(arch), vac: new Map(vac), ...extra });
const feasible = (r) => [0, 1].every((s) => r.free.has(s) || seatOk(r, s));

test("a late taker (archive from its BACK tick, window closed there) is joinable", () => {
  const r = room([[0, dense(0, 300)], [1, dense(286, 300)]], [[1, [[0, 286]]]]);
  assert.equal(feasible(r), true);
});

test("a real hole while the hero is on the scene still stalls the room", () => {
  const a = dense(286, 300); a.delete(290);
  const r = room([[0, dense(0, 300)], [1, a]], [[1, [[0, 286]]]]);
  assert.equal(feasible(r), false);
});

test("no vac timeline: dense from 0 or stalled, as before", () => {
  assert.equal(feasible(room([[0, dense(0, 10)], [1, dense(0, 10)]], [])), true);
  assert.equal(feasible(room([[0, dense(0, 10)], [1, dense(3, 10)]], [])), false);
});

test("a seat in its open window (or a free one) does not block", () => {
  assert.equal(feasible(room([[0, dense(0, 10)]], [[1, [[0, null]]]])), true);
  const r = room([[0, dense(0, 10)]], []); r.free.add(1);
  assert.equal(feasible(r), true);
});
