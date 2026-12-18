// The heavy models' lighter copies (mesh-thin.js): fewer triangles, the same outline to within a cell,
// each kept triangle showing its own spot of the picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { thinMesh, cellFor } from "../src/adapters/render-three-city/mesh-thin.js";

// a fine sphere, n x n squares of two triangles, every corner its own point (as the generated models: all seams)
function sphere(n, r) {
  const pos = [], uv = [];
  const p = (i, j) => { const a = Math.PI * i / n, b = 2 * Math.PI * j / n; return [r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b)]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    for (const [di, dj] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) { pos.push(...p(i + di, j + dj)); uv.push((j + dj) / n, (i + di) / n); }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv) };
}

test("thin: a fine shape keeps far fewer triangles, more of them with a smaller cell", () => {
  const s = sphere(120, 10), coarse = thinMesh(s, 2), fine = thinMesh(s, 1);
  assert.equal(s.pos.length / 9, 28800);
  assert.ok(coarse.triangles < fine.triangles && fine.triangles < 28800 / 4, `${coarse.triangles} < ${fine.triangles}`);
  assert.ok(coarse.triangles > 100);
  assert.equal(fine.pos.length, fine.triangles * 9);
  assert.equal(fine.uv.length, fine.triangles * 6);
});

test("thin: every point stays within a cell of the shape (the outline moves less than the cell)", () => {
  const cell = 1.5, t = thinMesh(sphere(120, 10), cell);
  for (let i = 0; i < t.pos.length; i += 3) {
    const r = Math.hypot(t.pos[i], t.pos[i + 1], t.pos[i + 2]);
    assert.ok(r <= 10 + 1e-3 && r > 10 - cell, "radius " + r);
  }
});

test("thin: normals are unit and point out of the shape; no triangle is flat", () => {
  const t = thinMesh(sphere(120, 10), 2);
  let out = 0;
  for (let i = 0; i < t.pos.length; i += 3) {
    const len = Math.hypot(t.normal[i], t.normal[i + 1], t.normal[i + 2]);
    assert.ok(Math.abs(len - 1) < 1e-4);
    if (t.pos[i] * t.normal[i] + t.pos[i + 1] * t.normal[i + 1] + t.pos[i + 2] * t.normal[i + 2] > 0) out++;
  }
  assert.ok(out / (t.pos.length / 3) > 0.97, "outward share " + out / (t.pos.length / 3));
  for (let j = 0; j < t.triangles; j++) {
    const p = (e) => [t.pos[9 * j + 3 * e], t.pos[9 * j + 3 * e + 1], t.pos[9 * j + 3 * e + 2]].join();
    assert.equal(new Set([p(0), p(1), p(2)]).size, 3);
  }
});

test("thin: a kept triangle shows its own spot of the picture: its uv are one source triangle's", () => {
  const s = sphere(60, 10), t = thinMesh(s, 2), src = new Set();
  for (let i = 0; i < s.uv.length; i += 6) src.add(Array.from(s.uv.slice(i, i + 6)).join());
  for (let j = 0; j < t.triangles; j++) assert.ok(src.has(Array.from(t.uv.slice(6 * j, 6 * j + 6)).join()));
});

test("thin: an indexed shape and one without a picture work the same; a coarse shape is left whole", () => {
  const quad = { pos: new Float32Array([0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10]), index: new Uint16Array([0, 1, 2, 0, 2, 3]) };
  const t = thinMesh(quad, 1);
  assert.equal(t.triangles, 2); assert.equal(t.uv, null);
  assert.deepEqual(Array.from(t.pos.slice(0, 9)), [0, 0, 0, 10, 0, 0, 10, 0, 10]);
  assert.equal(thinMesh(quad, 100).triangles, 0);   // all in one cube: nothing left (model-thin.js keeps the original then)
});

test("thin: the cell for a model is detailM on the drawn model, in the model's own units", () => {
  assert.equal(cellFor(0.8, 80, 2), 0.02);
  assert.equal(cellFor(null, 80, 2), null);
  assert.equal(cellFor(0.8, 0, 2), null);
});

test("a mesh with a colour on every point is not thinned (the lighter shape would lose the colours)", async () => {
  const { keptWhole } = await import("../src/adapters/render-three-city/mesh-thin.js");
  assert.equal(keptWhole(["position", "normal", "uv"]), true);
  assert.equal(keptWhole(["position", "color"]), false);
});
