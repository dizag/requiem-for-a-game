// gates-world.test.mjs — owner 2027-01-01: the portals in a whole maze: who
// comes out, when, and that nobody is caught on the way.
import { test } from "node:test";
import assert from "node:assert/strict";

const Base = await import("./fixtures/core.mjs");
const { cellOf, shieldOn } = await import("../src/core/machine/util.js");
const { withSeen } = await import("../src/core/input-code.js");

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

// owner 2027-01-01: always straight ahead out of the centre portal, whatever
// is pressed inside it or on the way out; the keys count again outside.
// The codes go in as the players' do, with and without the junction seen.
const KEYS = { left: 1, right: 2, back: 3 };
const SEEN = { plain: () => null, seen: (w) => w.entryCell };
for (const map of MAPS) for (const [name, key] of Object.entries(KEYS)) for (const [how, cell] of Object.entries(SEEN))
  test(`${map}: "${name}" (${how}) does not turn a ship that leaves the centre portal`, () => {
    const w = make(map, { nHeroes: 1 }), h = w.heroes[0], [x, y] = w.entryCell;
    const code = withSeen(key, cell(w), w.COLS);
    w.stepTick();
    const d = h.h, cam = h.camTarget;
    assert.equal(d, 0, "ahead is north");
    for (let t = 0; cellOf(h).y > y - 2; t++){
      assert.ok(t < 200, "never left");
      assert.deepEqual([h.h, h.want, h.camTarget, h.x], [d, d, cam, x * w.SCALE], `tick ${t}`);
      w.stepTick([code]);
    }
  });

for (const map of MAPS) test(`${map}: a turn pressed in the portal that comes after the ship left does not bring it back`, () => {
  for (let late = 0; late < 16; late++){
    const w = make(map, { nHeroes: 1 }), h = w.heroes[0], [x, y] = w.entryCell;
    until(w, () => w.tick > 1 && h.rest === 0);
    for (let t = 0; t < late; t++) w.stepTick();
    const was = h.y;
    w.stepTick([withSeen(KEYS.left, w.entryCell, w.COLS)]);
    assert.ok(h.y <= was, `late ${late}: it went back`);
    assert.ok(cellOf(h).y !== y || h.x === x * w.SCALE, `late ${late}: it turned in the portal`);
  }
});

test("outside the keys count again, and in the house too once the shield is over", () => {
  const w = make(MAPS[0], { nHeroes: 1 }), h = w.heroes[0], [x, y] = w.entryCell;
  until(w, () => cellOf(h).y <= y - 2);
  w.stepTick([KEYS.left]);
  assert.equal(h.want, 3);
  until(w, () => { safe(w); return !shieldOn(w, h); });
  Object.assign(h, { x: x * w.SCALE, y: y * w.SCALE, h: 0, want: 0, moving: true });
  w.stepTick([KEYS.left]);
  assert.equal(h.h, 3);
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
