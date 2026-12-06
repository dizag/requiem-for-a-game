// carry-hud.test.mjs — owner 2026-12-06: the package I carry is a still icon
// by the hearts (hud-dom/carry.js), not a mark above my hero (it shook);
// other carriers keep their mark on the maze (mission/view.js draw2d).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCarryHud, carriesMe } from "../src/adapters/hud-dom/carry.js";
import { draw2d } from "../src/plugins/mission/view.js";

const P = { body: "#b", tape: "#t", rim: "#r" };
const recCtx = (log) => new Proxy({}, {
  get: (_, k) => (...a) => { log.push([k, ...a]); },
  set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
});
const viewWith = (me, ids) => ({ me, plugins: { mission: { parcels: [], carried: ids.map((id) => ({ id, x: 2, y: 3 })) } } });

function fakeDoc(){
  const log = [];
  const label = { textContent: "" };
  const cv = { width: 16, height: 16, getContext: () => recCtx(log) };
  const row = { hidden: true, querySelector: (s) => (s === "canvas" ? cv : label) };
  return { doc: { getElementById: (id) => (id === "carry" ? row : null) }, row, label, log };
}

test("carriesMe: only a carried entry with my seat", () => {
  assert.equal(carriesMe(viewWith(1, [1])), true);
  assert.equal(carriesMe(viewWith(1, [0])), false);
  assert.equal(carriesMe({ me: 0, plugins: {} }), false);
  assert.equal(carriesMe(null), false);
});

test("the HUD icon shows while I carry and hides when I do not; painted once", () => {
  const { doc, row, label, log } = fakeDoc();
  const hud = createCarryHud(doc, P);
  hud.update(viewWith(0, []));
  assert.equal(row.hidden, true);
  hud.update(viewWith(0, [0]));
  assert.equal(row.hidden, false);
  assert.ok(label.textContent.length > 0, "a label");
  const n = log.length;
  assert.ok(log.some((e) => e[0] === "=fillStyle" && e[1] === "#b"), "the package drawn");
  hud.update(viewWith(0, [0]));
  hud.update(viewWith(0, []));
  hud.update(viewWith(0, [0]));
  assert.equal(log.length, n, "drawn once, not every frame");
  hud.update(viewWith(0, []));
  assert.equal(row.hidden, true);
});

test("a page without #carry: a no-op", () => {
  const hud = createCarryHud({ getElementById: () => null }, P);
  assert.doesNotThrow(() => hud.update(viewWith(0, [0])));
});

test("draw2d: my own carried mark is not drawn on the maze, another hero's is", () => {
  const theme = { cell: 20, parcel: P };
  const mine = [], other = [];
  draw2d(recCtx(mine), { parcels: [], carried: [{ id: 0, x: 2, y: 3 }] }, theme, 0);
  draw2d(recCtx(other), { parcels: [], carried: [{ id: 1, x: 2, y: 3 }] }, theme, 0);
  assert.equal(mine.length, 0);
  assert.ok(other.some((e) => e[0] === "fillRect"));
});
