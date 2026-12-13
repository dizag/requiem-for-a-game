// open-maze-ghosts.test.mjs — owner 2026-11-28 (one ENTER): ENTER opens the
// player's home square as an open maze (shape openSq), and it starts with
// relay-numbers OPEN_MAZE_GHOSTS (4), not the 1-seat count. A sieged maze
// keeps its pinned count; open:true on a create is no longer a shape.
// Real newRoom, fake deps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as NewCore from "../src/core/index.js";
const Core = await import("./fixtures/core.mjs");

const require = createRequire(import.meta.url);
const { newRoom } = require("../server/join/steps-new-room.cjs");
const { OPEN_MAZE_GHOSTS } = require("../src/config/relay-numbers.cjs");
const STD_SET = NewCore.pluginsFor(NewCore.STD_PLUGINS.map((p) => p.id), NewCore.REGISTRY);
const clock = { now: () => 1, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => ({ unref() {} }), clearInterval: () => {} };

// the fake deps; `own` is what records.ownedBy answers, pins counts pinGhosts
function fakeDeps(own) {
  const reg = new Map();
  const spy = { pins: 0 };
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {}, values: () => reg.values() },
    records: { ownedBy: () => own }, siegeSeats: 8, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, gameNums: () => ({}), clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: { placeHome: () => ({ seed: 3 }) }, cooldowns: {}, timeline: { pushLog: () => {} },
    conquests: { pinGhosts: (r) => { spy.pins++; r.worldOpts = { ...r.worldOpts, ghosts: 1 }; } },
    seats: { seatsChanged: () => {} },
  };
  return { f, spy };
}

function run(f, ctx0) {
  const ctx = { ws: { cid: "ME" }, code: "ME-1", nick0: "Ann", mRules: "abcd0123",
                mSet: STD_SET, isCreate: true, r: null, ...ctx0 };
  assert.equal(newRoom.run(ctx, f), null);
  return ctx.r;
}

const ENTER = { conquest: true, sqc: { owner: "ME", seed: 7, form: "" },
                m: { proto: 2, worldOpts: { mode: "conquest" } } };

test("an open square opens with OPEN_MAZE_GHOSTS ghosts", () => {
  assert.equal(OPEN_MAZE_GHOSTS, 4);
  const { f, spy } = fakeDeps(null);
  const r = run(f, ENTER);
  assert.equal(r.kind, "conquest");
  assert.equal(r.open, true);
  assert.equal(r.N, f.siegeSeats);
  assert.equal(r.worldOpts.ghosts, OPEN_MAZE_GHOSTS);
  assert.equal(spy.pins, 0, "no 1-seat pin");
  const w = Core.createWorld({ ...r.worldOpts, seed: r.seed, nHeroes: r.N });
  assert.equal(w.ghosts.length, OPEN_MAZE_GHOSTS, "the world has them");
});

test("a sieged maze keeps the pinned count", () => {
  const { f, spy } = fakeDeps({ rules: "abcd0123", ownedAt: 5, ownedHash: "h" });
  const r = run(f, ENTER);
  assert.equal(r.sieged, true);
  assert.equal(r.open, undefined, "a sieged maze is not an open square");
  assert.equal(spy.pins, 1, "pinGhosts made its count");
});

test("open:true on a create is no longer a shape", () => {
  const { f, spy } = fakeDeps(null);
  const r = run(f, { conquest: false, m: { proto: 2, open: true } });
  assert.equal(r.open, undefined);
  assert.notEqual(r.kind, "conquest");
  assert.equal(r.openRoom, undefined);
  assert.equal(spy.pins, 0);
});
