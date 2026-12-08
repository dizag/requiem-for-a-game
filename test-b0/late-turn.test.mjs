// late-turn.test.mjs — the late turn (owner 2026-12-08): a side want that
// comes just after the hero passed a centre open that way still turns there.
// Online a press lands ~4 ticks (≈0.6 cell) after the key, so a press made
// right at an entrance used to miss it. The hero goes back to that centre,
// turns, and walks the same distance into the side passage.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";

const SCALE = 1000;

// a straight run heading east through centre c, open to the north at c,
// and NOT open to the north at the next cell (so no normal turn waits there)
function findJunction(w){
  const ok = (x, y) => w.canEnter("hero", x, y);
  for (let y = 1; y < 40; y++) for (let x = 1; x < 40; x++){
    if (ok(x, y) && ok(x - 1, y) && ok(x + 1, y) && ok(x, y - 1) && !ok(x + 1, y - 1)) return [x, y];
  }
  throw new Error("no junction on the map");
}
function world(numbers){
  const w = Core.createWorld({ seed: 7, ...(numbers ? { numbers } : {}) });
  w.start();
  return w;
}
// place the hero `past` mc east of centre c heading east, want north, one tick
function pressLate(w, past){
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx + past / SCALE, cy, 1);
  w.setWant(0, 0);
  w.beginTick(); w.stepTick([0]);
  return { h: w.heroes[0], cx, cy };
}

test("a side want just past an open centre turns there", () => {
  const { h, cx } = pressLate(world(), 300);
  assert.equal(h.h, 0, "heads north");
  assert.equal(h.x, cx * SCALE, "back on the entrance's column");
});

test("the late turn keeps the distance: into the side passage, then on", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  const ref = world();
  // the same press made at the centre itself: where it is after one tick
  ref.setPos(0, cx, cy, 0); ref.setWant(0, 0);
  ref.beginTick(); ref.stepTick([0]);
  const { h } = pressLate(w, 300);
  // late by 300 mc: 300 mc further north than the on-time press
  assert.equal(h.y, ref.heroes[0].y - 300);
});

test("past the window: no turn, the want waits", () => {
  const { h } = pressLate(world(), 900);
  assert.equal(h.h, 1, "still heads east");
  assert.equal(h.want, 0, "the want stays");
});

test("a window of 0 turns the late turn off", () => {
  const { h } = pressLate(world({ LATE_TURN_MC: 0 }), 300);
  assert.equal(h.h, 1);
});

test("a want straight back is the turn back's, not a late turn", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx + 0.3, cy, 1);
  w.setWant(0, 3);
  w.beginTick(); w.stepTick([0]);
  assert.notEqual(w.heroes[0].h, 0);
  assert.equal(w.heroes[0].y, cy * SCALE, "stays on its row");
});

test("a side closed at the centre behind: no turn", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  // one cell east of the junction: north is closed there (findJunction)
  w.setPos(0, cx + 1.3, cy, 1);
  w.setWant(0, 0);
  w.beginTick(); w.stepTick([0]);
  assert.equal(w.heroes[0].h, 1);
});
