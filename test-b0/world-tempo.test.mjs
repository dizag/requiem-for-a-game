// world-tempo.test.mjs — maze tempo (spec 2026-12-06, plan Task 4): the
// owner's slider is kept on the world square, beside the fee (grid.setTempo).
// A conquest keeps it (the new owner inherits the running tempo: no jump
// mid-fight), a freed square forgets it (a gray maze is on the map's base).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createGrid } = require("../relay-world.cjs");
const WORLD = require("../src/config/world.json");

// a grid with two squares: a owned by "o", b by "x"
function setup() {
  let n = 0;
  const grid = createGrid({ world: WORLD, rnd: () => ++n });
  const a = grid.place("o"), b = grid.place("x");
  grid.changed();
  return { grid, a, b };
}
// the call conquest.cjs makes when a maze changes hands
const giveTo = (grid, sq, pid) => grid.give(sq.x, sq.y, pid);
// the call vacancy.cjs makes when a maze is freed
const freeSq = (grid, sq) => grid.vacateAt(sq.x, sq.y);

test("a square without the field reads as none; setTempo lands on it and is in changed()", () => {
  const { grid, a } = setup();
  assert.equal(grid.byCode(a.code).tempo ?? null, null);
  grid.setTempo(a.code, 120);
  assert.equal(grid.byCode(a.code).tempo, 120);
  assert.deepEqual(grid.changed().map(s => [s.code, s.tempo]), [[a.code, 120]]);
  assert.equal(grid.setTempo("no-such", 120), null);
});
test("review focus 5: a conquest keeps the tempo (the fee resets, the tempo does not)", () => {
  const { grid, a } = setup(); grid.setFee(a.code, 250); grid.setTempo(a.code, 120);
  giveTo(grid, a, "x");
  assert.equal(grid.byCode(a.code).owner, "x");
  assert.equal(grid.byCode(a.code).fee, null); assert.equal(grid.byCode(a.code).tempo, 120);
});
test("review focus 5: a freed square forgets its tempo", () => {
  const { grid, a } = setup(); grid.setTempo(a.code, 120);
  freeSq(grid, a);
  assert.equal(grid.at(a.x, a.y).owner, null);
  assert.equal(grid.at(a.x, a.y).tempo ?? null, null);
});
test("a restored square keeps its tempo", () => {
  const { grid, a } = setup(); grid.setTempo(a.code, 90);
  let n = 100;
  const again = createGrid({ world: WORLD, squares: grid.all(), rnd: () => ++n });
  assert.equal(again.byCode(a.code).tempo, 90);
});
