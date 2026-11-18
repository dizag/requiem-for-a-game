// layer-movement.test.mjs — state machine Task 7: the movement layer
// (src/config/layers/movement.json) answers a blocked step.
//   movement[state][hero|ghost][onBlock] -> [["stop"]] | [["reverse"]] | [["pass"]]
// Whether a step is blocked at all is the interaction layer's verdict, read
// by a probe on copies (src/core/machine/probe.js): a pair is a wall when a
// row blocks and nobody dies. A hero that is blocked stops, a ghost turns
// back. A pair where one eats the other is no wall: killCheck kills instead.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const Siege = await import("../src/plugins/siege/index.js");
const { probeInteraction, scratchOut, walls } = await import("../src/core/machine/probe.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { SIEGE_SEATS } = Siege;
const { KILL2 } = Core;

const SEED = 9;
const OWNER = 0, FOE = 3;
const N = 0, E = 1, W = 3;                      // DIRS indices

function ownedWorld(seed = SEED){
  const G = Core.createWorld({ seed, mode: "conquest" }).cq.start.n0;
  const w = Core.createWorld({ seed, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;    // nobody in until a test says so
  for (const g of w.ghosts) g.rest = 1e9;       // ghosts stay where they are
  return w;
}

// a straight east-west corridor, walls north and south, away from the
// ghosts, the towers and the energizers
function corridor(w, len = 7){
  const far = (x, y) => w.ghosts.every(g =>
    Math.abs(g.x / w.SCALE - x) + Math.abs(g.y / w.SCALE - y) > 6);
  const tw = w.layerState.towers ? w.layerState.towers.list.map(t => t.key) : [];
  const ok = (x, y) => w.cell(x, y) && !w.cell(x, y - 1) && !w.cell(x, y + 1) &&
    far(x, y) && !tw.includes(x * 1000 + y) && !w.energ.has(x * 1000 + y);
  for (let y = 1; y < 200; y++)
    for (let x = 1, s = -1; x < 200; x++){
      if (ok(x, y)){ if (s < 0) s = x; if (x - s + 1 >= len) return [s, y]; }
      else s = -1;
    }
  throw new Error("no corridor");
}

function put(w, seat, x, y, h, pow = 0){
  const p = w.heroes[seat];
  p.alive = true; p.deadTo = null;
  w.setPos(seat, x, y, h);
  p.pow = pow;
  return p;
}
function stand(w, seat, x, y, pow = 0){
  const p = put(w, seat, x, y, N, pow);
  p.moving = false;
  return p;
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

test("movement: the layer answers stop for a hero, reverse for a ghost", () => {
  const M = createMachine(Core.loadPlugins([]).machine, DEFAULTS);
  const w = ownedWorld();
  const h = put(w, OWNER, 1, 1, E);
  assert.equal(M.value("movement", "hero", "onBlock", w, h), "stop");
  assert.equal(M.value("movement", "ghost", "onBlock", w, w.ghosts[0]), "reverse");
});

test("movement: hero blocked by hero stops", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, FOE, x, y, E), b = stand(w, OWNER, x + 4, y);
  let stopped = false;
  for (let t = 0; t < 40; t++){
    w.stepTick();
    assert.ok(a.alive && b.alive, "both alive at tick " + t);
    assert.ok(d2(a, b) >= KILL2, "apart at tick " + t);
    if (!a.moving) stopped = true;
  }
  assert.ok(stopped, "the walking hero stopped at the other");
  assert.equal(a.h, E, "a hero stops, it does not turn back");
  assert.equal(b.x, (x + 4) * w.SCALE, "the standing hero was not pushed");
});

test("movement: ghost blocked by own hero reverses", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const h = stand(w, OWNER, x + 0.5, y);
  w.ghostSet(0, x + 1.6, y, W, 0);
  const g = w.ghosts[0];
  put(w, FOE, x + 6, y, E);                     // an attacker walks off east
  let reversed = false;
  for (let t = 0; t < 60; t++){
    w.stepTick();
    assert.ok(h.alive && !g.eaten && d2(h, g) >= KILL2 && h.x < g.x, "wall at tick " + t);
    if (g.h === E) reversed = true;
  }
  assert.ok(reversed, "the ghost turned back");
});

test("movement: blocked victim not blocked (killed instead)", () => {
  // the probe: plain a into powered b blocks one way, b eats a the other
  // way; the pair is no wall
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const a = put(w, OWNER, x, y, E), b = stand(w, FOE, x + 4, y, 4000);
  const out = scratchOut();
  const keys = (p, q, ps, qs) => ({ mode: w.mode, rel: "foreign", shield: "off/off",
    aState: ps, bState: qs, subj: { a: p, b: q }, out });
  probeInteraction(w.machine, "hero", "hero", w, keys(a, b, "plain", "powered"));
  probeInteraction(w.machine, "hero", "hero", w, keys(b, a, "powered", "plain"));
  assert.equal(out.block, true, "one way blocks");
  assert.equal(out.victims.length, 1, "the other way eats");
  assert.equal(walls(out), false, "a pair where one dies is no wall");
  // in the world: the plain hero walks on into the powered one and dies
  let t = 0;
  for (; t < 40 && a.alive; t++) w.stepTick();
  assert.equal(a.alive, false, "the plain hero was eaten, not stopped");
  assert.deepEqual(a.deadTo, { key: "by.heroPowered", n: FOE + 1 });
  assert.ok(b.alive);
});

test("movement: probe does not mutate world", () => {
  // a powered hero meets a frightened ghost: eatGhost would score and send
  // the ghost home; the probe runs it on copies only
  const w = Core.createWorld({ seed: 4 });
  w.start();
  const h = w.heroes[0], g = w.ghosts[0];
  h.pow = 8000;
  const before = JSON.stringify(w.snapshot());
  const s0 = h.score;
  const out = scratchOut();
  const leaf = probeInteraction(w.machine, "hero", "ghost", w, { mode: w.mode, rel: "none",
    aState: "powered", bState: "fright", tpl: "none", subj: { a: h, b: g }, out });
  assert.equal(leaf[0][0], "eatGhost");
  assert.equal(out.repelled.length, 1, "the row ran (on a copy)");
  assert.notEqual(out.repelled[0], g, "the queued ghost is a copy");
  assert.equal(h.score, s0, "the hero's score is untouched");
  assert.equal(JSON.stringify(w.snapshot()), before, "snapshot equal before and after");
});
