// mission-book-end.test.mjs — Market part 2 T1: MissionBook.onEnd, the end
// hook a refund listens on. Every successful end() tells each listener once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionBook } = require("../server/mission/mission-book.cjs");
const { openStore } = require("../relay-store.cjs");

const clock = { now: () => 1000 };
const loadedBook = (onStoreErr) => {
  const book = new MissionBook({ store: openStore(), clock, ...(onStoreErr ? { onStoreErr } : {}) });
  book.load({});
  return book;
};
const mission = (id) => ({ id, from: { x: 0, y: 0 }, dest: { x: 2, y: 0 }, dist: 2, reward: 10,
                           until: 5000, where: "floor", code: "R1", cell: null, hint: { x: 1, y: 1 },
                           cid: null, seat: null, handUntil: null });

test("onEnd hears every end once, with why", () => {
  const book = loadedBook();
  const heard = [];
  book.onEnd((e) => heard.push([e.id, e.why]));
  book.add(mission("a")); book.add(mission("b"));
  book.end("a", "expired"); book.end("a", "expired"); book.end("b", "noRoom");
  assert.deepEqual(heard, [["a", "expired"], ["b", "noRoom"]]);
});

test("listeners run in the order added, after the delete", () => {
  const book = loadedBook();
  const order = [];
  book.onEnd(() => order.push(["one", book.get("a")]));
  book.onEnd(() => order.push(["two", book.get("a")]));
  book.add(mission("a"));
  book.end("a", "x");
  assert.deepEqual(order, [["one", null], ["two", null]]);
});

test("a throwing listener is logged and does not stop the next", () => {
  const errs = [];
  const book = loadedBook((e) => errs.push(e.message));
  const heard = [];
  book.onEnd(() => { throw new Error("boom"); });
  book.onEnd((e) => heard.push(e.id));
  book.add(mission("a"));
  const ended = book.end("a", "x");
  assert.deepEqual(heard, ["a"]);
  assert.deepEqual(errs, ["boom"]);
  assert.equal(ended.why, "x");
});
