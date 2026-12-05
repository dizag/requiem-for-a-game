// seats.test.mjs — SOLID split Task 9: SeatQueries (who plays now, the
// owner's reserved seat), Seats (the seat lifecycle: the cut, away -> out,
// the LAG_CUT sweep) and ResumeWindow (a closed seat socket). Real RoomTimeline; fake clock
// (its timers fired by hand), sockets, registry and collaborators.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { Seats } = require("../server/rooms/seats.cjs");
const { ResumeWindow } = require("../server/rooms/resume-window.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.terminate = () => { s.readyState = 3; s.terminated = true; };
  return s;
};
// a clock whose timers wait until the test fires them
const testClock = (t0) => {
  let t = t0, n = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { timers.set(++n, { fn, ms, every }); return n; };
  return {
    now: () => t, set: (v) => { t = v; }, timers,
    setTimeout: (fn, ms) => add(fn, ms, false), clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => add(fn, ms, true), clearInterval: (id) => timers.delete(id),
    fireMs: (ms) => {
      for (const [id, e] of Array.from(timers)) if (e.ms === ms) {
        if (!e.every) timers.delete(id);
        e.fn();
      }
    },
  };
};
const make = () => {
  const clock = testClock(100000);
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const rooms = new Map();
  const registry = { get: (c) => rooms.get(c), values: () => rooms.values() };
  const queries = new SeatQueries();
  const calls = [];
  const ownerCommands = {
    carrierOf: (r) => { for (let i = 0; i < r.N; i++) if (queries.seatLive(r, i)) return r.players[i]; return null; },
    carryXC: () => calls.push(["carryXC"]),
  };
  const transits = { endTransits: () => calls.push(["endTransits"]),
                     endTransit: (r, s) => calls.push(["endTransit", s]) };
  const restRoom = (r) => calls.push(["rest", r.code]);
  const allGone = (r) => r.players.every((p) => !p || p.readyState !== 1);
  const seats = new Seats({
    registry, timeline, clock, queries, ownerCommands, transits,
    cooldowns: { coolSeat: (r, cid, at, died, s) => calls.push(["coolSeat", cid, at, died, s]) },
    conquests: { attackersIn: () => 0 },
    sendNames: () => calls.push(["names"]), restRoom, allGone,
    awayMs: 9000, lagCut: 1500, dly: 3, tail: 8, holdMs: 60000,
  });
  const resume = new ResumeWindow({
    seats, snapJudge: { endSwap: (ws) => calls.push(["endSwap", ws.cid]) }, registry, timeline,
    clock, transits, restRoom, allGone, resumeMs: 4000, lagCut: 1500, pauseKeepMs: 2000,
  });
  return { seats, resume, queries, clock, timeline, rooms, calls };
};
const room = (players, extra = {}) => {
  const r = { code: "SE1", N: players.length, players, seq: 0, log: [], maxT: 10,
              arch: new Map(), vac: new Map(), started: true, ...extra };
  players.forEach((p, i) => { if (p) { p.room = r; p.idx = i; p.__idx = i; } });
  return r;
};
const V = (s) => s.sent.filter((m) => m.t === "V");

test("a seat with a live socket is live, a hole is not", () => {
  const { queries } = make();
  const a = sock("A"), b = sock("B"), c = sock("C", { readyState: 3 });
  const r = room([a, b, c, null], { free: new Set([1]) });
  assert.equal(queries.seatLive(r, 0), true);
  assert.equal(queries.seatLive(r, 1), false, "a hole");
  assert.equal(queries.seatLive(r, 2), false, "a closed socket");
  assert.equal(queries.seatLive(r, 3), false, "nobody");
  r.takers = new Map([[1, { ws: b }]]);
  assert.equal(queries.seatLive(r, 1), true, "a taker on a hole counts");
  assert.equal(queries.liveCount(r), 2);
});

test("the owner's seat is never handed to another identity", () => {
  const { queries } = make();
  const r = room([null, null, null], { owner: "OWN", ownerSeat: 1 });
  assert.equal(queries.reserved(r, 1, { cid: "X" }), true);
  assert.equal(queries.reserved(r, 1, { cid: "OWN" }), false, "the owner itself");
  assert.equal(queries.reserved(r, 0, { cid: "X" }), false, "another seat");
  delete r.owner;
  assert.equal(queries.reserved(r, 1, { cid: "X" }), false, "no owner");
});

test("a dropped seat gets the resume window, then becomes a hole", () => {
  const { resume, clock, rooms, calls } = make();
  const a = sock("A"), b = sock("B");
  const r = room([a, b]);
  rooms.set(r.code, r);
  a.readyState = 3;
  resume.onClose(a);
  assert.deepEqual(calls[0], ["endSwap", "A"], "the swap guard ends first");
  assert.ok(r.pending.has(0), "the window is open");
  assert.deepEqual(r.log.at(-1), { q: r.seq, t: "PEND", seat: 0, ms: 4000 });
  assert.deepEqual(b.sent.filter((m) => m.t === "p"), [{ t: "p", on: 1, src: 0 }]);
  assert.equal(V(b).length, 0, "no hole yet");
  clock.fireMs(2000);                       // the keepalive of the common pause
  assert.equal(b.sent.filter((m) => m.t === "p").length, 2);
  clock.fireMs(4000);                       // the window runs out
  assert.equal(r.pending.size, 0);
  assert.ok(r.free.has(0));
  assert.deepEqual(V(b), [{ t: "V", seat: 0, from: 11, codes: [], kind: "away" }]);
  assert.deepEqual(b.sent.filter((m) => m.t === "p").at(-1), { t: "p", on: 0, src: 0 });
  assert.deepEqual(calls.filter((c) => c[0] === "endTransit"), [["endTransit", 0]]);
  assert.equal(clock.timers.size, 0, "the keepalive stopped");
  assert.equal(calls.some((c) => c[0] === "rest"), false, "B still plays");
});

test("an away seat is cut at a common tick", () => {
  const { seats, clock, timeline, rooms, calls } = make();
  const a = sock("A"), b = sock("B"), c = sock("C");
  const r = room([a, b, c], { proto: 1 });
  rooms.set(r.code, r);
  seats.cutSeat(r, 0);
  assert.equal(a.sent.at(-1).t, "cut");
  assert.equal(V(a).length, 0, "the cut seat hears cut, not V");
  assert.equal(V(b)[0].kind, "away");
  assert.ok(r.pending.get(0).cut);
  const at = timeline.revivalTick(r, clock.now()).at;
  clock.fireMs(9000);                       // AWAY_MS: away -> out
  const outB = V(b).at(-1), outC = V(c).at(-1);
  assert.deepEqual(outB, { t: "V", seat: 0, from: at, kind: "out", codes: [] });
  assert.deepEqual(outC, outB, "every other seat hears the same tick");
  assert.equal(r.players[0], null);
  assert.ok(a.terminated);
  assert.deepEqual(calls.find((x) => x[0] === "coolSeat"), ["coolSeat", "A", clock.now(), false, 0]);
  assert.deepEqual(r.log.at(-1), { q: r.seq, t: "OUT", seat: 0, from: at });
});

test("lagSweep cuts a seat past the lag limit", () => {
  const { seats, clock, rooms } = make();
  const a = sock("A"), b = sock("B");
  const r = room([a, b], { proto: 1, top: new Map([[0, 100], [1, 50]]) });
  rooms.set(r.code, r);
  seats.start();                            // the 10 ms sweep over every room
  clock.fireMs(10);
  clock.set(100000 + 1499);
  clock.fireMs(10);
  assert.equal(b.sent.some((m) => m.t === "cut"), false, "not yet");
  clock.set(100000 + 1500);
  clock.fireMs(10);
  assert.deepEqual(b.sent.find((m) => m.t === "cut"), { t: "cut", from: 51 });
  assert.equal(a.sent.some((m) => m.t === "cut"), false, "the leader stays");
  assert.deepEqual(V(a), [{ t: "V", seat: 1, from: 51, codes: [], kind: "away" }]);
});

// owner 2026-12-05: a kid locked the phone in their maze and the visitor's
// game died ("паузата отиде на 60s"). A hidden tab keeps its pause alive,
// so after HOLD the relay must cut it even with the keepalive running.
test("lagSweep cuts a paused seat once the hold runs out, keepalive or not", () => {
  const { seats, clock, rooms } = make();
  const a = sock("A"), b = sock("B");
  const r = room([a, b], { proto: 1, top: new Map([[0, 100], [1, 50]]) });
  rooms.set(r.code, r);
  seats.start();
  const keep = () => { b.pausedUntil = clock.now() + 5000; b.pauseSince = b.pauseSince || 100000; };
  keep(); clock.fireMs(10);
  clock.set(100000 + 59999); keep(); clock.fireMs(10);
  assert.equal(b.sent.some((m) => m.t === "cut"), false, "the hold still covers it");
  clock.set(100000 + 60000); keep(); clock.fireMs(10);
  assert.deepEqual(b.sent.find((m) => m.t === "cut"), { t: "cut", from: 51 });
});

// seat states (2026-12-05): one answer to "where is my seat?" — the rules
// go in order, the first that holds wins
test("seatState: none/away/taken/paused/free/play", () => {
  const { queries } = make();
  const me = sock("ME"), a = sock("A"), b = sock("B");
  const r = room([a, b, null, null, me, null], { pending: new Map(), free: new Set([3]) });
  assert.equal(queries.seatState(null, 0, me, 100000), "none", "no room");
  assert.equal(queries.seatState({ ...r, sleeping: true }, 0, me, 100000), "none", "asleep");
  assert.equal(queries.seatState({ ...r, started: false }, 0, me, 100000), "none", "not started");
  r.pending.set(0, { cut: true });
  assert.equal(queries.seatState(r, 0, me, 100000), "away", "cut, its socket still open");
  assert.equal(queries.seatState(r, 1, me, 100000), "taken", "another live socket");
  r.pending.set(2, {});
  assert.equal(queries.seatState(r, 2, me, 100000), "paused", "the resume window");
  assert.equal(queries.seatState(r, 3, me, 100000), "free", "a hole");
  assert.equal(queries.seatState(r, 4, me, 100000), "play", "its own socket plays");
  me.pausedUntil = 100001;
  assert.equal(queries.seatState(r, 4, me, 100000), "paused", "its own socket in pause");
  r.owner = "OWN"; r.ownerSeat = 5;
  assert.equal(queries.seatState(r, 5, me, 100000), "taken", "the owner's reserved seat");
});

const { Lockstep } = require("../server/rooms/lockstep.cjs");
const { refuse, refuseC } = require("../server/protocol/wire.cjs");
const lockstepOf = (r, over = {}) => new Lockstep({
  registry: { get: (c) => (c === r.code ? r : undefined) }, timeline: {}, clock: { now: () => 100000 },
  queries: new SeatQueries(), portal: { foreign: () => false }, records: { ownedRec: () => null },
  cooldowns: { coolLeft: () => 0 }, transits: {}, seats: {}, snapJudge: {},
  giveSeat: () => true, refuse, refuseC, deadOf: () => null, relayOnlyKinds: new Set(), lobbyMs: 0,
  ...over,
});

test("resume refusal carries state", () => {
  const a = sock("A"), z = sock("Z");
  const r = room([a], { sleeping: true, rules: "ab" });
  lockstepOf(r).onResume(z, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.deepEqual(z.sent, [{ t: "C", refused: true, key: "refused.noRound", args: { code: "SE1" }, state: "none" }]);
});

test("resume from the seat's own playing socket answers {t:\"seat\", state:\"play\"}", () => {
  const a = sock("A"), b = sock("B");
  const r = room([a, b], { rules: "ab" });
  lockstepOf(r).onResume(a, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.deepEqual(a.sent, [{ t: "seat", state: "play" }]);
  assert.equal(r.players[0], a, "nothing else changes");
});

test("an owner-reserved seat that is cut stays taken for another identity", () => {
  const { queries } = make();
  const own = sock("OWN"), b = sock("B"), z = sock("Z");
  const r = room([own, b], { pending: new Map([[0, { cut: true }]]), owner: "OWN", ownerSeat: 0, rules: "ab" });
  assert.equal(queries.seatState(r, 0, z, 100000), "taken", "another identity");
  assert.equal(queries.seatState(r, 0, sock("OWN"), 100000), "away", "the owner itself");
  lockstepOf(r).onResume(z, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.equal(z.sent[0].key, "refused.seatTaken");
  assert.equal(z.sent[0].state, "taken");
});

// final review I3: my identity's stale socket still looks live — a resume
// from my new socket takes the seat over (giveSeat), the old tab hears
// "elsewhere"; another identity (or none) is still refused as taken
test("my own stale socket hands the seat over; another identity stays taken", () => {
  const { queries } = make();
  const old = sock("ME", { tab: "t1" }), b = sock("B"), me = sock("ME", { tab: "t2" });
  const r = room([old, b], { rules: "ab" });
  assert.equal(queries.seatState(r, 0, me, 100000), "handover", "my identity, another socket");
  assert.equal(queries.seatState(r, 0, sock("Z"), 100000), "taken", "another identity");
  assert.equal(queries.seatState(r, 0, sock(""), 100000), "taken", "no identity");
  const given = [], paused = [];
  const ls = lockstepOf(r, { giveSeat: (...a) => { given.push(a); return true; },
                             timeline: { pauseSend: (...a) => paused.push(a.slice(1)) } });
  ls.onResume(me, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.equal(given.length, 1, "the seat is handed over");
  assert.equal(given[0][1], me);
  assert.equal(given[0][2], 0);
  assert.equal(given[0][4], false, "a return, not a BACK");
  assert.deepEqual(me.sent, [], "no refusal");
  assert.deepEqual(old.sent, [{ t: "ident", k: "elsewhere" }], "the old tab is told");
  assert.deepEqual(paused, [], "no pause to lift");
  const z = sock("Z");
  lockstepOf(r).onResume(z, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.equal(z.sent[0].key, "refused.seatTaken");
});

test("handover from the same tab's stale socket: no elsewhere; its pause falls", () => {
  const old = sock("ME", { tab: "t1", pausedUntil: 100500 }), me = sock("ME", { tab: "t1" });
  const r = room([old, sock("B")], { rules: "ab" });
  const given = [], paused = [];
  lockstepOf(r, { giveSeat: (...a) => { given.push(a); return true; },
                  timeline: { pauseSend: (...a) => paused.push(a.slice(1)) } })
    .onResume(me, { t: "resume", room: "se1", seat: 0, rules: "ab" });
  assert.equal(given.length, 1);
  assert.deepEqual(old.sent, [], "this tab's own stale socket is not told elsewhere");
  assert.deepEqual(paused, [[0, 0]], "the stale socket's pause is lifted");
});
