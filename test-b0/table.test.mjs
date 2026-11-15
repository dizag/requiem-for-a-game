// table.test.mjs — B0 Task 4: the decision-table rules engine.
// Rows match a ctx on named dims ("*" = any); the most specific row wins,
// then prio, then row order (only reachable when rows can never co-match).
import { test } from "node:test";
import assert from "node:assert/strict";

const { compileTable } = await import("../src/core/rules/table.js");
const { createActions, bindActions } = await import("../src/core/rules/actions.js");

const DIMS = ["event", "a", "b", "aState", "bState", "mode", "rel"];
const ctx = (o) => ({ event: "touch", a: "pac", b: "ghost", aState: "norm",
  bState: "norm", mode: "classic", rel: "foe", ...o });

test("specific beats wildcard", () => {
  const t = compileTable([
    { id: "any", when: { event: "touch" }, then: [["noop", {}]] },
    { id: "pg", when: { event: "touch", a: "pac", b: "ghost" }, then: [["noop", {}]] },
    { id: "pgFright", when: { event: "touch", a: "pac", b: "ghost", bState: "fright" }, then: [] },
  ], DIMS);
  assert.equal(t.lookup(ctx()).id, "pg");
  assert.equal(t.lookup(ctx({ bState: "fright" })).id, "pgFright");
  assert.equal(t.lookup(ctx({ b: "dot" })).id, "any");
  assert.equal(t.lookup(ctx({ event: "tick" })), null);
});

test("prio breaks a specificity tie", () => {
  const rows = [
    { id: "low", when: { event: "touch", a: "pac" }, then: [] },
    { id: "high", when: { event: "touch", b: "ghost" }, then: [], prio: 5 },
  ];
  assert.equal(compileTable(rows, DIMS).lookup(ctx()).id, "high");
  assert.equal(compileTable([...rows].reverse(), DIMS).lookup(ctx()).id, "high");
  // where only one applies, it wins whatever its prio
  assert.equal(compileTable(rows, DIMS).lookup(ctx({ b: "dot" })).id, "low");
});

test("equal specificity and prio is fine when rows cannot co-match", () => {
  // differ on a concrete value in `mode` -> never both match one ctx, so the
  // earliest-row rule is never reached ambiguously: each ctx has one match
  const rows = [
    { id: "cl", when: { event: "touch", mode: "classic" }, then: [] },
    { id: "cq", when: { event: "touch", mode: "conquest" }, then: [] },
  ];
  for (const order of [rows, [...rows].reverse()]) {
    const t = compileTable(order, DIMS);
    assert.equal(t.lookup(ctx({ mode: "classic" })).id, "cl");
    assert.equal(t.lookup(ctx({ mode: "conquest" })).id, "cq");
    assert.equal(t.lookup(ctx({ mode: "other" })), null);
  }
});

test("overlap error message is exact", () => {
  assert.throws(() => compileTable([
    { id: "r1", when: { event: "touch", a: "pac" }, then: [] },
    { id: "r2", when: { event: "touch", b: "ghost" }, then: [] },
  ], DIMS), { message: "rules overlap: r1 r2" });
  // same when, same prio
  assert.throws(() => compileTable([
    { id: "x", when: { event: "touch" }, then: [], prio: 2 },
    { id: "y", when: { event: "touch", a: "*" }, then: [], prio: 2 },
  ], DIMS), { message: "rules overlap: x y" });
});

test("unknown dim error", () => {
  assert.throws(() => compileTable([
    { id: "bad", when: { event: "touch", colour: "red" }, then: [] },
  ], DIMS), { message: "rules: unknown dim colour in bad" });
  // a plugin-appended dim is known, and ctx without it reads as "*"-only
  const t = compileTable([
    { id: "tw", when: { event: "touch", tower: "yes" }, then: [] },
  ], [...DIMS, "tower"]);
  assert.equal(t.lookup(ctx({ tower: "yes" })).id, "tw");
  assert.equal(t.lookup(ctx()), null);
});

test("same rows in a different order give the same hash", () => {
  const rows = [
    { id: "a", when: { event: "touch", a: "pac" }, then: [["eat", { pts: 10 }]] },
    { id: "b", when: { b: "ghost", event: "touch" }, then: [["die", {}]], prio: 1 },
    { id: "c", when: { event: "tick" }, then: [] },
  ];
  const h1 = compileTable(rows, DIMS).hash;
  const h2 = compileTable([rows[2], rows[0], rows[1]], DIMS).hash;
  assert.equal(typeof h1, "number");
  assert.ok(h1 >>> 0 === h1);
  assert.equal(h1, h2);
  const changed = compileTable([rows[0], rows[1], { ...rows[2], prio: 3 }], DIMS).hash;
  assert.notEqual(changed, h1);
});

test("lookup on 1000 rows touches at most the bucket size", () => {
  const touched = new Set();
  const spyWhen = (id, when) => new Proxy(when, {
    get(o, k) { touched.add(id); return o[k]; },
  });
  const rows = [];
  for (let i = 0; i < 1000; i++) {
    // 100 (a,b) buckets of 10 rows each; rows in a bucket differ on mode
    const id = "r" + i;
    rows.push({ id, then: [], when: spyWhen(id, {
      event: "touch", a: "a" + (i % 100), b: "b" + (i % 100), mode: "m" + Math.floor(i / 100) }) });
  }
  const t = compileTable(rows, DIMS);
  touched.clear();
  const hit = t.lookup({ event: "touch", a: "a7", b: "b7", mode: "m3" });
  assert.equal(hit.id, "r307");
  assert.ok(touched.size > 0 && touched.size <= 10, "touched " + touched.size);
});

test("actions run in list order; unknown action throws at bind time", () => {
  const acts = createActions();
  const log = [];
  acts.register("add", (w, c, p) => { w.n += p.k; log.push("add" + p.k); });
  acts.register("mark", (w, c, p) => { log.push("mark:" + c.event); });
  const t = compileTable([
    { id: "r", when: { event: "touch" }, then: [["add", { k: 2 }], ["mark", {}], ["add", { k: 3 }]] },
  ], DIMS);
  bindActions(t, acts);
  const w = { n: 0 };
  const row = t.lookup(ctx());
  acts.run(w, row.then, ctx());
  assert.equal(w.n, 5);
  assert.deepEqual(log, ["add2", "mark:touch", "add3"]);
  const t2 = compileTable([{ id: "q", when: {}, then: [["add", {}], ["boom", {}]] }], DIMS);
  assert.throws(() => bindActions(t2, acts), { message: "rules: unknown action boom in q" });
});

// ---------- B0 Task 8 (ruling R2): row field `guard` ----------
// guard names a registered predicate (w, ctx) -> boolean; it is not a dim and
// does not count for specificity; a false guard = the row does not match and
// the next-best candidate wins. Unknown/duplicate guard names throw.
const { createGuards } = await import("../src/core/rules/actions.js");

function guardsWith(map){
  const g = createGuards();
  for (const [k, fn] of Object.entries(map)) g.register(k, fn);
  return g;
}

test("guard: false skips the row, the next-best candidate wins", () => {
  const g = guardsWith({ big: (w, c) => w.n > 5 });
  const t = compileTable([
    { id: "plain", when: { event: "touch", a: "pac", b: "ghost" }, then: [] },
    { id: "guarded", when: { event: "touch", a: "pac", b: "ghost" }, prio: 1, guard: "big", then: [] },
  ], DIMS, g);
  assert.equal(t.lookup(ctx(), { n: 9 }).id, "guarded");
  assert.equal(t.lookup(ctx(), { n: 1 }).id, "plain");
});

test("guard: not a dim — equal dims and prio still overlap-throw", () => {
  const g = guardsWith({ yes: () => true });
  assert.throws(() => compileTable([
    { id: "a", when: { event: "touch" }, then: [] },
    { id: "b", when: { event: "touch" }, guard: "yes", then: [] },
  ], DIMS, g), { message: "rules overlap: a b" });
});

test("guard: a lone guarded row that fails gives null; guard sees (w, ctx)", () => {
  const seen = [];
  const g = guardsWith({ spy: (w, c) => { seen.push([w.tag, c.bState]); return false; } });
  const t = compileTable([{ id: "r", when: { event: "touch" }, guard: "spy", then: [] }], DIMS, g);
  assert.equal(t.lookup(ctx(), { tag: "W" }), null);
  assert.deepEqual(seen, [["W", "norm"]]);
});

test("guard: unknown name throws at compile time; name twice throws", () => {
  const rows = [{ id: "r", when: { event: "touch" }, guard: "nope", then: [] }];
  assert.throws(() => compileTable(rows, DIMS, createGuards()),
    { message: "rules: unknown guard nope in r" });
  assert.throws(() => compileTable(rows, DIMS), { message: "rules: unknown guard nope in r" });
  const g = guardsWith({ k: () => true });
  assert.throws(() => g.register("k", () => true), { message: "rules: guard twice: k" });
});

test("guard: part of the table hash", () => {
  const g = guardsWith({ k: () => true });
  const a = compileTable([{ id: "r", when: { event: "touch" }, then: [] }], DIMS, g);
  const b = compileTable([{ id: "r", when: { event: "touch" }, guard: "k", then: [] }], DIMS, g);
  assert.notEqual(a.hash, b.hash);
});
