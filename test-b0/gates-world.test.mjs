// gates-world.test.mjs — owner 2027-01-01: the portals in a whole maze: who
// comes out, when, and that nobody is caught on the way.
import { test } from "node:test";
import assert from "node:assert/strict";

const Base = await import("./fixtures/core.mjs");
const { cellOf, shieldOn } = await import("../src/core/machine/util.js");

const MAPS = ["maze-28x31-portals", "weave-50x70-portals"];
const NUMBERS = { GATE_OPEN: 30, GATE_GAP: 20, GATE_HOLD: 20, GATE_MAX_WAIT: 120, GATE_BURST: 10,
                  GATE_CLEAR: 2, SPAWN_SHIELD: 60 };
const make = (map = MAPS[0], opts = {}) => {
  const w = Base.onMap(map).createWorld({ seed: 2, mode: "conquest", nHeroes: 3, ...opts,
                                          numbers: { ...NUMBERS, ...opts.numbers } });
  w.start();
  return w;
};
const line = (w) => w.layerState.gates.line;
const waits = (w, ship, id) => line(w).some((e) => e.ship === ship && e.id === id);
const same = (o, [x, y]) => { const c = cellOf(o); return c.x === x && c.y === y; };
const until = (w, ok, max = 2000) => {
  for (let t = 0; t < max; t++){ if (ok()) return t; w.stepTick(); }
  throw new Error("never");
};
// far from everything: the ship stays alive whatever the guards do
const safe = (w) => { for (const h of w.heroes) if (h.alive) h.pow = 1e9; };

for (const map of MAPS) test(`${map}: ships come out one by one, then the guards, once the shield is over`, () => {
  const w = make(map), out = [], on = [];
  const before = { s: new Set(), g: new Set() };
  let lastShip = -1, firstGuard = -1;
  for (let t = 1; t <= 400; t++){
    w.stepTick();
    for (const h of w.heroes) if (!waits(w, true, h.id) && !before.s.has(h.id)){ before.s.add(h.id); out.push(t); lastShip = t; }
    w.ghosts.forEach((g, i) => { if (!waits(w, false, i) && !before.g.has(i)){ before.g.add(i); if (firstGuard < 0) firstGuard = t; } });
    on.push(w.layerState.gates.at[Object.keys(w.layerState.gates.at)[0]]?.on || 0);
  }
  assert.deepEqual(out, [31, 51, 71]);
  assert.ok(firstGuard - lastShip >= NUMBERS.SPAWN_SHIELD + NUMBERS.GATE_OPEN, `${firstGuard} ${lastShip}`);
  assert.equal(on[0], 1);
  assert.equal(w.loopErr || 0, 0);
});

test("a waiting ship stands still, is out of reach, and keeps its full shield for later", () => {
  const w = make();
  for (let t = 0; t < 25; t++){ for (const h of w.heroes) w.setWant(h.id, t % 4); w.stepTick(); }   // keys pressed meanwhile
  for (const h of w.heroes){
    assert.ok(same(h, w.entryCell)); assert.equal(h.moving, false); assert.equal(shieldOn(w, h), true);
  }
  const h = w.heroes[0];
  until(w, () => !waits(w, true, 0));
  const t0 = w.tick;
  until(w, () => !shieldOn(w, h) || !h.alive);
  assert.ok(Math.abs(w.tick - t0 - NUMBERS.SPAWN_SHIELD) <= 2, String(w.tick - t0));
  assert.equal(same(h, w.entryCell), false, "it has flown off");
});

test("an eaten guard goes back to the portal and comes out after its rest", () => {
  const w = make(MAPS[0], { nHeroes: 1 });
  until(w, () => !line(w).length);
  w.ghosts[0].eaten = true; w.ghosts[0].rest = 3000;
  w.stepTick();
  assert.ok(same(w.ghosts[0], w.entryCell)); assert.ok(waits(w, false, 0));
  const t = until(w, () => { safe(w); return !waits(w, false, 0); });
  assert.ok(t >= 58 && t < 200, String(t));
  w.stepTick();
  assert.equal(w.ghosts[0].eaten, false);
});

test("nobody alive: the queue stands still; a ship that leaves is out of the line", () => {
  const w = make();
  w.stepTick();
  const n = line(w).length;
  for (const h of w.heroes) h.alive = false;
  for (let t = 0; t < 100; t++) w.stepTick();
  assert.equal(line(w).filter((e) => e.ship).length, 0);
  assert.equal(line(w).length, n - 3);
});

test("saved and restored in the middle of a series: the same hash for 300 ticks", () => {
  const a = make();
  for (let t = 0; t < 45; t++) a.stepTick();
  const b = make();
  b.restore(a.serialize());
  for (let t = 0; t < 300; t++){ a.stepTick(); b.stepTick(); assert.equal(a.wireHash(), b.wireHash(), `tick ${t}`); }
});

test("no centre portal on the map, or GATE_OPEN 0: as before", () => {
  const plain = Base.onMap("maze-28x31").createWorld({ seed: 2, mode: "conquest", nHeroes: 2, numbers: NUMBERS });
  const off = make(MAPS[0], { numbers: { GATE_OPEN: 0 } });
  for (const w of [plain, off]){
    assert.equal(w.entryCell, null);
    w.start(); w.stepTick();
    assert.equal(line(w).length, 0);
  }
});

test("a ship from a neighbour maze waits in the edge portal it came through", () => {
  const w = make(MAPS[0], { nHeroes: 1 });
  until(w, () => !line(w).length);
  const [x, y] = w.gateCells.edges[0];
  w.gateArrive(0, x, y);
  assert.equal(shieldOn(w, w.heroes[0]), true);
  const t = until(w, () => !waits(w, true, 0));
  assert.equal(t, 31);
});

test("an owned maze: the attacker and the owner both come out of the centre portal", () => {
  const w = Base.onMap(MAPS[0]).createWorld({ seed: 2, mode: "conquest", owned: true, nHeroes: 2,
                                              numbers: { ...NUMBERS, GHOSTS_OWNED: 4 } });
  w.start();
  for (const id of [0, 1]) w.applySys(id, { k: "in" });
  w.stepTick();
  for (const id of [0, 1]){ assert.ok(waits(w, true, id)); assert.ok(same(w.heroes[id], w.entryCell)); }
  const t = until(w, () => !line(w).length);
  assert.ok(t > 50, String(t));
  for (let k = 0; k < 400; k++) w.stepTick();
  assert.equal(w.loopErr || 0, 0);
  assert.ok(w.ghosts.length >= 4);
});

test("the page's view: five portals, who waits", () => {
  const w = make();
  const v = () => Base.STD_PLUGINS.find((p) => p.id === "gates").viewData(w);
  assert.equal(v().gates.length, 5);
  assert.deepEqual(v().ships, [0, 1, 2]);
  w.stepTick();
  assert.deepEqual(v().gates.map((g) => g.on), [true, false, false, false, false]);
  until(w, () => !waits(w, true, 0));
  assert.deepEqual(v().ships, [1, 2]);
});
