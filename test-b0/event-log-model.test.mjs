// event-log-model.test.mjs — the event log's lines (src/app/eventlog/model.js):
// adding, how long a line stays and when it fades, the most lines at once,
// the same event twice, and the numbers in config.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventLogModel } from "../src/app/eventlog/model.js";
import { DEFAULTS } from "../src/config/numbers.js";

const make = (o = {}) => new EventLogModel({ showMs: 4500, fadeMs: 600, max: 3, ...o });

test("a new line shows at once, oldest first", () => {
  const m = make();
  m.add("log.a", null, 0);
  m.add("log.b", { code: "X" }, 100);
  assert.deepEqual(m.lines(200).map((l) => [l.key, l.args]), [["log.a", null], ["log.b", { code: "X" }]]);
});

test("a line stays showMs, fades in its last fadeMs, then goes", () => {
  const m = make();
  m.add("log.a", null, 1000);
  assert.equal(m.lines(1000 + 3899)[0].fading, false);
  assert.equal(m.lines(1000 + 3900)[0].fading, true);
  assert.equal(m.lines(1000 + 4499).length, 1);
  assert.equal(m.lines(1000 + 4500).length, 0, "gone after showMs");
});

test("each line keeps its own time", () => {
  const m = make();
  m.add("log.a", null, 0);
  m.add("log.b", null, 2000);
  assert.deepEqual(m.lines(4600).map((l) => l.key), ["log.b"]);
});

test("more than max lines: the oldest go", () => {
  const m = make({ max: 3 });
  for (const k of ["a", "b", "c", "d"]) m.add("log." + k, null, 0);
  assert.deepEqual(m.lines(1).map((l) => l.key), ["log.b", "log.c", "log.d"]);
});

test("the same event while it shows starts anew, no second line", () => {
  const m = make();
  const id = m.add("log.a", { code: "X" }, 0);
  m.add("log.b", null, 10);
  assert.equal(m.add("log.a", { code: "X" }, 3000), id);
  assert.deepEqual(m.lines(3001).map((l) => l.key), ["log.b", "log.a"], "moved to the bottom");
  assert.equal(m.lines(4600).length, 1, "log.a lives from 3000");
  m.add("log.a", { code: "Y" }, 4600);
  assert.equal(m.lines(4601).length, 2, "other args: another line");
});

test("nextChange: the next fade or end, null when empty", () => {
  const m = make();
  assert.equal(m.nextChange(0), null);
  m.add("log.a", null, 0);
  assert.equal(m.nextChange(0), 3900, "the fade starts");
  assert.equal(m.nextChange(3900), 600, "then it goes");
  assert.equal(m.nextChange(4500), null);
});

test("the numbers come from config (eventLog)", () => {
  assert.equal(DEFAULTS.EVENT_LOG_SHOW_MS, 4500);
  assert.equal(DEFAULTS.EVENT_LOG_FADE_MS, 600);
  assert.equal(DEFAULTS.EVENT_LOG_MAX, 5);
});

// owner 2026-12-09: an open log keeps its lines (no timer); closing it
// empties the screen and new lines fade by themselves again
test("recent: the last max lines said, none fading, even after their time", () => {
  const m = make();
  m.add("log.a", null, 0); m.add("log.b", null, 10); m.add("log.c", null, 20); m.add("log.d", null, 30);
  const ls = m.recent();
  assert.deepEqual(ls.map((l) => [l.key, l.at, l.fading]), [["log.b", 10, false], ["log.c", 20, false], ["log.d", 30, false]]);
  assert.equal(m.lines(100000).length, 0, "the timed lines are gone all the same");
  assert.equal(m.recent().length, 3);
});
test("clear: the timed lines go at once, recent stays", () => {
  const m = make();
  m.add("log.a", null, 0);
  m.clear();
  assert.equal(m.lines(1).length, 0);
  assert.equal(m.nextChange(1), null);
  assert.equal(m.recent().length, 1);
});
