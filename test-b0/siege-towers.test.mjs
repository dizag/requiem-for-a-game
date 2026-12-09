// siege-towers.test.mjs — siege Task 13 (spec §2.3, §2.4, §7.1): in an owned
// maze the four towers are flags. A hero who passes a tower plants its flag
// on every pass (also when the tower energizer is gone); the energizer, when
// there, gives the full power window and comes back after exactly
// TOWER_BACK ticks. Eaten dots come back after exactly DOT_BACK ticks; the
// owner eats dots too, but only attackers' dots count in `eaten`.
// Heroes move through the real sim (stepTick -> decideHero -> enterCell).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const Siege = await import("../src/plugins/siege/index.js");
const { SIEGE_SEATS, DOT_BACK, TOWER_BACK } = Siege;
// the power windows are numbers (config energizers.power / shortPower),
// read by the interaction rows by path since state machine Task 6
const { DEFAULTS } = await import("../src/config/numbers.js");
const { POW_MS, POW_SHORT_MS } = DEFAULTS;

const SEED = 9;
const FOE = 3;                                  // an attacker's seat

function ownedWorld(seed = SEED){
  const G = Core.createWorld({ seed, mode: "conquest" }).cq.start.n0;
  const w = Core.createWorld({ seed, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;    // nobody in until a test says so
  return w;
}

const towerKeys = w => w.layerState.towers.list.map(t => t.key);

// put hero `seat` (alive, moving) on the centre of cell `key`, heading into
// an open neighbour, and step one tick: decideHero runs at that centre first
function visit(w, seat, key){
  const h = w.heroes[seat];
  const x = (key / 1000) | 0, y = key % 1000;
  h.alive = true; h.moving = true; h.x = x * w.SCALE; h.y = y * w.SCALE;
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  h.h = d; h.want = d;
  w.stepTick();
  return h;
}

// step the world with every hero out of the maze
function idle(w, n){
  for (const h of w.heroes) h.alive = false;
  for (let i = 0; i < n; i++) w.stepTick();
}

test("foreign hero flips flag", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const keys = towerKeys(w);
  assert.deepEqual(s.flags, [0, 0, 0, 0]);
  visit(w, FOE, keys[2]);
  assert.deepEqual(s.flags, [0, 0, FOE, 0]);
  // a second pass, energizer gone now, still plants (the owner retakes it)
  idle(w, 3);
  assert.notEqual(s.towerBack[2], -1);
  visit(w, 0, keys[2]);
  assert.deepEqual(s.flags, [0, 0, 0, 0]);
  // the towers plugin's own state is left alone in owned
  assert.ok(w.layerState.towers.list.every(t => t.taken));
});

test("power only when energizer present", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const k = towerKeys(w)[1];
  assert.equal(s.towerBack[1], -1, "the tower energizer is there in owned");
  assert.equal(w.energ.has(k), false, "it lives in the layer, not in w.energ");
  const t0 = w.tick;
  const h = visit(w, FOE, k);
  // owner 2026-12-09: a foreigner at the owner's tower gets the short window
  assert.ok(h.pow > 0 && h.pow <= POW_SHORT_MS, "short power window: " + h.pow);
  assert.equal(s.towerBack[1], t0 + TOWER_BACK);
  // back again with the energizer gone: the flag changes, no power
  idle(w, 1);
  visit(w, 0, k);
  assert.equal(s.flags[1], 0);
  h.pow = 0;
  const h2 = visit(w, 5, k);
  assert.equal(s.flags[1], 5);
  assert.equal(h2.pow, 0);
  assert.equal(s.towerBack[1], t0 + TOWER_BACK, "the timer is not restarted");
});

test("owner gets power at own tower", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const k = towerKeys(w)[0];
  assert.equal(s.flags[0], w.ownerSeat);
  const h = visit(w, w.ownerSeat, k);
  assert.ok(h.pow > POW_SHORT_MS, "owner powered at own tower: " + h.pow);
  assert.equal(s.flags[0], w.ownerSeat);
  assert.notEqual(s.towerBack[0], -1);
});

test("foreigner gets short power, owner full", () => {
  const w = ownedWorld();
  const keys = towerKeys(w);
  const foe = visit(w, FOE, keys[0]);
  assert.ok(foe.pow > 0 && foe.pow <= POW_SHORT_MS, "foreigner: " + foe.pow);
  const own = visit(w, w.ownerSeat, keys[1]);
  assert.ok(own.pow > POW_SHORT_MS && own.pow <= POW_MS, "owner: " + own.pow);
});

test("energizer back after exactly TOWER_BACK", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const k = towerKeys(w)[3];
  const t0 = w.tick;
  visit(w, FOE, k);
  idle(w, t0 + TOWER_BACK - w.tick);            // ticks t0+1 .. t0+TOWER_BACK-1
  assert.equal(w.tick, t0 + TOWER_BACK);
  assert.equal(s.towerBack[3], t0 + TOWER_BACK);
  w.stepTick();                                 // tick t0+TOWER_BACK
  assert.equal(s.towerBack[3], -1);
  assert.equal(w.energ.has(k), false);
  // and it powers again
  const h = visit(w, 6, k);
  assert.ok(h.pow > 0 && h.pow <= POW_SHORT_MS);
  assert.equal(s.flags[3], 6);
});

test("dot back after exactly DOT_BACK", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const k = w.cq.start.dots[10];
  assert.equal(w.dots.has(k), true);
  const t0 = w.tick;
  visit(w, FOE, k);
  assert.equal(w.dots.has(k), false);
  assert.deepEqual(s.dotBack[0], [k, t0 + DOT_BACK]);
  idle(w, t0 + DOT_BACK - w.tick);
  assert.equal(w.tick, t0 + DOT_BACK);
  assert.equal(w.dots.has(k), false);
  w.stepTick();
  assert.equal(w.dots.has(k), true);
  assert.equal(s.dotBack.some(e => e[0] === k), false);
  // the round trip is deterministic and rides the layer: a restored copy
  // made mid-wait continues with the same hashes
  const a = ownedWorld();
  visit(a, FOE, k);
  idle(a, 50);
  const b = ownedWorld();
  b.restore(a.serialize());
  for (let i = 0; i < DOT_BACK; i++){ a.stepTick(); b.stepTick(); }
  assert.equal(a.dots.has(k), true);
  assert.equal(b.wireHash(), a.wireHash());
  assert.equal(b.serialize(), a.serialize());
  // final review T13: a pending tower energizer (towerBack) rides the
  // restore too, and comes back on the same tick in both
  const c = ownedWorld();
  const tk = towerKeys(c)[1];
  const t1 = c.tick;
  visit(c, FOE, tk);
  idle(c, 50);
  assert.equal(c.layerState.siege.towerBack[1], t1 + TOWER_BACK, "the tower energizer is not pending");
  const d = ownedWorld();
  d.restore(c.serialize());
  assert.deepEqual(d.layerState.siege.towerBack, c.layerState.siege.towerBack);
  assert.equal(d.wireHash(), c.wireHash());
  idle(c, t1 + TOWER_BACK - c.tick); idle(d, t1 + TOWER_BACK - d.tick);
  assert.notEqual(d.layerState.siege.towerBack[1], -1, "back too early after restore");
  c.stepTick(); d.stepTick();
  assert.equal(c.layerState.siege.towerBack[1], -1, "the tower energizer did not come back");
  assert.equal(d.layerState.siege.towerBack[1], -1, "the restored tower energizer did not come back");
  assert.equal(d.wireHash(), c.wireHash());
  assert.equal(d.serialize(), c.serialize());
});

test("owner eats dots but eaten not counted", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const [k1, k2] = [w.cq.start.dots[20], w.cq.start.dots[40]];
  const own = visit(w, w.ownerSeat, k1);
  assert.equal(w.dots.has(k1), false);
  assert.equal(own.score, 10);
  assert.deepEqual(s.eaten, new Array(SIEGE_SEATS).fill(0));
  assert.equal(s.dotBack.length, 1, "the owner's dot comes back too");
  idle(w, 1);
  const foe = visit(w, FOE, k2);
  assert.equal(foe.score, 10);
  assert.equal(s.eaten[FOE], 1);
  assert.equal(s.eaten.reduce((a, b) => a + b, 0), 1);
  assert.deepEqual(s.dotBack.map(e => e[0]), [k1, k2]);
});

test("conquest dots never come back", () => {
  // no ghosts: a caught hero restarts the attempt and that puts every dot
  // back — this test is about the DOT_BACK timer only
  const c = Core.createWorld({ seed: SEED, mode: "conquest", ghosts: 0 });
  c.start();
  const k = c.cq.start.dots[10];
  visit(c, 0, k);
  for (let i = 0; i < DOT_BACK + 5; i++) c.stepTick();
  assert.equal(c.dots.has(k), false);
  assert.deepEqual(c.layerState.siege.dotBack, []);
});
