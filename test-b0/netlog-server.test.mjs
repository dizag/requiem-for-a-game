// netlog-server.test.mjs — the relay's diagnostic network log (server/telemetry):
// the JSONL sink, the real address, the seat probe, the lag probe, the RTT
// pinger, the pages' reports, the frame tap and the off switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Writable } from "node:stream";

const require = createRequire(import.meta.url);
const { JsonlSink } = require("../server/telemetry/jsonl-sink.cjs");
const { realAddrOf, maskIp } = require("../server/telemetry/client-addr.cjs");
const { SeatNetProbe } = require("../server/telemetry/seat-probe.cjs");
const { LagProbe } = require("../server/telemetry/lag-probe.cjs");
const { RttPinger } = require("../server/telemetry/rtt-pinger.cjs");
const { ClientReport } = require("../server/telemetry/client-report.cjs");
const { tapFrames } = require("../server/telemetry/tap-frames.cjs");
const { buildNetlog } = require("../server/telemetry/netlog.cjs");
const { RelayEvents } = require("../server/events.cjs");

const memSink = () => { const lines = []; return { on: true, lines, emit: (kind, f) => lines.push({ kind, ...f }), close: async () => {} }; };
const fakeClock = (t = 1000) => ({ t, now() { return this.t; }, setInterval: () => 1, clearInterval() {} });

test("JsonlSink: one JSON line per emit with ts, mono and kind; sink.end on close", async () => {
  let text = "";
  const stream = new Writable({ write(c, e, cb) { text += c; cb(); } });
  const sink = new JsonlSink({ stream, now: () => 5, mono: () => 1.23 });
  sink.emit("x", { a: 1 });
  await sink.close();
  const lines = text.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines[0], { ts: 5, mono: 1.2, kind: "x", a: 1 });
  assert.equal(lines[1].kind, "sink.end");
  assert.equal(lines[1].dropped, 0);
});

test("JsonlSink: over maxBytes unwritten it drops and counts, never blocks", () => {
  const stream = { writableLength: 10, write() { throw new Error("must not write"); } };
  const sink = new JsonlSink({ stream, maxBytes: 5 });
  sink.emit("x", {}); sink.emit("x", {});
  assert.equal(sink.dropped, 2);
});

test("realAddrOf: CF-Connecting-IP, then XFF, then the socket — headers only when trusted", () => {
  const req = { socket: { remoteAddress: "::ffff:192.168.65.1" },
                headers: { "cf-connecting-ip": "93.123.45.67", "x-forwarded-for": "10.0.0.1, 1.1.1.1", "cf-ipcountry": "BG" } };
  assert.deepEqual(realAddrOf(req, { trust: true }), { ip: "93.123.45.x", via: "cf", cc: "BG" });
  assert.deepEqual(realAddrOf(req, { trust: true, mode: "full" }), { ip: "93.123.45.67", via: "cf", cc: "BG" });
  assert.deepEqual(realAddrOf(req, { trust: false }), { ip: "192.168.65.x", via: "socket" });
  const x = { socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": "8.8.4.4, 10.0.0.1" } };
  assert.equal(realAddrOf(x, { trust: true }).via, "xff");
  assert.equal(realAddrOf(x, { trust: true, mode: "off" }).ip, "");
  // behind nginx (xff only): a CF-Connecting-IP the player sent is not believed
  const both = { socket: { remoteAddress: "172.18.0.3" }, headers: { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "93.123.45.67" } };
  assert.deepEqual(realAddrOf(both, { trust: { xff: true } }), { ip: "93.123.45.x", via: "xff" });
  const { settingsOf } = require("../server/telemetry/netlog.cjs");
  assert.deepEqual(settingsOf({ PAC_TRUST_PROXY: "1" }).trust, { xff: true, cf: false });
  assert.deepEqual(settingsOf({ PAC_NETLOG_TRUST: "1" }).trust, { xff: true, cf: true });
  assert.equal(maskIp("2a01:5a8:1234:5678::1"), "2a01:5a8:1234::/48");
});

function room(tops) {
  const r = { code: "AB", N: tops.length, players: [], lead: 0 };
  for (let i = 0; i < tops.length; i++) r.players.push({ room: r, idx: i, readyState: 1, bufferedAmount: 0,
                                                            closers: [], on(ev, f) { if (ev === "close") this.closers.push(f); } });
  return r;
}
const timelineOf = (tops) => ({ topOf: (r, s) => tops[s] });

test("SeatNetProbe: gaps, relative lateness, behind and bufOut in seat.sec", () => {
  const sink = memSink(), clock = fakeClock(0), tops = [10, 20];
  const r = room(tops), offered = [];
  const p = new SeatNetProbe({ sink, clock, timeline: timelineOf(tops), tickMs: 50,
                               bufferedOut: (ws) => ws.bufferedAmount, onFirst: (ws) => offered.push(ws.idx) });
  const ws = r.players[0];
  // ticks 1..4 due every 50 ms; the 3rd comes 200 ms late (a burst after it)
  const at = [0, 50, 300, 310];
  for (let i = 0; i < 4; i++) { clock.t = at[i]; p.onFrame(ws, { t: "I", tick: i + 1, codes: [0] }); }
  ws.bufferedAmount = 512;
  p.flush();
  const l = sink.lines.find((x) => x.kind === "seat.sec");
  assert.deepEqual(offered, [0]);
  assert.equal(l.nI, 4);
  assert.equal(l.gapMax, 250);
  assert.equal(l.lateMax, 200);
  assert.equal(l.lateMin, 0);
  assert.equal(l.behind, 10);
  assert.equal(l.bufOut, 512);
});

test("SeatNetProbe: a frame from a watcher or a stale socket is not counted; frames level writes frame.in", () => {
  const sink = memSink(), clock = fakeClock(0), tops = [1, 1], r = room(tops);
  const p = new SeatNetProbe({ sink, clock, timeline: timelineOf(tops), level: "frames" });
  p.onFrame({ room: r, idx: 0, watch: true }, { t: "I", tick: 1, codes: [0] });
  p.onFrame({ room: r, idx: 1 }, { t: "I", tick: 1, codes: [0] });   // not r.players[1]
  assert.equal(sink.lines.length, 0);
  p.onFrame(r.players[0], { t: "I", tick: 1, codes: [0, 0] });
  assert.equal(sink.lines[0].kind, "frame.in");
  assert.equal(sink.lines[0].hi, 2);
});

test("SeatNetProbe: a pause frame resets the anchor (no false lateness after a hidden tab)", () => {
  const sink = memSink(), clock = fakeClock(0), tops = [1, 1], r = room(tops);
  const p = new SeatNetProbe({ sink, clock, timeline: timelineOf(tops) });
  const ws = r.players[0];
  p.onFrame(ws, { t: "I", tick: 1, codes: [0] });
  p.onFrame(ws, { t: "p", on: 1 });
  clock.t = 5000;
  p.onFrame(ws, { t: "I", tick: 2, codes: [0] });
  p.flush();
  assert.equal(sink.lines[0].lateMax, 0);
  assert.equal(sink.lines[0].p, 1);
});

test("LagProbe as Seats' lag watcher: an episode's maxHeldMs and maxBehind, short ones counted, cut ends it", () => {
  const sink = memSink(), clock = fakeClock(), events = new RelayEvents(), r = { code: "AB" };
  const lp = new LagProbe({ sink, clock, minMs: 50 });
  lp.attach(events);
  lp.noteSeat("AB", 0, "ws");
  lp.hold(r, 0, { now: 1010, at: 1000, last: 1000, behind: 3, top: 5, lead: 8, paused: false });
  lp.free(r, 0, 1020, "caught");                                   // 20 ms: only counted
  lp.hold(r, 0, { now: 2010, at: 2000, last: 2000, behind: 4, top: 9, lead: 12, paused: false });
  lp.hold(r, 0, { now: 2500, at: 2000, last: 2100, behind: 14, top: 9, lead: 23, paused: false });
  lp.free(r, 0, 2700, "caught");
  lp.hold(r, 0, { now: 3010, at: 3000, last: 3000, behind: 6, top: 30, lead: 33, paused: false });
  lp.cut(r, 0, { why: "lag", from: 99, now: 4000, heldMs: 1000, behind: 25 });
  assert.deepEqual(sink.lines.map((l) => l.kind), ["lag.end", "lag.end", "seat.cut"]);
  assert.equal(sink.lines[0].short, 1);
  assert.equal(sink.lines[0].ms, 700);
  assert.equal(sink.lines[0].maxHeldMs, 400);
  assert.equal(sink.lines[0].maxBehind, 14);
  assert.equal(sink.lines[1].why, "cut");
  assert.equal(sink.lines[1].maxHeldMs, 10);
  const cut = sink.lines[2];
  assert.equal(cut.heldMs, 1000);
  assert.equal(cut.episodeMs, 1000);
  assert.equal(cut.room, "AB");
  assert.equal(cut.tr, "ws");   // the transport, to compare before / after UDP
  assert.equal(cut.now, undefined);
  // the seat given back: how long it was away
  clock.t = 4600;
  events.emit("giveSeat", r, {}, 0, {}, true);
  assert.deepEqual(sink.lines[3], { kind: "seat.back", room: "AB", seat: 0, backMs: 600, cutWhy: "lag", back: true });
});

test("LagProbe: an episode the sweep stops seeing ends quiet; a room's end forgets it; a throw stays inside", () => {
  const sink = memSink(), clock = fakeClock(), events = new RelayEvents(), r = { code: "AB" };
  const lp = new LagProbe({ sink, clock, quietMs: 500 });
  lp.attach(events);
  lp.hold(r, 0, { now: 1000, at: 900, last: 900, behind: 2, top: 1, lead: 4, paused: false });
  clock.t = 1400; lp.flush();
  assert.equal(sink.lines.length, 0);
  clock.t = 1600; lp.flush();
  assert.equal(sink.lines[0].why, "quiet");
  assert.equal(sink.lines[0].ms, 100);
  lp.hold(r, 1, { now: 2000, at: 2000, last: 2000, behind: 2, top: 1, lead: 4, paused: false });
  lp.noteSeat("AB", 1, "ws");
  events.emit("roomEmpty", r);
  assert.equal(lp.eps.size + lp.tr.size, 0);
  assert.doesNotThrow(() => lp.cut(null, 0, {}));
});

test("Seats tells its lag watcher: hold while the lead waits, free when caught, cut with why lag", () => {
  const { Seats } = require("../server/rooms/seats.cjs");
  const calls = [];
  const watch = { hold: (r, s, o) => calls.push(["hold", s, o.behind]), free: (r, s, now, why) => calls.push(["free", s, why]),
                  cut: (r, s, info) => calls.push(["cut", s, info.why]) };
  const tops = [10, 10];
  const ws = (i) => ({ readyState: 1, idx: i, send() {} });
  const r = { code: "AB", N: 2, started: true, players: [ws(0), ws(1)] };
  const timeline = { cutOn: () => true, topOf: (rr, s) => tops[s], pushLog() {} };
  const clock = fakeClock(0);
  const seats = new Seats({ registry: new Map([["AB", r]]), timeline, clock, queries: {}, ownerCommands: {},
                            transits: {}, cooldowns: {}, conquests: {}, sendNames() {}, restRoom() {}, allGone() {},
                            awayMs: 30000, lagCut: 1000, dly: 3, tail: 0, holdMs: 15000, lagWatch: watch });
  seats.lagSweep(r, 0);
  tops[0] = 20;                                     // seat 1 is behind: the lead waits on it
  seats.lagSweep(r, 10);
  assert.ok(calls.some((c) => c[0] === "hold" && c[1] === 1 && c[2] === 10), JSON.stringify(calls));
  tops[1] = 20;
  seats.lagSweep(r, 20);
  assert.ok(calls.some((c) => c[0] === "free" && c[1] === 1 && c[2] === "caught"));
});

test("RttPinger: tp out, the matching tq back is one rtt line; a stale s is ignored", () => {
  const sink = memSink(), clock = fakeClock(100), sent = [];
  const ws = { readyState: 1, idx: 1, room: { code: "AB" } };
  const p = new RttPinger({ sink, clock, send: (w, m) => sent.push(m) });
  p.add(ws); p.tick();
  clock.t = 180;
  p.onPong(ws, { t: "tq", s: 999, c: 1 });
  p.onPong(ws, { t: "tq", s: sent[0].s, c: 777 });
  assert.equal(sink.lines.length, 1);
  assert.deepEqual(sink.lines[0], { kind: "rtt", room: "AB", seat: 1, ms: 80, c: 777 });
});

test("RttPinger: a late pong still counts (older), an unanswered ping is rtt.lost", () => {
  const sink = memSink(), clock = fakeClock(0), sent = [];
  const ws = { readyState: 1, idx: 0, room: { code: "AB" } };
  const p = new RttPinger({ sink, clock, send: (w, m) => sent.push(m), lostMs: 5000 });
  p.add(ws); p.tick();                               // s1 at 0
  clock.t = 2000; p.tick();                          // s2 at 2000
  clock.t = 2500; p.onPong(ws, { s: sent[0].s });    // s1 back after 2500 ms
  assert.equal(sink.lines[0].ms, 2500);
  clock.t = 8000; p.tick();                          // s2 unanswered for 6000 ms
  assert.deepEqual(sink.lines[1], { kind: "rtt.lost", room: "AB", seat: 0, ms: 6000 });
  clock.t = 8100; p.onPong(ws, { s: sent[2].s });
  assert.equal(sink.lines[2].ms, 100);
  assert.equal(sink.lines[2].older, undefined);
});

test("ClientReport: only offered sockets, size-capped, flat numbers kept", () => {
  const sink = memSink(), ok = new Set();
  const rep = new ClientReport({ sink, offered: (ws) => ok.has(ws), maxBytes: 200 });
  const ws = { idx: 0, room: { code: "AB" } };
  rep.onReport(ws, { t: "tr", tps: 20 }, Buffer.from("x"));
  assert.equal(sink.lines.length, 0);
  ok.add(ws);
  rep.onReport(ws, { t: "tr", tps: 19.5, hid: false, stall: { s1: 300 }, deep: { a: { b: 1 } }, arr: [1] }, Buffer.from("x"));
  rep.onReport(ws, { t: "tr", tps: 1 }, Buffer.alloc(300));
  rep.onReport(ws, { t: "tr", ts: 1, mono: 2, kind: "x", tps: 3 }, Buffer.from("x"));   // the line's own fields stay the relay's
  assert.deepEqual(sink.lines.pop(), { kind: "client.sec", room: "AB", seat: 0, tps: 3 });
  assert.equal(sink.lines.length, 1);
  assert.deepEqual(sink.lines[0], { kind: "client.sec", room: "AB", seat: 0, tps: 19.5, hid: false, stall: { s1: 300 }, deep: {} });
});

test("tapFrames: the handler runs first with the same arguments, then the probe; others untouched", () => {
  const calls = [];
  const table = { I: (ws, m, buf) => calls.push(["I", ws, m, buf]), join: () => "j" };
  const t = tapFrames(table, { onFrame: (ws, m) => calls.push(["probe", ws, m]) });
  const ws = {}, m = { t: "I" }, buf = Buffer.from("x");
  t.I(ws, m, buf);
  assert.deepEqual(calls, [["I", ws, m, buf], ["probe", ws, m]]);
  assert.equal(t.join, table.join);
  // a probe that throws never breaks play
  const t2 = tapFrames(table, { onFrame() { throw new Error("x"); } });
  assert.doesNotThrow(() => t2.I(ws, m, buf));
});

test("buildNetlog off: no sink, the table untouched, no tele", () => {
  const n = buildNetlog({ env: {}, clock: fakeClock(), timeline: {}, events: new RelayEvents(), tickMs: 50 });
  assert.equal(n.on, false);
  const table = { I() {} };
  assert.equal(n.table(table), table);
});

test("buildNetlog: a log file under the served root is refused (the relay serves the repository)", () => {
  const path = require("node:path");
  const root = path.resolve("/srv/game");
  const n = buildNetlog({ env: { PAC_NETLOG: "/srv/game/netlog.jsonl" }, clock: fakeClock(), timeline: {},
                          events: new RelayEvents(), tickMs: 50, servedRoot: root });
  assert.equal(n.on, false);
  const { servedPath } = require("../server/telemetry/netlog.cjs");
  assert.equal(servedPath("/srv/game/a/b.jsonl", root), true);
  assert.equal(servedPath("/srv/gamelog/b.jsonl", root), false);
  assert.equal(servedPath("/data/netlog.jsonl", root), false);
});

test("buildNetlog on: the first frame offers tele once, adds tq/tr, logs the address", () => {
  const sink = memSink(), tops = [1, 1], r = room(tops), sent = [];
  r.players[0].send = (s) => sent.push(JSON.parse(s));
  const n = buildNetlog({ env: {}, sink, clock: fakeClock(), timeline: timelineOf(tops),
                          events: new RelayEvents(), tickMs: 50 });
  const table = n.table({ I() {} });
  assert.equal(typeof table.tq, "function");
  assert.equal(typeof table.tr, "function");
  n.onConnection(r.players[0], { socket: { remoteAddress: "1.2.3.4" }, headers: {} });
  table.I(r.players[0], { t: "I", tick: 1, codes: [0] });
  table.I(r.players[0], { t: "I", tick: 2, codes: [0] });
  assert.deepEqual(sent, [{ t: "tele", on: 1, every: 5000 }]);
  const addr = sink.lines.find((l) => l.kind === "seat.addr");
  assert.equal(addr.ip, "1.2.3.x");
  assert.equal(addr.seat, 0);
  assert.equal(addr.tr, "ws");
  // the close handler onConnection registered: a seated close is one seat.drop
  r.players[0].closers.forEach((f) => f(1006, ""));
  assert.equal(sink.lines.filter((l) => l.kind === "seat.drop").length, 1);
  // tapped(): messageTable's other parts kept, its table tapped
  const mt = n.tapped({ before: 1, guard: 2, table: { I() {} } });
  assert.equal(mt.before, 1);
  assert.equal(typeof mt.table.tq, "function");
});
