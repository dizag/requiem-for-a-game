// gates-map.test.mjs — owner 2027-01-01: the centre portal is a map symbol
// (C, kind gate), only in the maps with exits; it is open floor inside the
// ghost house, one per map at most.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { CELL_KEY } = await import("../src/core/units.js");
const Base = await import("./fixtures/core.mjs");

const file = (name) => readFileSync(new URL(`../mazes/${name}.txt`, import.meta.url), "utf8");
const layout = (name) => Base.parseLayout(file(name));
const PLACES = { "maze-28x31-portals": [13, 15], "weave-50x70-portals": [24, 34] };

for (const [name, at] of Object.entries(PLACES)) test(`${name}: one centre portal, inside the ghost house`, () => {
  const L = layout(name);
  assert.deepEqual(L.gates.map((c) => [...c]), [at]);
  const w = Base.onMap(name).createWorld({ seed: 2, mode: "conquest" });
  assert.equal(w.cell(...at), true, "open floor");
  assert.equal(w.nest.has(at[0] * CELL_KEY + at[1]), true, "ghost house: no drop lands there");
});

for (const name of ["maze-28x31", "weave-50x70"]) test(`${name}: no centre portal`, () => {
  assert.deepEqual(layout(name).gates ?? [], []);
});

test("two centre portals are refused", () => {
  const two = file("maze-28x31-portals").replace("#G-GCG", "#G-CCG");
  assert.throws(() => Base.parseLayout(two), /more than one centre portal/);
});
