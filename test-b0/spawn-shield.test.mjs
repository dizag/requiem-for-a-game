// spawn-shield.test.mjs — owner 2026-11-29: every entry and respawn shields
// the hero for spawn.shield (SPAWN_SHIELD ticks): a normal ghost on its cell
// does not catch it, a bomb's flame does not hurt it; when the shield ends
// the same touch catches. The layer `spawn` marks who came alive (spawnMark,
// timers world.tick); an attempt reset (onReset) shields everyone again.
import { test } from "node:test";
import assert from "node:assert/strict";

const Base = await import("./fixtures/core.mjs");
const { cellOf, shieldOn } = await import("../src/core/machine/util.js");
const { FAR, started, burn } = await import("./fixtures/art-bombs.mjs");

const SHIELD = 20;
const on = (opts = {}) => started(Base, { seed: 2, mode: "conquest", ...opts,
                                          numbers: { SPAWN_SHIELD: SHIELD } });
const ghostOn = (w, h) => { const { x, y } = cellOf(h); w.ghostSet(0, x, y, 0, FAR); };

test("a hero that just came in is shielded; a normal ghost on its cell passes", () => {
  const w = on();
  const h = w.heroes[0];
  h.pow = 0;
  assert.equal(shieldOn(w, h), true);
  assert.equal(w.layerState.spawn.was[h.id], 1);
  assert.equal(w.layerState.spawn.until[h.id] - w.tick, SHIELD - 1);
  ghostOn(w, h);
  w.stepTick();
  assert.equal(h.alive, true, "the shield lets the ghost pass");
});

test("when the shield ends, the same touch catches", () => {
  const w = on();
  const h = w.heroes[0];
  while (shieldOn(w, h)) { for (const g of w.ghosts) g.rest = FAR; w.stepTick(); }
  h.pow = 0;
  ghostOn(w, h);
  w.stepTick();
  assert.equal(h.alive, false);
});

test("a flame does not hurt a shielded hero", () => {
  const w = on();
  const h = w.heroes[0];
  const { x, y } = cellOf(h);
  burn(w, x, y, 0);
  w.stepTick();
  assert.equal(h.alive, true);
});

test("off (spawn.shield 0): no shield, the ghost catches at once", () => {
  const w = started(Base, { seed: 2, mode: "conquest", numbers: { SPAWN_SHIELD: 0 } });
  const h = w.heroes[0];
  h.pow = 0;
  assert.equal(shieldOn(w, h), false);
  ghostOn(w, h);
  w.stepTick();
  assert.equal(h.alive, false);
});

test("classic has no spawn layer", () => {
  const w = Base.createWorld({ seed: 2, numbers: { SPAWN_SHIELD: SHIELD } });
  assert.equal(w.layerState.spawn, undefined);
});

test("after a caught attempt resets, the hero back at the start is shielded again", () => {
  const w = on();
  const h = w.heroes[0];
  while (shieldOn(w, h)) { for (const g of w.ghosts) g.rest = FAR; w.stepTick(); }
  h.pow = 0;
  ghostOn(w, h);
  w.stepTick();
  assert.equal(h.alive, false);
  for (let i = 0; i < 1000 && !w.heroes[0].alive; i++) w.stepTick();
  assert.equal(w.heroes[0].alive, true, "the attempt reset");
  assert.equal(shieldOn(w, w.heroes[0]), true);
});
