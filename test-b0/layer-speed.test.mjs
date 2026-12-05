// layer-speed.test.mjs — state machine Task 5: the speed layer. A hero's and
// a ghost's pace (ms per cell) and factor k (‰) come from the machine:
// machine.value("speed", "hero"|"ghost", "pace", world, subject) -> {pace, k}.
// The ghost has its own pace (config: 465 ms/cell at the start, one step
// of 11 every 40 dots, floor 280; owner 2026-12-05, was 604/14/362) and no longer follows the
// hero: it moves while no hero moves. Frozen only with no hero alive or out
// of play.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const GHOST_HUNT = (await import("../src/plugins/ghost-hunt/index.js")).default;
const GHOST_MODS = (await import("../src/plugins/ghost-mods/index.js")).default;
const { bfs: pBfs } = await import("../src/plugins/ghost-patrol/index.js");
const Orders = await import("../src/plugins/ghost-orders/index.js");

const STD = loadPlugins(Core.STD_PLUGINS).machine;
const machine = (spec = STD) => createMachine(spec, DEFAULTS);
const MACH = machine();

// a plain world: `progress` dots eaten, no mode, no templates, no orders
// (the base check hasOrder reads the layer ghostOrder through w.machine)
const fakeWorld = (over = {}, progress = 0) => ({
  SCALE: 1000, mode: "conquest", frt: false, dots: new Set([1, 2, 3]), dots0: 3 + progress,
  tpl: [null], machine: MACH, heroes: [], opts: {}, ...over,
});
const ghost = (over = {}) => ({ ci: 0, x: 9000, y: 9000, eaten: false, ...over });
const hero = (over = {}) => ({ id: 0, x: 9000, y: 9000, alive: true, pow: 0, ...over });
const ghostPace = (w, g = ghost(), m = machine()) => m.value("speed", "ghost", "pace", w, g);
const heroPace = (w, h = hero(), m = machine()) => m.value("speed", "hero", "pace", w, h);
const HUNTER = { mode: "owned", tpl: [{ kind: "ghost.hunt" }] };
// ghost 0 ordered to chase hero 0 (alive): ghost-orders' slot in the layer state
const ORDERED = { layerState: { orders: { s: [{ ev: 1, act: "chase", cell: null, hero: 0 }] } },
                  heroes: [hero({ x: 3000 })] };

test("speed: ghost base pace 465 at progress 0", () => {
  assert.deepEqual(ghostPace(fakeWorld()), { pace: 465, k: 1000 });
});

test("speed: ghost pace steps 11 every 40 dots down to 280", () => {
  const at = (p) => ghostPace(fakeWorld({}, p)).pace;
  assert.deepEqual([0, 39, 40, 80, 1000].map(at), [465, 465, 454, 443, 280]);
});

test("speed: hero pace 400→255 shape unchanged", () => {
  const at = (p) => heroPace(fakeWorld({}, p)).pace;
  // today: max(255, 400 - floor(eaten/40)*8) (owner 2026-12-05: ~25% faster)
  for (const p of [0, 39, 40, 80, 400, 680, 720, 1000])
    assert.equal(at(p), Math.max(255, 400 - ((p / 40) | 0) * 8), "progress " + p);
  assert.deepEqual(heroPace(fakeWorld()), { pace: 400, k: 1000 });
  assert.equal(heroPace(fakeWorld(), hero({ pow: 5000 })).k, DEFAULTS.HPOW);
});

test("speed: fright×hunt = 761*850/1000 ‰, order-independent", () => {
  const w = fakeWorld({ ...HUNTER, frt: true });
  assert.equal(ghostPace(w).k, 646);
  // the other key order: the frightened row after the hunt row
  const sources = STD.sources.map(({ id, layers }) => {
    if (id !== "base") return { id, layers };
    const { frightened, ...speed } = layers.speed;
    return { id, layers: { ...layers, speed } };
  });
  const last = { id: "late", layers: { speed: { frightened: STD.sources[0].layers.speed.frightened } } };
  const swapped = machine({ ...STD, sources: [...sources, last] });
  assert.equal(ghostPace(w, ghost(), swapped).k, 646);
  assert.notEqual(swapped.hash, machine().hash);
});

test("speed: onDot inactive during fright", () => {
  const dots = new Set([9 * 1000 + 9, 1, 2]);
  assert.equal(ghostPace(fakeWorld({ dots })).k, 543);
  assert.equal(ghostPace(fakeWorld({ dots, frt: true })).k, 761);
});

test("speed: hunt/rush inactive when ordered", () => {
  assert.equal(ghostPace(fakeWorld(HUNTER)).k, 850);
  assert.equal(ghostPace(fakeWorld({ ...HUNTER, ...ORDERED })).k, 1000);
  const { w, g, spots, intr } = rushSetup([3]);
  park(w, intr, spots[3]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  w.dots.clear();
  assert.equal(ghostPace(w, g, w.machine).k, 1300);
  const ev = Orders.newEvent(w, { kind: "test", by: 0, hero: intr.id });
  Orders.give(w, 0, { ev, act: "chase", cell: null, hero: intr.id });
  assert.equal(ghostPace(w, g, w.machine).k, 1000);
});

test("speed: ghost speed independent of hero power", () => {
  const off = ghostPace(fakeWorld({ heroes: [hero()] }));
  const on = ghostPace(fakeWorld({ heroes: [hero({ pow: 5000 })] }));
  assert.deepEqual(on, off);
  assert.deepEqual(on, { pace: 465, k: 1000 });
});

// ground covered by all live ghosts over `ticks` ticks with no input
function ghostGround(w, ticks){
  let sum = 0;
  for (let t = 0; t < ticks; t++){
    const before = w.ghosts.map((g) => [g.x, g.y]);
    w.stepTick([0]);
    w.ghosts.forEach((g, i) => { sum += Math.abs(g.x - before[i][0]) + Math.abs(g.y - before[i][1]); });
  }
  return sum;
}

test("speed: ghost moves while no hero moves (no-freeze)", () => {
  const w = Core.createWorld({ seed: 3, nHeroes: 1 });
  w.start();
  // park the hero facing a wall: it stops and stays stopped (no input)
  const [hx, hy] = cellOf(w.heroes[0]);
  const spot = [...pBfs(w, hx, hy, null, Infinity).keys()]
    .map((k) => [(k / 1000) | 0, k % 1000])
    .map(([x, y]) => [x, y, DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy))])
    .find(([x, y, d]) => d >= 0 && reachable(w, x, y));
  w.setPos(0, spot[0], spot[1], spot[2]);
  w.stepTick([0]);
  assert.ok(w.heroes.every((h) => !h.moving), "the hero stands");
  assert.ok(ghostGround(w, 40) > 0, "no ghost moved in 40 ticks without input");
  assert.equal(w.loopErr, "");
});

test("speed: still frozen when no hero alive / not in play", () => {
  const idle = Core.createWorld({ seed: 3, nHeroes: 1 });       // "ready": not in play
  assert.notEqual(idle.state, "play");
  assert.equal(ghostGround(idle, 40), 0);
  const dead = Core.createWorld({ seed: 3, nHeroes: 1 });
  dead.start();
  for (const h of dead.heroes){ h.alive = false; h.moving = false; }
  assert.equal(ghostGround(dead, 40), 0);
});

test("speed: plugin rows live with their plugin; ghost-hunt needs ghost-mods (rush)", () => {
  assert.deepEqual(Object.keys(GHOST_HUNT.tables.states), ["hunt", "hunter"]);
  // state machine Task 16: ghost-mods also has modTagged (the ghostTags hook as rows)
  assert.deepEqual(Object.keys(GHOST_MODS.tables.states), ["rush", "modTagged"]);
  assert.ok(GHOST_HUNT.tables.speed.hunt && GHOST_MODS.tables.speed.rush);
  assert.equal(GHOST_HUNT.hooks.ghostSpeed, undefined);
  assert.equal(GHOST_MODS.hooks.ghostSpeed, undefined);
  assert.throws(() => loadPlugins([GHOST_HUNT]), /\brush\b/);
  loadPlugins([GHOST_MODS, GHOST_HUNT]);
  loadPlugins([]);                                   // core alone loads
});

// ---- ruling 3: rushNear parity on a real owned world ---------------------
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const cellOf = (m) => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

// owned, 2 heroes, ghost 0 a HUNT ghost at a reachable cell; spots[d] = a
// reachable cell exactly d BFS steps from it, facing a wall
function rushSetup(ds){
  for (let seed = 1; seed < 120; seed++){
    const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2 });
    const g = w.ghosts[0];
    const [gx, gy] = cellOf(g);
    if (g.ci !== 0 || !reachable(w, gx, gy)) continue;
    const dist = pBfs(w, gx, gy, null, Infinity);
    const spots = {};
    for (const d of ds)
      for (const [k, v] of dist){
        const x = (k / 1000) | 0, y = k % 1000;
        if (v !== d || !reachable(w, x, y)) continue;
        const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
        if (h >= 0){ spots[d] = [x, y, h]; break; }
      }
    if (ds.some((d) => !spots[d])) continue;
    w.ghostSet(0, gx, gy, g.h, 0);
    assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
    const intr = w.heroes.find((h) => h.id !== w.ownerSeat);
    return { w, g, spots, intr };
  }
  throw new Error("no rush setup found");
}
const park = (w, h, s) => w.setPos(h.id, s[0], s[1], s[2]);

test("speed: rushNear parity — the rush state is today's RUSH, in and out of range", () => {
  const range = DEFAULTS.RUSH_RANGE;
  const { w, g, spots, intr } = rushSetup([range, range + 1]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  const inRush = () => w.machine.states(w, g).includes("rush");
  // today's RUSH: owned, mod rush, live ghost, no fright, an intruder (alive,
  // not the owner, not on power) within RUSH_RANGE BFS steps
  const today = () => {
    const [gx, gy] = cellOf(g);
    const dist = pBfs(w, gx, gy, null, range);
    return !g.eaten && !w.frt && w.heroes.some((h) => h.alive && h.id !== w.ownerSeat &&
      !(h.pow > 0) && dist.has(cellOf(h)[0] * 1000 + cellOf(h)[1]));
  };
  park(w, intr, spots[range]);
  assert.equal(today(), true);
  assert.equal(GHOST_MODS.checks.rushNear(w, g), true);
  assert.equal(inRush(), true);
  const dot = w.machine.states(w, g).includes("onDot");
  assert.equal(w.machine.value("speed", "ghost", "pace", w, g).k, dot ? (543 * 1300 / 1000) | 0 : 1300);
  park(w, intr, spots[range + 1]);
  assert.equal(today(), false);
  assert.equal(GHOST_MODS.checks.rushNear(w, g), false);
  assert.equal(inRush(), false);
  assert.ok(w.machine.states(w, g).includes("hunt"));
});
