// record-queue.test.mjs — players-admin Task 4: RecordQueue coalesces the
// player records' writes by key and books each doc on the shared daily
// budget. At the guest cap a guest doc is dropped (and counted) while an
// account doc still goes through; a refused account doc stays queued for the
// next flush; a failed write is refunded and kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { RecordQueue } = require("../server/players/record-queue.cjs");
const { WriteBudget } = require("../server/store/write-budget.cjs");

const DAY = 86400000;
function fakeClock(t = DAY) {
  const c = { t, timers: [], now: () => c.t,
              setTimeout: (fn, ms) => { const h = { fn, at: c.t + ms }; c.timers.push(h); return h; },
              clearTimeout: (h) => { c.timers = c.timers.filter((x) => x !== h); } };
  return c;
}
const budgetOf = (max, reservePct, clock) =>
  new WriteBudget({ max, warnPct: 100, reservePct, clock, log: () => {} });
function queueOf({ budget, clock, fail = () => false }) {
  const written = [];
  const write = async (key, doc) => {
    if (fail(key)) throw new Error("4 DEADLINE_EXCEEDED");
    written.push([key, doc]);
  };
  const q = new RecordQueue({ write, budget, kindOf: (d) => d.kind, flushMs: 1000, clock, log: () => {} });
  return { q, written };
}
const G = (n) => ({ kind: "guest", n });
const A = (n) => ({ kind: "account", n });

test("at the guest cap a guest doc is dropped and counted; an account doc is written", async () => {
  const clock = fakeClock();
  const budget = budgetOf(4, 50, clock);   // guests: 2, accounts: 4
  assert.equal(budget.take(2, "guest"), true);
  const { q, written } = queueOf({ budget, clock });
  q.add("g-1", G(1));
  q.add("uid1", A(1));
  await q.flush();
  assert.equal(q.dropped, 1);
  assert.deepEqual(written.map(([k]) => k), ["uid1"]);
  await q.flush();
  assert.deepEqual(written.map(([k]) => k), ["uid1"], "the dropped guest is gone");
});

test("with the budget spent an account doc stays queued and is written after the day rolls", async () => {
  const clock = fakeClock();
  const budget = budgetOf(2, 50, clock);
  assert.equal(budget.take(2, "account"), true);
  const { q, written } = queueOf({ budget, clock });
  q.add("uid1", A(1));
  await q.flush();
  assert.equal(written.length, 0);
  assert.equal(q.dropped, 0);
  await q.flush();
  assert.equal(written.length, 0, "still refused today, still kept");
  clock.t += DAY;
  await q.flush();
  assert.deepEqual(written, [["uid1", A(1)]]);
});

test("two adds of one key give one write, the newest", async () => {
  const clock = fakeClock();
  const budget = budgetOf(10, 0, clock);
  const { q, written } = queueOf({ budget, clock });
  q.add("uid1", A(1));
  q.add("uid1", A(2));
  await q.flush();
  assert.deepEqual(written, [["uid1", A(2)]]);
  assert.equal(budget.used, 1);
});

test("a write that rejects is refunded and retried at the next flush", async () => {
  const clock = fakeClock();
  const budget = budgetOf(10, 0, clock);
  let failing = true;
  const { q, written } = queueOf({ budget, clock, fail: () => failing });
  q.add("g-1", G(1));
  await q.flush();
  assert.equal(budget.used, 0, "refunded");
  assert.equal(written.length, 0);
  failing = false;
  await q.flush();
  assert.deepEqual(written, [["g-1", G(1)]]);
  assert.equal(budget.used, 1);
});

test("an add during a write is not lost when the older doc's write fails", async () => {
  const clock = fakeClock();
  const budget = budgetOf(10, 0, clock);
  const written = [];
  let release;
  const q = new RecordQueue({ budget, clock, flushMs: 1000, log: () => {}, kindOf: (d) => d.kind,
    write: (key, doc) => (doc.n === 1 ? new Promise((_, rej) => { release = rej; }) : (written.push(doc), Promise.resolve())) });
  q.add("uid1", A(1));
  const f = q.flush();
  while (!release) await new Promise((r) => setImmediate(r));
  q.add("uid1", A(2));
  release(new Error("x"));
  await f;
  await q.flush();
  assert.deepEqual(written, [A(2)], "the newer doc wins, written once");
});

test("start flushes every flushMs; stop flushes once more and stops the timer", async () => {
  const clock = fakeClock();
  const budget = budgetOf(10, 0, clock);
  const { q, written } = queueOf({ budget, clock });
  q.start();
  q.add("uid1", A(1));
  assert.equal(clock.timers.length, 1);
  assert.equal(clock.timers[0].at, clock.t + 1000);
  const t = clock.timers.shift();
  t.fn();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(written.map(([k]) => k), ["uid1"]);
  assert.equal(clock.timers.length, 1, "the next tick is scheduled");
  q.add("uid2", A(2));
  await q.stop();
  assert.deepEqual(written.map(([k]) => k), ["uid1", "uid2"]);
  assert.equal(clock.timers.length, 0);
});

test("a flush that throws does not poison later flushes nor stop (no unhandled rejection)", async () => {
  const clock = fakeClock();
  const budget = budgetOf(10, 0, clock);
  const written = [], lines = [];
  let throwOnce = true;
  const q = new RecordQueue({ budget, clock, flushMs: 1000, log: (m) => lines.push(m),
    kindOf: (d) => { if (throwOnce) { throwOnce = false; throw new Error("bad doc"); } return d.kind; },
    write: async (key) => { written.push(key); } });
  let unhandled = 0;
  const onUnhandled = () => { unhandled++; };
  process.on("unhandledRejection", onUnhandled);
  q.start();
  q.add("uid1", A(1));
  clock.timers.shift().fn();                      // the timer's flush throws
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(clock.timers.length, 1, "the timer is scheduled again");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /flush failed: bad doc/);
  q.add("uid2", A(2));
  await q.stop();
  assert.deepEqual(written.sort(), ["uid1", "uid2"], "stop still writes the queued account docs");
  await new Promise((r) => setImmediate(r));
  process.off("unhandledRejection", onUnhandled);
  assert.equal(unhandled, 0);
});

test("a kind other than guest books as account (never uncapped)", async () => {
  const clock = fakeClock();
  const budget = budgetOf(1, 0, clock);
  const kinds = [];
  const take = budget.take.bind(budget);
  budget.take = (n, kind) => { kinds.push(kind); return take(n, kind); };
  const { q, written } = queueOf({ budget, clock });
  q.add("x", { kind: "weird" });
  q.add("y", { kind: undefined });
  await q.flush();
  assert.deepEqual(kinds, ["account", "account"]);
  assert.deepEqual(written.map(([k]) => k), ["x"]);
  assert.equal(q.dropped, 0, "the refused one waits, as an account doc");
});
