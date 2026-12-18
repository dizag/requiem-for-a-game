// phase-own-grid.test.mjs — cells as data (2026-11-19, final review fix):
// the phase detector (sim.js substep, "ФАЗА: точка в стена") asks the
// moving actor's own passage grid (w.openFor.hero / .ghost), not w.cell
// (open for every actor). A cell one actor may enter and the other may not
// is legal ground for the first one.
//
// The review asked for a portal cell (hero open, ghost shut). No map can
// hold one today: no legend kind of src/config/cells.json has terrain
// portal, and CELL_KINDS is compiled and frozen when cells.js loads. So
// this test uses the same mechanism on the wall terrain: a test-only
// passage table that lets the hero (not the ghost) enter a wall. A plugin
// cannot give it (the loader refuses a second passage row for the same
// actor and kind), so the base row is swapped for the world's creation and
// put back (node --test runs each file in its own process).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { PHASE_STEPS } = await import("../src/core/units.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");

// a world built while passage.default.hero.wall is open (ghost's stays shut)
function heroWallWorld(opts){
  const hero = BASE_TABLES.passage.default.hero, was = hero.wall;
  hero.wall = [["open"]];
  try { return Core.createWorld({ seed: 1, ...opts }); }
  finally { hero.wall = was; }
}

const wallCell = (w) => {
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++) if (w.maze[y * w.COLS + x] === 1) return [x, y];
  throw new Error("no wall");
};

// a world in play with that table, its first body of `pick` put on a wall
// cell and held there for more than PHASE_STEPS substeps
function sitOnWall(opts, pick){
  const w = heroWallWorld(opts);
  w.start();
  assert.equal(w.canEnter("hero", ...wallCell(w)), true, "the test row holds");
  assert.equal(w.canEnter("ghost", ...wallCell(w)), false);
  const [x, y] = wallCell(w), body = pick(w);
  body.x = x * 1000; body.y = y * 1000; body.moving = false;
  for (let t = 0; t < PHASE_STEPS; t++) w.stepTick([0]);
  return w;
}

test("a hero on a cell only the hero may enter is not a phase error", () => {
  const w = sitOnWall({ ghosts: 0 }, (w) => w.heroes[0]);
  assert.equal(w.loopErr, "");
});

test("a ghost on that cell still is", () => {
  const w = sitOnWall({ ghosts: 1 }, (w) => w.ghosts[0]);
  assert.match(String(w.loopErr), /ФАЗА: точка в стена .* страж/);
});
