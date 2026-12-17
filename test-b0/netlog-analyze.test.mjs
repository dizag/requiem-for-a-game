// netlog-analyze.test.mjs — the network log's verdict on three made-up games:
// the uplink (long gaps at the relay, a clean client), the client (slow
// ticks without waiting, long frames) and the settings (short episodes,
// cut seats that came back soon); plus the what-if for LAG_CUT and D, and the
// cases the first version got wrong (a stall's lasting late, paused seconds,
// a silence another seat caused, cut windows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { analyze } = require("../tools/netlog/verdict.cjs");

const start = { kind: "relay.start", lagCutMs: 1000, dly: 3, tickMs: 50 };
const secs = (n, f) => Array.from({ length: n }, (_, i) => ({ kind: "seat.sec", room: "AB", seat: 0, ts: i * 1000,
  n: 20, gap95: 60, gapMax: 80, lateMax: 40, bufMax: 0, behindMax: 1, top: i * 20, ...f(i) }));
const clis = (n, f) => Array.from({ length: n }, () => ({ kind: "client.sec", room: "AB", seat: 0, w: 5000, tps: 20, ticks: 100,
  stallMs: 0, stallBy: {}, rxGapMax: 80, hidMs: 0, f: { n: 300, d250: 0, lt: 0 }, ...f() }));
const rtts = (xs) => xs.map((ms) => ({ kind: "rtt", room: "AB", seat: 0, ms }));

test("uplink: long gaps on the relay's side and a jittery RTT while the page plays smoothly", () => {
  const lines = [start, ...secs(30, (i) => (i % 3 === 0 ? { gap95: 400, gapMax: 900, lateMax: 700 } : {})),
                 ...clis(6, () => ({})), ...rtts([40, 45, 50, 40, 400, 42, 380, 44, 41, 43])];
  const s = analyze(lines).seats[0];
  assert.match(s.verdict, /нагоре/);
  assert.doesNotMatch(s.verdict, /клиентската/);
});

test("client: under 18 ticks a second without waiting, long frames, the relay sees even input", () => {
  const lines = [start, ...secs(30, () => ({})), ...clis(6, () => ({ tps: 12, f: { n: 120, d250: 4, lt: 6 } })),
                 ...rtts([40, 42, 41, 43])];
  const s = analyze(lines).seats[0];
  assert.match(s.verdict, /клиентската/);
  assert.doesNotMatch(s.verdict, /мрежа/);
});

test("settings: the cut seats came back soon, not far behind; the what-if counts held and cut episodes", () => {
  const lag = [300, 600, 900, 1200, 1100].map((maxHeldMs) => ({ kind: "lag.end", room: "AB", seat: 0, ms: maxHeldMs + 50,
                                                                 maxHeldMs, maxBehind: 12, why: "caught" }));
  const cuts = [10000, 20000].map((ts) => ({ kind: "seat.cut", room: "AB", seat: 0, ts, why: "lag", heldMs: 1000, behind: 20, maxBehind: 20 }));
  const backs = [[10500, 500], [20800, 800]].map(([ts, backMs]) => ({ kind: "seat.back", room: "AB", seat: 0, ts, backMs }));
  const lines = [start, ...secs(30, () => ({})), ...clis(6, () => ({})), ...rtts([40, 41, 42]), ...lag, ...cuts, ...backs];
  const s = analyze(lines).seats[0];
  assert.match(s.verdict, /настройки/);
  assert.deepEqual(s.whatIf.lagCut[1000], { cuts: 4, unknown: 0 });   // 1200, 1100 held; 1500, 1800 cut
  assert.deepEqual(s.whatIf.lagCut[2000], { cuts: 0, unknown: 0 });
});

test("a lag cut that never came back: unknown length, counted as cut, named as missing; no settings verdict", () => {
  const cuts = [{ kind: "seat.cut", room: "AB", seat: 0, ts: 5000, why: "lag", heldMs: 1000, behind: 5 }];
  const s = analyze([start, ...secs(10, () => ({})), ...clis(2, () => ({})), ...cuts]).seats[0];
  assert.deepEqual(s.whatIf.lagCut[5000], { cuts: 1, unknown: 1 });
  assert.doesNotMatch(s.verdict, /настройки/);
  assert.ok(s.missing.some((m) => /seat\.back/.test(m)));
});

test("what-if D from frame.in lates against a 5 s sliding minimum; no client lines: неубедително", () => {
  const frames = [10, 100, 160, 210, 260, 320].map((late, i) => ({ kind: "frame.in", room: "AB", seat: 0, ts: i * 50, late }));
  const s = analyze([start, ...secs(5, () => ({})), ...frames]).seats[0];
  assert.equal(s.verdict, "неубедително");
  assert.ok(s.missing.some((m) => /client\.sec/.test(m)));
  assert.match(s.whatIf.basis, /^frame\.in/);
  assert.equal(s.whatIf.dly[3], 3 / 6);   // 0 90 150 200 250 310: > 150 ms
  assert.equal(s.whatIf.dly[6], 1 / 6);   // > 300 ms
});

test("a stall's lasting late shift is not read as late input once the window has moved past it", () => {
  const before = Array.from({ length: 10 }, (_, i) => ({ kind: "frame.in", room: "AB", seat: 0, ts: i * 50, late: 0 }));
  const after = Array.from({ length: 200 }, (_, i) => ({ kind: "frame.in", room: "AB", seat: 0, ts: 10000 + i * 50, late: 1500 }));
  const s = analyze([start, ...secs(5, () => ({})), ...before, ...after]).seats[0];
  assert.ok(s.whatIf.dly[6] < 0.2, "only the frames while the stall's late is in the window: " + s.whatIf.dly[6]);
});

test("paused seconds are not the uplink's; cut and idle client windows are left out", () => {
  const lines = [start, ...secs(30, (i) => (i % 3 === 0 ? { p: 1, gap95: 400, gapMax: 900, nI: 0, idleMs: 1000 } : {})),
                 ...clis(4, () => ({})), ...clis(4, () => ({ cut: 1, tps: 0, ticks: 0, f: { n: 10, d250: 3, lt: 2 } })),
                 ...rtts([40, 41, 42, 43])];
  const s = analyze(lines).seats[0];
  assert.doesNotMatch(s.verdict, /нагоре/);
  assert.doesNotMatch(s.verdict, /клиентската/);
  assert.equal(s.n.cliLeftOut, 4);
});

test("a page's silence that the other seat's own input gap explains is not the downlink's", () => {
  const host = secs(30, (i) => ({ seat: 1, ...(i >= 10 && i < 20 ? { gap95: 500, gapMax: 1500 } : {}) }));
  const guest = secs(30, () => ({}));
  const guestCli = [5000, 10000, 15000, 20000, 25000, 30000].map((ts) =>
    ({ kind: "client.sec", room: "AB", seat: 0, ts, w: 5000, tps: 20, ticks: 100, stallMs: 0, stallBy: {},
       rxGapMax: ts > 10000 && ts <= 20000 ? 1500 : 80, hidMs: 0, f: { n: 300, d250: 0, lt: 0 } }));
  const s = analyze([start, ...host, ...guest, ...guestCli]).seats.find((x) => x.seat === 0);
  assert.equal(s.n.rxGapShare, 0);
  assert.doesNotMatch(s.verdict, /надолу/);
});
