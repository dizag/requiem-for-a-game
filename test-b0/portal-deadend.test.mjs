// portal-deadend.test.mjs — live test 2026-12-06: the owner's own ghosts in
// the cell before a portal. A ghost never steps on a portal, so that cell is
// a dead end for it: its only way out is back the way the owner comes. The
// owner's hero and his ghosts are walls to each other, so both stood for
// good and the owner could never leave by that portal. A cornered ghost (one
// open neighbour for a ghost) is no wall to a hero: the hero walks through.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

const MAP = "pacman-28x31-portals";
const OWNER = 0, W = 3;

function ownedWorld(){
  const layout = Core.layoutOf(MAP);
  const G = Core.createWorld({ seed: 9, mode: "conquest", layout }).cq.start.n0;
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true, layout,
    nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = 1e9;       // ghosts stay where they are
  return w;
}

test("the owner walks through his own ghosts cornered before a portal", () => {
  const w = ownedWorld();
  const h = w.heroes[OWNER];
  h.alive = true; h.deadTo = null;
  w.setPos(OWNER, 6, 15, W);
  w.ghostSet(0, 1, 15, W, 0);                   // the cell before the W portal
  w.ghosts[0].rest = 1e9;
  let x = h.x;
  for (let t = 0; t < 120 && !w.parked(OWNER); t++){ w.stepTick(); x = Math.min(x, h.x); }
  assert.ok(w.parked(OWNER), "the owner never reached the portal (stood at x " + x / w.SCALE + ")");
});

test("a ghost in an open corridor is still a wall to its owner", () => {
  const w = ownedWorld();
  const h = w.heroes[OWNER];
  h.alive = true; h.deadTo = null;
  w.setPos(OWNER, 6, 15, W);
  w.ghostSet(0, 3, 15, W, 0);                   // two open ways: not cornered
  w.ghosts[0].rest = 1e9;
  for (let t = 0; t < 60; t++) w.stepTick();
  assert.ok(h.x > 3 * w.SCALE, "the owner passed his ghost in the open");
});
