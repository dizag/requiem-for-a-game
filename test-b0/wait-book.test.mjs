// WaitBook: what the page waits on, by key, with a time cap
import { test } from "node:test";
import assert from "node:assert/strict";
import { WaitBook } from "../src/app/wait/wait-book.js";

const clock = () => { const c = { t: 0 }; c.now = () => c.t; return c; };

test("a wait is on until its answer ends it", () => {
  const c = clock(), w = new WaitBook({ now: c.now, maxMs: 1000 });
  assert.equal(w.has("buy"), false);
  w.start("buy", { item: "rescue" });
  assert.equal(w.has("buy"), true);
  assert.deepEqual(w.list(), [{ key: "buy", data: { item: "rescue" }, ms: 0 }]);
  w.end("buy");
  assert.equal(w.has("buy"), false);
});

test("a wait past maxMs ends on its own", () => {
  const c = clock(), w = new WaitBook({ now: c.now, maxMs: 1000 });
  w.start("a"); c.t = 999;
  assert.equal(w.has("a"), true);
  assert.equal(w.list()[0].ms, 999);
  c.t = 1000;
  assert.equal(w.has("a"), false);
  assert.deepEqual(w.list(), []);
});

test("start again restarts the clock", () => {
  const c = clock(), w = new WaitBook({ now: c.now, maxMs: 1000 });
  w.start("a"); c.t = 900; w.start("a"); c.t = 1500;
  assert.equal(w.has("a"), true);
});

test("endIf ends the waits the world already shows", () => {
  const c = clock(), w = new WaitBook({ now: c.now, maxMs: 1000 });
  w.start("bait", { x: 3, y: 4 }); w.start("order", { x: 1, y: 1 });
  w.endIf((d, k) => k === "bait" && d.x === 3 && d.y === 4);
  assert.deepEqual(w.list().map(e => e.key), ["order"]);
});

test("onOver repaints when the cap passes with no answer; not after an answer or a restart", () => {
  const c = clock(), timers = [];
  const w = new WaitBook({ now: c.now, maxMs: 1000, after: (ms, fn) => timers.push([ms, fn]) });
  let over = 0;
  w.start("fee", null, () => over++);
  assert.equal(timers[0][0], 1000);
  c.t = 1000; timers[0][1]();
  assert.equal(over, 1);
  w.start("fee", null, () => over++); w.end("fee"); timers[1][1]();
  assert.equal(over, 1);
  w.start("fee", null, () => over++); w.start("fee", null, () => over++); timers[2][1]();
  assert.equal(over, 1);                        // the first one was restarted
  assert.equal(w.has("fee"), true);
});

test("NO_WAITS: nothing ever waits", async () => {
  const { NO_WAITS } = await import("../src/app/wait/wait-book.js");
  NO_WAITS.start("a");
  assert.equal(NO_WAITS.has("a"), false);
  assert.deepEqual(NO_WAITS.list(), []);
});
