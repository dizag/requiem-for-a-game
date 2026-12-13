// neon-outline.js cutOutline: the outline of a hull's cut across Z (owner 2026-12-13: neon on the ghost)
import test from "node:test";
import assert from "node:assert/strict";
import { cutOutline } from "../src/adapters/render-three-city/neon-outline.js";

// a ring of points of radius 2 round (1, 3) at z = 0, and one far point at z = 5 that the cut must skip
const ring = [];
for (let k = 0; k < 64; k++) { const a = (k / 64) * 2 * Math.PI; ring.push(1 + 2 * Math.cos(a), 3 + 2 * Math.sin(a), 0); }
ring.push(100, 100, 5);

test("a cut finds its middle and the hull's distance in every direction", () => {
  const c = cutOutline(ring, 0, 0.5, 16);
  assert.ok(Math.abs(c.cx - 1) < 1e-9 && Math.abs(c.cy - 3) < 1e-9);
  assert.equal(c.r.length, 16);
  c.r.forEach((d) => assert.ok(Math.abs(d - 2) < 1e-9, String(d)));
});

test("a direction with no point takes its neighbour's distance", () => {
  const half = ring.slice(0, 3 * 33);   // only the upper half of the ring
  const c = cutOutline(half, 0, 0.5, 8);
  assert.ok(c.r.every((d) => d > 0));
});

test("smooth: one spike (a leg) does not pull the band out", () => {
  const spiky = ring.slice(0, -3).concat([1 + 9, 3, 0]);   // one point far out along +x
  assert.ok(cutOutline(spiky, 0, 0.5, 16)[ "r" ].some((d) => d > 8));
  assert.ok(cutOutline(spiky, 0, 0.5, 16, 2).r.every((d) => d < 3));
});
