// my-room-ghosts.test.mjs — owner 2026-11-28 (MY ROOM with kids): the
// ghosts barely chased, because MY ROOM kept the one ghost of a 1-seat
// world. It now starts with relay-numbers MY_ROOM_GHOSTS (4); a cold
// square keeps its pinned count. Real newRoom, fake deps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as NewCore from "../src/core/index.js";
const Core = await import("./fixtures/core.mjs");

const require = createRequire(import.meta.url);
const { newRoom } = require("../server/join/steps-new-room.cjs");
const { MY_ROOM_GHOSTS } = require("../src/config/relay-numbers.cjs");
const STD_SET = NewCore.pluginsFor(NewCore.STD_PLUGINS.map((p) => p.id), NewCore.REGISTRY);
const clock = { now: () => 1, setTimeout: () => 0, clearTimeout: () => {},
                setInterval: () => ({ unref() {} }), clearInterval: () => {} };

function myRoom() {
  const reg = new Map();
  let pinned = 0;
  const f = {
    registry: { nickRoom: () => null, setNickRoom: () => {}, get: (c) => reg.get(c),
                set: (c, r) => reg.set(c, r), clearEnded: () => {}, values: () => reg.values() },
    records: { ownedBy: () => null }, siegeSeats: 8, maxN: 9, hotDefault: () => true,
    randomSeed: () => 1, clock, proto: 2, vacancy: { markRoom: () => {} },
    homes: {}, cooldowns: {}, timeline: { pushLog: () => {} },
    conquests: { pinGhosts: () => { pinned++; } }, seats: { seatsChanged: () => {} },
  };
  const ctx = { ws: { cid: "ME" }, m: { proto: 2, open: true }, code: "ME-1", nick0: "Ann", conquest: false,
                mRules: "abcd0123", mSet: STD_SET, isCreate: true, r: null };
  assert.equal(newRoom.run(ctx, f), null);
  return { r: ctx.r, pinned };
}

test("MY ROOM starts with MY_ROOM_GHOSTS ghosts, not the 1-seat count", () => {
  assert.equal(MY_ROOM_GHOSTS, 4);
  const { r, pinned } = myRoom();
  assert.equal(r.openRoom, true);
  assert.equal(r.open, true);
  assert.equal(r.worldOpts.ghosts, MY_ROOM_GHOSTS);
  assert.equal(pinned, 0, "no 1-seat pin");
  const w = Core.createWorld({ ...r.worldOpts, seed: 7, nHeroes: 8 });
  assert.equal(w.ghosts.length, MY_ROOM_GHOSTS, "the world has them");
});
