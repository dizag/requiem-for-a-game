// mission-fold.test.mjs — the delivery window's minimize / expand choice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFold } from "../src/app/mission/fold.js";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("starts expanded, toggles, remembers", () => {
  const st = mem();
  const f = createFold(st);
  assert.equal(f.folded, false);
  assert.equal(f.toggle(), true);
  assert.equal(createFold(st).folded, true);
  assert.equal(f.set(false), false);
  assert.equal(createFold(st).folded, false);
});

test("no or broken storage still works", () => {
  assert.equal(createFold(null).toggle(), true);
  const bad = { getItem(){ throw new Error("x"); }, setItem(){ throw new Error("x"); } };
  const f = createFold(bad);
  assert.equal(f.folded, false);
  assert.equal(f.set(true), true);
});
