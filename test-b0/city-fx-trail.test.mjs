// The speed trail's pure parts (render-three-city/fx/fx-trail-path.js, fx-trail-strip.js, fx-trail-streaks.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TrailPath } from "../src/adapters/render-three-city/fx/fx-trail-path.js";
import { stripBuffers, stripIndex, widthAt, writeRibbon, writeStreak } from "../src/adapters/render-three-city/fx/fx-trail-strip.js";
import { Streaks } from "../src/adapters/render-three-city/fx/fx-trail-streaks.js";

const s = () => ({ x: 0, y: 0, z: 0, rx: 0, rz: 0, age: 0 });
// a stern flying +x at speed m/s for secs, one frame every dt
function fly(path, speed, secs, dt = 1 / 60, stepM = 4) {
  for (let t = 0; t < secs - 1e-9; t += dt) { path.tick(dt); path.lead(path.now * speed, 40, 0, 0, 1, stepM); path.trim(0.5); }
}

test("the live sample follows the stern; a copy is kept every stepM metres, newest first", () => {
  const p = new TrailPath(16);
  assert.equal(p.count(), 0);
  p.lead(0, 40, 0, 0, 1, 4);
  assert.equal(p.count(), 2, "live + the first kept");
  p.lead(3, 40, 0, 0, 1, 4);
  assert.equal(p.count(), 2, "under stepM: only the live one moves");
  assert.equal(p.at(0, s()).x, 3);
  p.lead(5, 40, 0, 0, 1, 4);
  assert.equal(p.count(), 3);
  assert.deepEqual([0, 1, 2].map((i) => p.at(i, s()).x), [5, 5, 0]);
});

test("old samples go after maxAge (one kept past it); the ring never overflows", () => {
  const p = new TrailPath(8);
  fly(p, 200, 2);
  assert.ok(p.count() <= 8);
  const oldest = p.at(p.count() - 1, s()).age, before = p.at(p.count() - 2, s()).age;
  assert.ok(before <= 0.5 + 1e-9, "all but the last within maxAge");
  assert.ok(Math.abs(p.oldest() - oldest) < 1e-9);
  const q = new TrailPath(64);
  fly(q, 200, 2);
  assert.ok(q.oldest() >= 0.5 && q.oldest() < 0.6, `the tail just past 0.5 s, got ${q.oldest()}`);
  for (let i = 1; i < q.count(); i++) assert.ok(q.at(i, s()).x < q.at(i - 1, s()).x + 1e-6, "older is farther back");
});

test("with no new stern, the whole path ages out", () => {
  const p = new TrailPath(32);
  fly(p, 120, 1);
  for (let i = 0; i < 60; i++) { p.tick(1 / 60); p.trim(0.5); }
  assert.ok(p.at(0, s()).age >= 1 - 1e-9);
  assert.equal(p.count(), 2, "the live one and one past maxAge");
});

test("width: thin at the nozzle, widest at the flare, nothing at the tail", () => {
  const o = { widthM: [2, 6], flareShare: 0.2, taper: 1 };
  assert.equal(widthAt(0, o), 2);
  assert.ok(widthAt(0.2, o) > 4.5);
  assert.equal(widthAt(1, o), 0);
});

test("a ribbon faces the camera: seen from straight above it lies flat, its edges across the path", () => {
  const cap = 16, b = stripBuffers(cap * 2), p = new TrailPath(cap), o = { historyS: 0.5, widthM: [2, 2], flareShare: 0.1, taper: 0 };
  fly(p, 100, 0.3);
  writeRibbon(b, 0, cap, p, 9, { x: 0, y: 1e5, z: 0 }, o, 0.5, new Float32Array(cap * 3), s());
  const n = p.count();
  for (let i = 0; i < n; i++) {
    const v = i * 6, mid = (b.pos[v + 2] + b.pos[v + 5]) / 2;
    assert.ok(Math.abs(b.pos[v + 1] - 40) < 1e-3 && Math.abs(b.pos[v + 4] - 40) < 1e-3, "flat at the stern's height");
    assert.ok(Math.abs(mid - 9) < 1e-3, "moved 9 m to the right side");
    assert.ok(Math.abs(Math.abs(b.pos[v + 2] - b.pos[v + 5]) - 4) < 1e-3, "2 m each way across the path");
    assert.equal(b.a[i * 2], 0.5);
    assert.deepEqual([b.v[i * 2], b.v[i * 2 + 1]], [-1, 1]);
  }
  assert.equal(b.t[0], 0, "the nozzle is t 0");
  for (let i = n; i < cap; i++) assert.equal(b.a[i * 2], 0, "unused points are hidden");
});

test("strip indices: two triangles per segment, strips back to back", () => {
  const idx = stripIndex([3, 2]);
  assert.equal(idx.length, (2 + 1) * 6);
  assert.deepEqual(idx.slice(12), [6, 7, 8, 7, 9, 8]);
});

test("streaks: born beside the boat, pointing back along its flight, fade in and out, then free", () => {
  const st = new Streaks(4), o = { perS: 1000, lifeS: 0.2, lengthS: 0.1, alpha: 1, sideM: [10, 10], upM: [0, 0], alongM: [0, 0] };
  const m = { x: 100, y: 40, z: 0, vx: 200, vz: 0 }, rnd = () => 0.5;
  assert.equal(st.step(1 / 60, m, { x: 1, z: 0 }, o, rnd), true);
  const k = st.list[0];
  assert.equal(Math.abs(k.z1), 10);
  assert.ok(k.x0 < k.x1, "the tail behind the head");
  assert.ok(k.alpha > 0 && k.alpha < 1);
  const b = stripBuffers(6);
  writeStreak(b, 0, k, { x: 0, y: 1e5, z: 0 }, 1, 0.1);
  assert.deepEqual([b.a[0], b.a[2], b.a[4]], [0, Math.fround(k.alpha), 0]);
  for (let i = 0; i < 30; i++) st.step(1 / 60, null, { x: 1, z: 0 }, o, rnd);
  assert.equal(st.step(1 / 60, null, { x: 1, z: 0 }, o, rnd), false);
});
