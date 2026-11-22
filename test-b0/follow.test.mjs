// follow.test.mjs — a watcher picks the player it follows (owner
// 2026-11-23): src/app/follow.js steps between the live heroes; the View
// of a tab without a hero shows the followed one (me, its backpack, the
// `watching` mark), a tab with its own hero is unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { stepFollow, clampFollow } = await import("../src/app/follow.js");
const { packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { buildView } = await import("../src/core/view.js");

const H = (...alive) => alive.map((a) => ({ alive: a }));

test("stepFollow: next / previous wrap around the live heroes", () => {
  const hs = H(true, true, true, true);
  assert.deepEqual([0, 1, 2, 3].map((c) => stepFollow(hs, c, 1)), [1, 2, 3, 0]);
  assert.deepEqual([0, 1, 2, 3].map((c) => stepFollow(hs, c, -1)), [3, 0, 1, 2]);
});

test("stepFollow: dead heroes are skipped; nobody alive = every hero", () => {
  const hs = H(true, false, true, false);
  assert.equal(stepFollow(hs, 0, 1), 2);
  assert.equal(stepFollow(hs, 2, 1), 0);
  assert.equal(stepFollow(hs, 0, -1), 2);
  assert.equal(stepFollow(hs, 1, 1), 2, "from a dead one: the next live");
  assert.equal(stepFollow(hs, 1, -1), 2, "from a dead one back: the last live");
  assert.equal(stepFollow(H(false, false), 0, 1), 1);
  assert.equal(stepFollow(H(true), 0, 1), 0, "alone: stays");
  assert.equal(stepFollow([], 0, 1), 0);
});

test("clampFollow: a gone hero falls back to 0", () => {
  assert.equal(clampFollow(H(true, true), 1), 1);
  assert.equal(clampFollow(H(true, true), 5), 0);
});

test("a tab without a hero sees the followed one; its own hero wins", () => {
  const w = Core.createWorld({ seed: 3, nHeroes: 3 });
  w.start(); w.stepTick();
  addTo(packOf(w, w.heroes[2]), CATALOG, "bombs", 2);
  const v = buildView(w, -1, { follow: 2 });
  assert.equal(v.me, 2);
  assert.equal(v.watching, 2);
  assert.equal(v.plugins.artifacts.pack.length, 1, "the followed hero's backpack");
  const mine = buildView(w, 0, { follow: 2 });
  assert.deepEqual([mine.me, mine.watching, mine.plugins.artifacts.pack.length], [0, null, 0]);
  // no follow (the old callers) or a bad one: seat 0, nobody's backpack
  for (const f of [undefined, 9, "1"]) {
    const n = buildView(w, -1, { follow: f });
    assert.deepEqual([n.me, n.watching, n.plugins.artifacts.pack], [0, null, []], String(f));
  }
});
