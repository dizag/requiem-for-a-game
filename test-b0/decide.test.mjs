// decide.test.mjs — the shared decision-table helper (src/core/decide.js):
//  1. decide returns the act of the first row whose test is true;
//  2. a row without "if" always matches (the catch-all);
//  3. compileTable refuses unknown tests/acts, a catch-all that is not last
//     and an empty table, naming the table in the message;
//  4. compileList refuses unknown, duplicate and missing names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compileTable, decide, compileList } from "../src/core/decide.js";

const TESTS = {
  big:  (ctx) => ctx.n > 10,
  even: (ctx) => ctx.n % 2 === 0,
};
const ACTS = {
  shout: (ctx) => "big " + ctx.n,
  half:  (ctx) => ctx.n / 2,
  keep:  (ctx) => ctx.n,
};

test("first matching row wins", () => {
  const t = compileTable("t", [
    { if: "big", do: "shout" },
    { if: "even", do: "half" },
    { do: "keep" },
  ], TESTS, ACTS);
  assert.ok(Object.isFrozen(t));
  assert.equal(decide(t, { n: 12 }), "big 12");   // big and even: first wins
  assert.equal(decide(t, { n: 4 }), 2);
});

test("row without if is the catch-all", () => {
  const t = compileTable("t", [{ if: "big", do: "shout" }, { do: "keep" }], TESTS, ACTS);
  assert.equal(decide(t, { n: 3 }), 3);
  const only = compileTable("only", [{ do: "half" }], TESTS, ACTS);
  assert.equal(decide(only, { n: 8 }), 4);
});

test("unknown test / unknown act / catch-all not last / empty table are refused at compile", () => {
  assert.throws(() => compileTable("tab", [{ if: "nope", do: "keep" }, { do: "keep" }], TESTS, ACTS),
    { message: "tab: unknown test nope" });
  assert.throws(() => compileTable("tab", [{ if: "big", do: "nope" }, { do: "keep" }], TESTS, ACTS),
    { message: "tab: unknown act nope" });
  assert.throws(() => compileTable("tab", [{ do: "keep" }, { if: "big", do: "shout" }], TESTS, ACTS),
    { message: "tab: a row without if before the end" });
  assert.throws(() => compileTable("tab", [{ if: "big", do: "shout" }], TESTS, ACTS),
    { message: "tab: the last row must have no if" });
  assert.throws(() => compileTable("tab", [], TESTS, ACTS), { message: "tab: empty" });
});

test("compileList refuses unknown, duplicate and missing names", () => {
  const allowed = ["a", "b", "c"];
  const ok = compileList("order", ["c", "a", "b"], allowed);
  assert.deepEqual([...ok], ["c", "a", "b"]);
  assert.ok(Object.isFrozen(ok));
  assert.throws(() => compileList("order", ["a", "b", "x"], allowed), /^Error: order: unknown x$/);
  assert.throws(() => compileList("order", ["a", "b", "b", "c"], allowed), /^Error: order: duplicate b$/);
  assert.throws(() => compileList("order", ["a", "c"], allowed), /^Error: order: missing b$/);
});

test("a misspelled row key is refused, not taken as a catch-all", () => {
  assert.throws(() => compileTable("tab", [{ if: "big", do: "shout" }, { iff: "even", do: "half" }], TESTS, ACTS),
    { message: "tab: unknown key iff" });
});

test("malformed rows are refused with the table name", () => {
  assert.throws(() => compileTable("tab", [null, { do: "keep" }], TESTS, ACTS),
    { message: "tab: row 1 is not an object" });
  assert.throws(() => compileTable("tab", [["if", "do"]], TESTS, ACTS),
    { message: "tab: row 1 is not an object" });
  assert.throws(() => compileTable("tab", [{ if: "big", do: "shout" }, "keep"], TESTS, ACTS),
    { message: "tab: row 2 is not an object" });
  assert.throws(() => compileTable("tab", { do: "keep" }, TESTS, ACTS),
    { message: "tab: rows must be a list" });
});
