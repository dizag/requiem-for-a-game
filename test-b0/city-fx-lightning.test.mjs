// The lightning shape (render-three-city/fx/fx-lightning.js): seeded, jagged, branching.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rng, boltPath, forkTree, segments } from "../src/adapters/render-three-city/fx/fx-lightning.js";

const O = { levels: 5, jag: 0.2, forks: 2, forkLen: [0.2, 0.4], forkTurn: 0.6, depth: 2, thin: 0.6, dim: 0.7 };

test("rng: the same seed gives the same numbers, all in 0..1", () => {
  const a = rng(42), b = rng(42), c = rng(43), xs = Array.from({ length: 200 }, a);
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, b));
  assert.notEqual(xs[0], c());
  assert.ok(xs.every((x) => x >= 0 && x < 1));
});

test("boltPath: 2^levels + 1 points, ends exactly a and b, jagged but near the line", () => {
  const a = [0, 10, 0], b = [100, 10, 0], pts = boltPath(rng(1), a, b, 5, 0.2);
  assert.equal(pts.length, 33);
  assert.deepEqual(pts[0], a); assert.deepEqual(pts[32], b);
  const off = pts.map((p) => Math.hypot(p[1] - 10, p[2]));
  assert.ok(Math.max(...off) > 1, "it zig-zags");
  assert.ok(Math.max(...off) < 100 * 0.2 * 2, "but stays near the line");
});

test("boltPath: flat 1 keeps the bolt level", () => {
  const pts = boltPath(rng(5), [0, 2, 0], [80, 2, 40], 4, 0.3, 1);
  assert.ok(pts.every((p) => p[1] === 2));
});

test("forkTree: the main line first, forks thinner and dimmer, same seed same tree", () => {
  const t1 = forkTree(rng(9), [0, 0, 0], [0, 0, 120], O), t2 = forkTree(rng(9), [0, 0, 0], [0, 0, 120], O);
  assert.deepEqual(t1, t2);
  assert.equal(t1[0].w, 1); assert.equal(t1[0].k, 1);
  assert.ok(t1.length > 1, "it forks");
  assert.ok(t1.slice(1).every((l) => l.w < 1 && l.k < 1));
  assert.ok(t1.length <= 1 + 3 + 9, "forks at most (forks+1) per line, depth 2");
  assert.notDeepEqual(forkTree(rng(10), [0, 0, 0], [0, 0, 120], O), t1, "a new seed re-forks");
});

test("forkTree: a fork starts on its parent line", () => {
  const t = forkTree(rng(3), [0, 0, 0], [60, 0, 0], { ...O, depth: 1 }), main = t[0].pts;
  for (const f of t.slice(1)) assert.ok(main.some((p) => p === f.pts[0] || String(p) === String(f.pts[0])));
  assert.equal(segments(t), t.reduce((s, l) => s + l.pts.length - 1, 0));
});
