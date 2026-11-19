// relay-foundations.test.mjs — SOLID split Task 1: the relay-only numbers
// (src/config/relay-numbers.cjs), the event bus (server/events.cjs), the
// room registry (server/rooms/room-registry.cjs) and the archive ring
// (server/rooms/archive-ring.cjs). Pure classes, fake clock, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const N = require("../src/config/relay-numbers.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { ArchiveRing } = require("../server/rooms/archive-ring.cjs");

const fakeClock = (t = 1000) => ({ t, now() { return this.t; } });

test("sweepMs matches the old formula", () => {
  const old = (ms) => Math.max(50, Math.min(1000, Math.round(ms / 3)));
  assert.equal(N.sweepMs(15000), 1000);
  assert.equal(N.sweepMs(90), 50);
  assert.equal(N.sweepMs(1500), 500);
  for (const ms of [0, 1, 149, 150, 151, 2999, 3000, 3001, 60000]) assert.equal(N.sweepMs(ms), old(ms));
  assert.deepEqual([N.HOME_MAX, N.SWEEP_DIV, N.SWEEP_MIN_MS, N.SWEEP_MAX_MS, N.COOL_MIN, N.COOL_MAX],
                   [1024, 3, 50, 1000, 20, 6000]);
  assert.ok(Object.isFrozen(N));
});

test("events fire in order", () => {
  const ev = new RelayEvents(), seen = [];
  ev.on("x", (a, b) => seen.push("1:" + a + b));
  ev.on("x", (a, b) => seen.push("2:" + a + b));
  ev.on("y", () => seen.push("y"));
  ev.emit("x", "a", "b");
  ev.emit("none");
  assert.deepEqual(seen, ["1:ab", "2:ab"]);
});

test("two registries are independent", () => {
  const a = new RoomRegistry({ endedMs: 60000, clock: fakeClock() });
  const b = new RoomRegistry({ endedMs: 60000, clock: fakeClock() });
  const r = { code: "AB" };
  a.set("AB", r);
  assert.equal(a.get("AB"), r);
  assert.ok(a.has("AB"));
  assert.equal(a.rooms.get("AB"), r);
  assert.ok(a.rooms instanceof Map);
  assert.deepEqual([...a.values()], [r]);
  assert.equal(b.get("AB"), undefined);
  assert.ok(!b.has("AB"));
  a.markEnded("AB", { seed: 7 });
  assert.equal(b.endedInfo("AB"), null);
  a.setNickRoom("bob", "AB");
  assert.equal(b.nickRoom("bob"), undefined);
  a.delete("AB");
  assert.ok(!a.has("AB"));
});

test("ended expires after endedMs", () => {
  const clock = fakeClock(5000);
  const reg = new RoomRegistry({ endedMs: 60000, clock });
  assert.equal(reg.endedInfo("AB"), null);
  reg.markEnded("AB", { seed: 42 });
  clock.t = 5000 + 59999;
  assert.deepEqual(reg.endedInfo("AB"), { at: 5000, seed: 42 });
  clock.t = 5000 + 60000;
  assert.equal(reg.endedInfo("AB"), null);
  // a new world on the code clears the mark
  clock.t = 6000;
  assert.ok(reg.endedInfo("AB"));
  reg.clearEnded("AB");
  assert.equal(reg.endedInfo("AB"), null);
  // at most 64 marks: the oldest goes first
  for (let i = 0; i < 65; i++) reg.markEnded("C" + i, { seed: i });
  assert.equal(reg.endedInfo("C0"), null);
  assert.ok(reg.endedInfo("C1"));
  assert.ok(reg.endedInfo("C64"));
});

test("endedMs 0 keeps the old behaviour", () => {
  const reg = new RoomRegistry({ endedMs: 0, clock: fakeClock() });
  reg.markEnded("AB", { seed: 1 });
  assert.equal(reg.endedInfo("AB"), null);
});

test("nick maps to one room", () => {
  const reg = new RoomRegistry({ endedMs: 60000, clock: fakeClock() });
  reg.setNickRoom("bob", "AB");
  reg.setNickRoom("bob", "CD");
  reg.setNickRoom("amy", "CD");
  reg.setNickRoom("eve", "AB");
  assert.equal(reg.nickRoom("bob"), "CD");
  reg.dropNick("eve");
  assert.equal(reg.nickRoom("eve"), undefined);
  reg.dropRoomNicks("CD");
  assert.equal(reg.nickRoom("bob"), undefined);
  assert.equal(reg.nickRoom("amy"), undefined);
});

test("archive ring keeps both caps", () => {
  const size = (e) => JSON.stringify(e).length;
  const sum = (ring) => ring.list().reduce((s, e) => s + size(e), 0);
  // count cap: the oldest goes first
  const a = new ArchiveRing({ maxRooms: 3, maxBytes: 1e9 });
  for (let i = 0; i < 5; i++) a.push({ стая: "R" + i });
  assert.deepEqual(a.list().map((e) => e.стая), ["R2", "R3", "R4"]);
  assert.equal(a.bytes(), sum(a));
  // byte cap: the oldest goes first, but the newest always stays
  const e0 = { стая: "A", кадри: "x".repeat(40) };
  const b = new ArchiveRing({ maxRooms: 100, maxBytes: size(e0) * 2 });
  b.push(e0); b.push({ стая: "B", кадри: "x".repeat(40) });
  assert.equal(b.list().length, 2);
  b.push({ стая: "C", кадри: "x".repeat(40) });
  assert.deepEqual(b.list().map((e) => e.стая), ["B", "C"]);
  assert.equal(b.bytes(), sum(b));
  b.push({ стая: "BIG", кадри: "x".repeat(500) });
  assert.deepEqual(b.list().map((e) => e.стая), ["BIG"]);
  assert.equal(b.bytes(), sum(b));
  // list() is a copy: the caller cannot change the ring
  b.list().length = 0;
  assert.equal(b.list().length, 1);
});
