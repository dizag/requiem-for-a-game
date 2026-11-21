// mission-reports.test.mjs — economy Task 6: MissionReports. The relay
// collects each live seat's {t:"K", tick, r, h}; equal values emit
// "report" once, different ones are dropped (K-DROP) and the room lives
// on. Real RoomTimeline and SeatQueries, the real Outcomes.oState; fake
// clock (timers kept, not fired), sockets and registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionReports, reportKey } = require("../server/mission/mission-reports.cjs");
const { Outcomes } = require("../server/rooms/outcomes.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const N = require("../src/config/relay-numbers.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const make = () => {
  let t = 100000, n = 0;
  const timers = new Map();
  const clock = {
    now: () => t, set: (v) => { t = v; },
    setTimeout: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => timers.delete(id),
  };
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const rooms = new Map();
  const registry = { get: (c) => rooms.get(c) };
  const queries = new SeatQueries();
  const kills = [];
  const outcomes = new Outcomes({
    registry, timeline, clock, queries, snapJudge: { noteH: () => {} },
    records: { ownedRec: () => null }, conquests: {},
    killRoom: (r, why) => kills.push(why),
    oWait: 2000, oLag: 10, oAhead: 40, oPoll: 200, cmdMax: 1024,
  });
  const emitted = [];
  const events = { on() {}, emit: (name, arg) => emitted.push([name, arg]) };
  const reports = new MissionReports({ registry, queries, outcomes, events, timeline, clock,
                                       oPoll: 200, oAhead: 40, cmdMax: 1024 });
  return { reports, clock, timers, rooms, kills, emitted };
};
const room = (env, players, extra = {}) => {
  const r = { code: "MR1", N: players.length, players, seq: 0, log: [], rules: "ab",
              started: true, top: new Map(), cmds: new Map(), ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } });
  env.rooms.set(r.code, r);
  return r;
};
const K = (tick, e, h = 7) => ({ t: "K", tick, r: e, h });
const BUF = { length: 40 };
const two = (env) => {
  const a = sock("A", { topAt: 100000 }), b = sock("B", { topAt: 100000 });
  const r = room(env, [a, b]);
  r.top.set(0, 22); r.top.set(1, 21);
  return { a, b, r };
};

test("the key is tick|k|seat|ref", () => {
  assert.equal(reportKey(20, { k: "pkgTaken", seat: 1, ref: "3,4", x: 9 }), "20|pkgTaken|1|3,4");
  assert.equal(reportKey(5, { k: "pkgPlaced", ref: "1,2" }), "5|pkgPlaced|-|1,2");
  assert.equal(reportKey(5, { k: "spent", seat: 0 }), "5|spent|0|");
  assert.equal(N.REPORT_OPEN_MAX, 256);
});

test("two equal reports emit once", () => {
  const env = make();
  const { a, b, r } = two(env);
  const e = { k: "pkgTaken", seat: 0, ref: "3,4" };
  env.reports.onReport(a, K(20, e), BUF);
  assert.equal(env.emitted.length, 0, "held for B");
  assert.equal(r.kRep.size, 1);
  assert.equal(env.timers.size, 1, "re-checked every O_POLL");
  env.reports.onReport(b, K(20, { ...e }), BUF);
  assert.deepEqual(env.emitted, [["report", { r, tick: 20, e }]]);
  assert.equal(r.kRep.size, 0);
  assert.equal(env.timers.size, 0, "the poll is cleared");
  // a third, repeated report emits nothing
  env.reports.onReport(a, K(20, e), BUF);
  env.reports.onReport(b, K(20, e), BUF);
  assert.equal(env.emitted.length, 1);
  assert.equal(r.kRep.size, 0);
});

test("one seat says seat 0 took, the other says seat 1: dropped, no emit, room alive", () => {
  const env = make();
  const { a, b, r } = two(env);
  env.reports.onReport(a, K(20, { k: "pkgTaken", seat: 0, ref: "3,4" }), BUF);
  env.reports.onReport(b, K(20, { k: "pkgTaken", seat: 1, ref: "3,4" }), BUF);
  // different seats are different keys: each waits for the other seat, whose
  // frontier then passes T + O_LAG without it — a dissent
  assert.equal(env.emitted.length, 0);
  r.top.set(0, 31); r.top.set(1, 31);
  env.reports.noteTop(r);
  assert.equal(env.emitted.length, 0, "no emit");
  assert.deepEqual(env.kills, [], "killRoom is never called");
  const drops = r.log.filter((l) => l.t === "K-DROP").map((l) => l.k).sort();
  assert.deepEqual(drops, ["20|pkgTaken|0|3,4", "20|pkgTaken|1|3,4"]);
  assert.equal(r.kRep.size, 0);
  assert.equal(env.rooms.get("MR1"), r, "room alive");
  // a late repeat of a dropped key does not reopen it
  env.reports.onReport(a, K(20, { k: "pkgTaken", seat: 0, ref: "3,4" }), BUF);
  assert.equal(r.kRep.size, 0);
  assert.equal(env.emitted.length, 0);
});

test("one seat silent and stalled: emits on the other's report after noteTop", () => {
  const env = make();
  const { a, b, r } = two(env);
  const e = { k: "carried", seat: 0, ref: "7" };
  env.reports.onReport(a, K(20, e), BUF);
  assert.equal(env.emitted.length, 0, "B still progresses");
  env.clock.set(100000 + 2000);         // B committed nothing for O_WAIT
  a.topAt = env.clock.now();
  r.top.set(0, 25);
  env.reports.noteTop(r);
  assert.deepEqual(env.emitted, [["report", { r, tick: 20, e }]]);
  assert.equal(b.sent.length, 0);
});

test("bad kind ignored", () => {
  const env = make();
  const { a, b, r } = two(env);
  env.reports.onReport(a, K(20, { k: "pkgStolen", seat: 0 }), BUF);
  env.reports.onReport(a, K(20, { seat: 0 }), BUF);
  env.reports.onReport(a, K(20, null), BUF);
  assert.equal(r.kRep, undefined);
  // a watcher, a non-seated socket, an oversized message
  const w = sock("W", { watch: true, room: r, idx: 0 });
  env.reports.onReport(w, K(20, { k: "spent", seat: 0 }), BUF);
  const x = sock("X", { room: r, idx: 1 });
  env.reports.onReport(x, K(20, { k: "spent", seat: 0 }), BUF);
  env.reports.onReport(a, K(20, { k: "spent", seat: 0 }), { length: 2000 });
  assert.equal(r.kRep, undefined);
  assert.equal(env.emitted.length, 0);
  void b;
});

test("key ignores fields beyond k/seat/ref", () => {
  const env = make();
  const { a, b, r } = two(env);
  env.reports.onReport(a, K(20, { k: "pkgDropped", seat: 0, ref: "3,4", x: 3 }), BUF);
  env.reports.onReport(b, K(20, { k: "pkgDropped", seat: 0, ref: "3,4", x: 4 }), BUF);
  assert.equal(env.emitted.length, 0, "a different x under the same key is dissent");
  assert.deepEqual(r.log.filter((l) => l.t === "K-DROP").map((l) => l.k), ["20|pkgDropped|0|3,4"]);
  assert.deepEqual(env.kills, []);
});

test("the open reports are capped at REPORT_OPEN_MAX", () => {
  const env = make();
  const { a, r } = two(env);
  for (let i = 0; i <= N.REPORT_OPEN_MAX; i++)
    env.reports.onReport(a, K(20, { k: "spent", seat: 0, ref: "r" + i }), BUF);
  assert.equal(r.kRep.size, N.REPORT_OPEN_MAX);
  assert.equal(r.log.at(-1).t, "K-FULL");
});

test("a far-future report is refused as K-FAR and cannot fill the open map", () => {
  const env = make();
  const { a, b, r } = two(env);
  // lowest frontier 21 + O_AHEAD 40 = 61: tick 62 is too far
  for (let i = 0; i <= N.REPORT_OPEN_MAX; i++)
    env.reports.onReport(a, K(62 + i, { k: "spent", seat: 0, ref: "f" + i }), BUF);
  assert.equal(r.kRep, undefined, "nothing opened");
  assert.equal(r.log.at(-1).t, "K-FAR");
  // a real report still goes through
  const e = { k: "spent", seat: 0, ref: "ok" };
  env.reports.onReport(a, K(61, e), BUF);
  env.reports.onReport(b, K(61, e), BUF);
  assert.deepEqual(env.emitted, [["report", { r, tick: 61, e }]]);
});
