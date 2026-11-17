// ghost-hooks.test.mjs — ghost types Task 1: the core hook points the ghost
// type plugins (patrol route, HUNT, AMBUSH) build on, and their numbers.
//  1. the five new numbers have their defaults;
//  2. ghostSpeed (‰ of the normal speed): a ghost answered 500 covers about
//     half the ground of the same run with no answer;
//  3. ghostTarget -1 = "stay on this cell": the ghost does not move;
//  4. ghostHidden true: the View marks the ghost lurk, and hidden for every
//     viewer but the owner (or the owner's commander tab);
//  5. a world with only ghost.patrol templates hashes as before the hooks.
// The hooks are driven by the test-only fixture plugin
// test-b0/fixtures/ghost-hook-plugin (one template kind per answer).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { buildView } = await import("../src/core/view.js");
const { HOOKS } = await import("../src/core/plugins.js");
const Patrol = await import("../src/plugins/ghost-patrol/index.js");
const hookPlugin = (await import("./fixtures/ghost-hook-plugin/index.js")).default;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const PLUGINS = [...Core.STD_PLUGINS, hookPlugin];

function ownedWorld(nHeroes, seed, plugins){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes,
                               plugins: plugins || PLUGINS });
  assert.equal(w.mode, "owned");
  assert.ok(w.ghosts.length >= 1);
  return w;
}

// hero i takes a random open non-reverse exit (own LCG, never w.rnd)
function driver(seed){
  let s = seed >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  return (w, i) => {
    const h = w.heroes[i];
    if (!h.alive) return;
    const [x, y] = cellOf(h);
    const ex = [];
    for (let d = 0; d < 4; d++) if (w.cell(x + DIRS[d][0], y + DIRS[d][1])) ex.push(d);
    const nb = ex.filter(d => d !== (h.h + 2) % 4);
    const c = nb.length ? nb : ex;
    if (c.length) w.setWant(i, c[lcg() % c.length]);
  };
}

test("the five ghost-type numbers have their defaults", () => {
  assert.equal(DEFAULTS.HUNT_GSPD, 850);
  assert.equal(DEFAULTS.AMBUSH_SENSE, 7);
  assert.equal(DEFAULTS.AMBUSH_CREEP, 450);
  assert.equal(DEFAULTS.AMBUSH_RANGE, 3);
  assert.equal(DEFAULTS.AMBUSH_WAKE_TICKS, 200);
});

test("the loader knows ghostSpeed and ghostHidden; ghost-patrol exports its helpers", () => {
  assert.ok(HOOKS.includes("ghostSpeed"));
  assert.ok(HOOKS.includes("ghostHidden"));
  assert.equal(typeof Patrol.bfs, "function");
  assert.equal(typeof Patrol.detect, "function");
  assert.equal(Patrol.key(3, 7), 3007);
});

// total ground (milli-cells) ghost 0 covers in `ticks` ticks with template kind
function groundCovered(kind, ticks){
  const w = ownedWorld(1, 5);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind }), true);
  const g = w.ghosts[0];
  let sum = 0;
  for (let t = 0; t < ticks; t++){
    const x0 = g.x, y0 = g.y;
    w.stepTick();
    sum += Math.abs(g.x - x0) + Math.abs(g.y - y0);
  }
  assert.equal(w.loopErr, "");
  return sum;
}

test("ghostSpeed 500: about half the ground of the same run with no answer", () => {
  const slow = groundCovered("test.slow", 200);
  const full = groundCovered("test.none", 200);
  assert.ok(full > 5000, "the ghost barely moved: " + full);
  const r = slow / full;
  assert.ok(r > 0.4 && r < 0.6, "slow/full = " + r + " (" + slow + "/" + full + ")");
});

test("ghostTarget -1: the ghost stays on its cell", () => {
  const w = ownedWorld(1, 5);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "test.stay" }), true);
  const g = w.ghosts[0];
  for (let t = 0; t < 20; t++) w.stepTick();       // to the next cell centre
  const x0 = g.x, y0 = g.y;
  assert.ok(x0 % 1000 === 0 && y0 % 1000 === 0, "not at a cell centre: " + x0 + "," + y0);
  for (let t = 0; t < 100; t++){
    w.stepTick();
    assert.deepEqual([g.x, g.y], [x0, y0], "the ghost moved at tick " + t);
  }
  assert.equal(w.loopErr, "");
});

test("ghostHidden true: lurk for everyone, hidden for all but the owner", () => {
  const w = ownedWorld(2, 5);
  assert.ok(w.ghosts.length >= 2);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "test.hide" }), true);
  const other = w.ownerSeat === 0 ? 1 : 0;
  const ex = { plugins: PLUGINS };
  const foreign = buildView(w, other, ex);
  assert.equal(foreign.ghosts[0].lurk, true);
  assert.equal(foreign.ghosts[0].hidden, true);
  const owner = buildView(w, w.ownerSeat, ex);
  assert.equal(owner.ghosts[0].lurk, true);
  assert.equal(owner.ghosts[0].hidden, false);
  // the owner's commander tab (a watcher of its own maze, Siege Task 19)
  const cmdr = buildView(w, -1, { ...ex, commander: true });
  assert.equal(cmdr.ghosts[0].hidden, false);
  for (const v of [foreign, owner, cmdr])
    for (let i = 1; i < v.ghosts.length; i++){
      assert.equal(v.ghosts[i].lurk, false);
      assert.equal(v.ghosts[i].hidden, false);
    }
});

// recorded from the unchanged code (BASE, before the hooks were added)
const PATROL_HASH_600 = 144323282;

test("a world with only ghost.patrol templates hashes as before", () => {
  const w = ownedWorld(2, 7, Core.STD_PLUGINS);
  const drive = driver(9090);
  for (let i = 0; i < w.ghosts.length; i++){
    const [gx, gy] = cellOf(w.ghosts[i]);
    const region = [Math.max(0, gx - 3), Math.max(0, gy - 3),
                    Math.min(w.COLS - 1, gx + 3), Math.min(w.ROWS - 1, gy + 3)];
    assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: i, kind: "ghost.patrol", region,
                                           onDetect: i % 2 ? "passive" : "aggressive",
                                           range: 4 }), true);
  }
  for (let t = 0; t < 600; t++){
    drive(w, 0); drive(w, 1);
    w.stepTick();
  }
  assert.equal(w.loopErr, "");
  assert.equal(w.tickHash(), PATROL_HASH_600);
});

// final fix wave M5: the new hooks of route, hunt and ambush have no say on a
// GUARD ghost (template ghost.patrol) nor on an untemplated one
test("route / hunt / ambush hooks: null / false on a GUARD and an untemplated ghost", () => {
  const w = ownedWorld(2, 7, Core.STD_PLUGINS);
  const [gx, gy] = cellOf(w.ghosts[0]);
  const region = [Math.max(0, gx - 3), Math.max(0, gy - 3),
                  Math.min(w.COLS - 1, gx + 3), Math.min(w.ROWS - 1, gy + 3)];
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.patrol", region,
                                         onDetect: "aggressive", range: 4 }), true);
  assert.equal(w.tpl[0].kind, "ghost.patrol");
  assert.equal(w.tpl[1] || null, null, "ghost 1 has no template");
  const byId = id => Core.STD_PLUGINS.find(p => p.id === id).hooks;
  const NEW = [["ghost-route", ["ghostTarget"]],
               ["ghost-hunt", ["ghostTarget", "ghostSpeed"]],
               ["ghost-ambush", ["ghostTarget", "ghostSpeed", "ghostHidden"]]];
  let n = 0;
  for (const g of [w.ghosts[0], w.ghosts[1]])
    for (const [id, hooks] of NEW)
      for (const h of hooks){
        const f = byId(id)[h];
        assert.equal(typeof f, "function", id + "." + h);
        assert.equal(f(w, g), h === "ghostHidden" ? false : null, id + "." + h + " ghost " + g.ci);
        n++;
      }
  assert.equal(n, 12);
  assert.equal(w.tpl[0].kind, "ghost.patrol", "no hook touched the GUARD entry");
});
