// attack-book.test.mjs — remote-command Task 2: which of my mazes are attacked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AttackBook } from "../src/app/command/attack-book.js";

test("last is the most recently attacked", () => {
  const b = new AttackBook();
  b.note("A", 2); b.note("B", 1);
  assert.equal(b.last(), "B");
  assert.deepEqual([...b.codes()].sort(), ["A", "B"]);
  assert.equal(b.attacked("A"), true);
});

test("note 0 removes; last falls back to the latest remaining", () => {
  const b = new AttackBook();
  b.note("A", 2); b.note("B", 1);
  b.note("B", 0);
  assert.equal(b.last(), "A");
  assert.equal(b.attacked("B"), false);
  b.note("A", 0);
  assert.equal(b.last(), "");
});

test("drop removes a code", () => {
  const b = new AttackBook();
  b.note("A", 1); b.drop("A");
  assert.equal(b.attacked("A"), false);
  assert.equal(b.last(), "");
});

test("onChange fires on change, not for an unknown code at 0", () => {
  const b = new AttackBook();
  let n = 0;
  b.onChange(() => n++);
  b.note("A", 1);
  assert.equal(n, 1);
  b.note("Z", 0);
  assert.equal(n, 1);
  b.drop("Q");
  assert.equal(n, 1);
  b.note("A", 0);
  assert.equal(n, 2);
});

test("fromMap notes my squares' attackers", () => {
  const b = new AttackBook();
  b.note("B", 3);
  b.fromMap({ t: "map", squares: [
    { x: 0, y: 0, whose: "mine", code: "A", attackers: 2 },
    { x: 1, y: 0, whose: "mine", code: "B", attackers: 0 },
    { x: 2, y: 0, whose: "foreign", code: "F", attackers: 5 },
    { x: 3, y: 0, whose: "mine" },
  ] });
  assert.equal(b.attacked("A"), true);
  assert.equal(b.attacked("B"), false);
  assert.equal(b.attacked("F"), false);
});

test("fromMap ignores a missing or malformed message", () => {
  const b = new AttackBook();
  b.fromMap(null); b.fromMap(undefined); b.fromMap({}); b.fromMap({ squares: 5 });
  b.fromMap({ squares: [null, 3] });
  assert.equal(b.last(), "");
});

test("re-noting keeps order and fires no change when n is the same", () => {
  const b = new AttackBook();
  b.note("A", 2); b.note("B", 1);
  let n = 0;
  b.onChange(() => n++);
  b.fromMap({ squares: [
    { whose: "mine", code: "B", attackers: 1 },
    { whose: "mine", code: "A", attackers: 2 },
  ] });
  assert.equal(b.last(), "B");
  assert.equal(n, 0);
});

test("re-noting with a different n fires change but keeps last()", () => {
  const b = new AttackBook();
  b.note("A", 2); b.note("B", 1);
  let n = 0;
  b.onChange(() => n++);
  b.note("A", 5);
  assert.equal(n, 1);
  assert.equal(b.last(), "B");
});
