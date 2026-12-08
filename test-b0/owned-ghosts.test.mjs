// owned-ghosts.test.mjs — owner 2026-12-08: a maze that is yours always has
// ghosts.owned ghosts (4); whatever it had at conquest (1 for one hero) is
// only where it starts from — the missing ones come out of the nest
// (siege plugin, ownedGhostsFill). A conquest stays as it was.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave");
const { DEFAULTS } = await import("../src/config/numbers.js");

// the test fixture turns the fill off by default; on here, as in the game
const ON = { GHOSTS_OWNED: DEFAULTS.GHOSTS_OWNED };
const run = (w, n) => { for (let i = 0; i < n; i++) w.stepTick(); };

test("ghosts.owned is 4", () => assert.equal(DEFAULTS.GHOSTS_OWNED, 4));

test("an owned maze won with one ghost fills up to 4", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, nHeroes: 4, ghosts: 1, numbers: ON });
  assert.equal(w.mode, "owned");
  run(w, 10);
  assert.equal(w.ghosts.length, 4);
  assert.deepEqual(w.ghosts.map(g => g.ci), [0, 1, 2, 3]);
  assert.equal(w.tpl.length, 4);
});

test("never more than 4, and the same in two runs of one seed", () => {
  const a = Core.createWorld({ seed: 5, mode: "conquest", owned: true, nHeroes: 4, ghosts: 1, numbers: ON });
  const b = Core.createWorld({ seed: 5, mode: "conquest", owned: true, nHeroes: 4, ghosts: 1, numbers: ON });
  run(a, 200); run(b, 200);
  assert.equal(a.ghosts.length, 4);
  assert.equal(a.tickHash(), b.tickHash());
});

test("a conquest keeps its own count", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", nHeroes: 1 });
  run(w, 10);
  assert.equal(w.ghosts.length, 1);
});

test("a one-seat owned maze (just won) fills up too", () => {
  const w = Core.createWorld({ seed: 7, mode: "conquest", owned: true, nHeroes: 1, ghosts: 1, numbers: ON });
  run(w, 10);
  assert.equal(w.ghosts.length, 4);
});
