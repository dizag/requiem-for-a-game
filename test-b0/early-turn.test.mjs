// early-turn.test.mjs — the early turn (owner 2026-12-12: "the turn right when I press"): a side
// want that comes just before a centre open that way turns now — the hero walks on to that centre
// and turns there, not "QUEUED" until it arrives.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";

const SCALE = 1000;

// a straight run heading east into centre c, open to the north at c, NOT open to the north one
// cell before it (so no late turn behind can take the press)
function findJunction(w){
  const ok = (x, y) => w.canEnter("hero", x, y);
  for (let y = 1; y < 40; y++) for (let x = 2; x < 40; x++){
    if (ok(x, y) && ok(x - 1, y) && ok(x + 1, y) && ok(x, y - 1) && !ok(x - 1, y - 1)) return [x, y];
  }
  throw new Error("no junction on the map");
}
function world(numbers){
  const w = Core.createWorld({ seed: 7, ...(numbers ? { numbers } : {}) });
  w.start();
  return w;
}
// place the hero `before` mc west of centre c heading east, want north, one tick
function pressEarly(w, before){
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx - before / SCALE, cy, 1);
  w.setWant(0, 0);
  w.beginTick(); w.stepTick([0]);
  return { h: w.heroes[0], cx, cy };
}

test("a side want just before an open centre turns now", () => {
  const { h, cx, cy } = pressEarly(world(), 400);
  assert.equal(h.h, 0, "heads north");
  assert.equal(h.x, cx * SCALE, "on the entrance's column");
  assert.ok(h.y < cy * SCALE, "already in the side passage");
});

test("before the window: no turn yet, the want waits", () => {
  const { h } = pressEarly(world(), 900);
  assert.equal(h.h, 1, "still heads east");
  assert.equal(h.want, 0, "the want stays");
});

test("a window of 0 turns the early turn off", () => {
  const { h } = pressEarly(world({ EARLY_TURN_MC: 0 }), 400);
  assert.equal(h.h, 1);
});

test("a want straight back is the turn back's, not an early turn", () => {
  const w = world();
  const [cx, cy] = findJunction(w);
  w.setPos(0, cx - 0.4, cy, 1);
  w.setWant(0, 3);
  w.beginTick(); w.stepTick([0]);
  assert.notEqual(w.heroes[0].h, 0);
  assert.equal(w.heroes[0].y, cy * SCALE, "stays on its row");
});
