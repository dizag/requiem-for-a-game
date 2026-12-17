// netlog-client.test.mjs — the page's side of the network log:
// relay-telemetry.js (the tp answer, ticks per second, the stall by seat,
// the report only after tele, nothing of the log reaching the inbox) and
// the FrameMeter's sample.
import { test } from "node:test";
import assert from "node:assert/strict";

const { installTelemetry } = await import("../src/adapters/net-relay/relay-telemetry.js");
const { FrameMeter } = await import("../src/app/frame-meter.js");

function fakeR({ k = 1, local = false } = {}) {
  const clock = { t: 0 };
  const sent = [], inbox = [], timers = [];
  const ws = { readyState: 1, bufferedAmount: 0 };
  // seat 0 is me; seat 1's input for tick 10 is missing
  const ls = { N: 2, me: 0, execTick: 10, waitTick: -1, sentThrough: 13, boxes: new Map(),
               outAt: () => false };
  const S = { ws, ls, dead: false, hidden: false, acc: 0, dropN: 0, seat: 0, room: "AB", cut: false };
  const R = {
    S, now: () => clock.t,
    net: { advance: () => R.k, setHidden: (on) => { S.hidden = on; } },
    onMessage: (w, d) => inbox.push(d),
    sendRaw: (m) => { sent.push(m); return true; },
    telemetry: { local, extra: () => ({ n: 60 }), setInterval: (f, ms) => { timers.push({ f, ms }); return timers.length; },
                 clearInterval() {} },
    k,
  };
  installTelemetry(R);
  return { R, S, ls, ws, clock, sent, inbox, timers };
}

test("off until the relay offers tele: no report timer, tp still not answered, game messages pass", () => {
  const { R, ws, sent, inbox, timers } = fakeR();
  R.net.advance(50);
  R.onMessage(ws, '{"t":"I","tick":3}');
  assert.equal(timers.length, 0);
  assert.equal(sent.length, 0);
  assert.deepEqual(inbox, ['{"t":"I","tick":3}']);
});

test("tele starts the reports; tp is answered with tq; neither reaches the inbox", () => {
  const { R, ws, sent, inbox, timers } = fakeR();
  R.onMessage(ws, '{"t":"tele","on":1,"every":5000}');
  R.onMessage(ws, '{"t":"tp","s":7}');
  assert.equal(timers[0].ms, 5000);
  assert.equal(sent[0].t, "tq");
  assert.equal(sent[0].s, 7);
  assert.deepEqual(inbox, []);
});

test("a report: ticks per second, the stall on the missing seat, rx gap, buffered bytes, the app's sample", () => {
  const { R, S, ls, ws, clock, sent, timers } = fakeR();
  R.onMessage(ws, '{"t":"tele","on":1,"every":5000}');
  // 3 s playing 20 ticks/s
  R.k = 1;
  for (let i = 0; i < 60; i++) { clock.t += 50; R.net.advance(50); }
  R.onMessage(ws, '{"t":"I"}');
  // 1 s standing: nothing steps, the lock waits on tick 10 for seat 1
  R.k = 0; ls.waitTick = 10; ws.bufferedAmount = 900;
  for (let i = 0; i < 20; i++) { clock.t += 50; R.net.advance(50); }
  clock.t += 1000;
  R.onMessage(ws, '{"t":"I"}');
  timers[0].f();
  const tr = sent.find((m) => m.t === "tr");
  assert.equal(tr.ticks, 60);
  assert.equal(tr.stallMs, 1000);
  assert.deepEqual(tr.stallBy, { s1: 1000 });
  assert.equal(tr.rxGapMax, 3000);   // tele at 0, the first I at 3000
  assert.equal(tr.bufMax, 900);
  assert.deepEqual(tr.f, { n: 60 });
  assert.equal(R.net.telemetry.history().length, 1);
  void S;
});

test("hidden time is counted; ?netlog=1 keeps windows locally without sending", () => {
  const { R, clock, sent, timers } = fakeR({ local: true });
  R.net.setHidden(true);
  clock.t += 3000;
  R.net.setHidden(false);
  timers[0].f();
  assert.equal(sent.length, 0);
  const h = R.net.telemetry.history();
  assert.equal(h[0].hidMs, 3000);
});

test("FrameMeter: gaps over 50 / 100 / 250 ms and the worst one; a new window after sample", () => {
  const m = new FrameMeter({ win: null });
  for (const dt of [16, 17, 60, 120, 300]) m.note(dt);
  assert.deepEqual(m.sample(), { n: 5, d50: 3, d100: 2, d250: 1, dMax: 300 });
  assert.equal(m.sample().n, 0);
});
