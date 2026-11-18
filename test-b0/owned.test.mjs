// owned.test.mjs — B0 Task 9: commands (w.applyCmd) and the `owned` mode.
// After a conquest win the owner (seat w.ownerSeat = 0) sends {k:"own"}: the
// maze becomes a calm place (mode "owned"), ghosts walk (tpl null) and a
// touch does nothing. createWorld({mode:"conquest", owned:true}) builds such a
// maze directly; w.rebase() restarts its clock. A snapshot whose mode family
// (classic vs conquest/owned) does not fit the built world is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const { loadPlugins } = await import("../src/core/plugins.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// cq-win's script (seed 9 conquest) run just past its win tick
function winWorld(){
  const sc = scenarios.find(s => s.id === "cq-win");
  const r = runScenario(Core, { ...sc, ticks: 20 });
  assert.ok(r.winTick >= 0 && r.winTick < 20, "cq-win did not win in 20 ticks");
  assert.equal(r.world.state, "win");
  assert.equal(r.world.conquered, true);
  return r.world;
}

// test-local driver: hero i takes a random open non-reverse exit (own LCG,
// never w.rnd) so the world keeps moving
function driver(seed){
  let s = seed >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  return (w, i) => {
    const h = w.heroes[i];
    if (!h.alive) return;
    const x = Math.round(h.x / 1000), y = Math.round(h.y / 1000);
    const ex = [];
    for (let d = 0; d < 4; d++) if (w.cell(x + DIRS[d][0], y + DIRS[d][1])) ex.push(d);
    const nb = ex.filter(d => d !== (h.h + 2) % 4);
    const c = nb.length ? nb : ex;
    if (c.length) w.setWant(i, c[lcg() % c.length]);
  };
}

function rejectsUnchanged(w, seat, c){
  const before = w.serialize();
  // net protocol §6.2: applyCmd -> boolean (the why strings are gone)
  assert.equal(w.applyCmd(seat, c), false, "accepted " + JSON.stringify(c) + " from seat " + seat);
  assert.equal(w.serialize(), before, "a rejected command changed the world");
}

test("own is rejected in classic, before the win and from seat 1", () => {
  const cl = Core.createWorld({ seed: 1 });
  cl.start();
  for (let t = 0; t < 10; t++) cl.stepTick();
  rejectsUnchanged(cl, 0, { k: "own" });

  const cq = Core.createWorld({ seed: 9, mode: "conquest" });
  cq.start();
  for (let t = 0; t < 10; t++) cq.stepTick();
  assert.equal(cq.state, "play");
  rejectsUnchanged(cq, 0, { k: "own" });

  const w = winWorld();
  assert.equal(w.ownerSeat, 0);
  rejectsUnchanged(w, 1, { k: "own" });
  rejectsUnchanged(w, "0", { k: "own" });
  rejectsUnchanged(w, 0, { k: "nope" });
  rejectsUnchanged(w, 0, null);
  rejectsUnchanged(w, 0, "own");
  rejectsUnchanged(w, 0, {});
});

test("own is accepted after cq-win's script", () => {
  const w = winWorld();
  assert.ok(w.heroes[0].pow > 0, "precondition: the last tower left power on");
  assert.equal(w.applyCmd(0, { k: "own" }), true);
  assert.equal(w.mode, "owned");
  assert.equal(w.state, "play");
  assert.equal(w.msg, "");
  assert.equal(w.frt, false);
  assert.ok(w.heroes.every(h => h.pow === 0), "fright not off");
  assert.ok(w.ghosts.length > 0);
  assert.equal(w.tpl.length, w.ghosts.length);
  assert.ok(w.tpl.every(t => t === null));
  // a second own is refused (no longer conquest)
  rejectsUnchanged(w, 0, { k: "own" });
});

test("after own, 2000 ticks pass with the owner alive while ghosts touch him", () => {
  const w = winWorld();
  assert.equal(w.applyCmd(0, { k: "own" }), true);
  const fire = w.fire;
  const rows = new Map();
  // state machine Task 6: a touch is `collide hero ghost`; the row is told
  // by its calls (ownBlocksGhost = block; ownedTouchOwn / eyesPass = pass)
  w.fire = function(event, a, b, ctx){
    const calls = fire(event, a, b, ctx);
    if (event === "collide" && b === "ghost"){
      assert.equal(ctx.mode, "owned");
      assert.equal(ctx.rel, "own");
      const id = calls.map(c => c[0]).join("+") || "none";
      rows.set(id, (rows.get(id) || 0) + 1);
    }
    return calls;
  };
  const drive = driver(12345);
  for (let t = 0; t < 2000; t++){
    drive(w, 0);
    if (t % 7 === 0){                       // drop a ghost onto the owner
      const h = w.heroes[0];
      w.ghostSet(t % w.ghosts.length, h.x / 1000, h.y / 1000, h.h, 0);
    }
    w.stepTick();
    assert.ok(w.heroes[0].alive, "owner died at tick " + t);
  }
  assert.equal(w.state, "play");
  assert.equal(w.mode, "owned");
  assert.equal(w.loopErr, "");
  // siege Task 15 (spec §7.1, named contract change): the owner meets a
  // normal ghost through ownBlocksGhost (block: a wall); eyes still go to
  // ownedTouchOwn (pass). State machine Task 7: the wall probe runs on the
  // machine (machine/probe.js), not through w.fire, so only killCheck's
  // touches are counted here
  assert.ok((rows.get("block") || 0) > 100,
            "too few touches: " + JSON.stringify([...rows]));
  const calm = ["block", "pass"];
  assert.deepEqual([...rows.keys()].filter(k => !calm.includes(k)), []);
});

// siege Task 15 (spec §7.1, named contract change): a normal ghost now meets
// the siege rows (siege-ghosts.test.mjs); the calm rows keep fright (which
// owned no longer sets) and eyes
test("owned rows: no action for own and foreign, over every touch row", () => {
  const M = createMachine(loadPlugins(STD_PLUGINS).machine, DEFAULTS);
  // a powered alive hero (pow 1000): aState powered
  const calls = (keys) => M.calls("collide", "hero", "ghost",
    { aState: "powered", mode: "owned", shield: "off", tpl: "none", ...keys });
  for (const bState of ["fright", "eyes"]){
    assert.deepEqual(calls({ bState, rel: "own" }), [["pass"]], "ownedTouchOwn " + bState);
    assert.deepEqual(calls({ bState, rel: "foreign" }), [["pass"]], "ownedTouchForeign " + bState);
  }
  // conquest/classic touches still go to the old rows
  const plain = { aState: "plain", bState: "normal", shield: undefined };
  assert.deepEqual(calls({ ...plain, mode: "conquest", rel: "own" }), [["killHero", "a"], ["startCool"]]);
  assert.deepEqual(calls({ ...plain, mode: "classic", rel: "none" }), [["killHero", "a"]]);
});

test("touch ctx carries rel: none in classic, own/foreign by ownerSeat in conquest", () => {
  function relsOf(opts, victim){
    const w = Core.createWorld(opts);
    const seen = [];
    const fire = w.fire;
    w.fire = (event, a, b, ctx) => {
      if (event === "collide" && b === "ghost") seen.push([ctx.subj.a.id, ctx.rel]);
      return fire(event, a, b, ctx);
    };
    w.start();
    w.stepTick();
    const h = w.heroes[victim];
    w.ghostSet(0, h.x / 1000, h.y / 1000, h.h, 0);
    w.stepTick();
    return seen;
  }
  assert.deepEqual(relsOf({ seed: 1 }, 0)[0], [0, "none"]);
  const cq = Core.createWorld({ seed: 9, mode: "conquest" });
  assert.equal(cq.ownerSeat, 0);
  assert.equal(Core.createWorld({ seed: 1 }).ownerSeat, null);
  assert.deepEqual(relsOf({ seed: 9, mode: "conquest", nHeroes: 2 }, 0)[0], [0, "own"]);
  assert.deepEqual(relsOf({ seed: 9, mode: "conquest", nHeroes: 2 }, 1)[0], [1, "foreign"]);
});

test("owned:true creation gives an owned maze directly", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  assert.equal(w.mode, "owned");
  assert.equal(w.state, "play");
  assert.equal(w.conquered, true);
  // siege Task 12: the owned maze has its start dots back
  assert.equal(w.dots.size, w.cq.start.dots.length);
  const towers = w.layerState.towers.list;
  assert.equal(towers.length, 4);
  assert.ok(towers.every(t => t.taken));
  assert.ok(towers.every(t => !w.energ.has(t.key)), "a taken tower still in energ");
  assert.equal(w.tpl.length, w.ghosts.length);
  assert.ok(w.tpl.every(t => t === null));
  // deterministic, and no extra rnd draws over a plain conquest world
  const w2 = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  assert.equal(w2.serialize(), w.serialize());
  const cq = Core.createWorld({ seed: 9, mode: "conquest" });
  assert.equal(JSON.parse(w.serialize()).rn, JSON.parse(cq.serialize()).rn);
  // it plays: no win check re-fires in the owned maze
  const drive = driver(7);
  for (let t = 0; t < 300; t++){ drive(w, 0); w.stepTick(); }
  assert.equal(w.state, "play");
  assert.equal(w.loopErr, "");
  assert.ok(w.heroes[0].alive);
  // owned only with conquest; owned must be a boolean
  assert.throws(() => Core.createWorld({ seed: 9, owned: true }), /owned/);
  assert.throws(() => Core.createWorld({ seed: 9, mode: "conquest", owned: 1 }), /owned/);
});

test("rebase: only in owned; then serialize/restore round-trips", () => {
  const cl = Core.createWorld({ seed: 1 });
  assert.throws(() => cl.rebase(), { message: "rebase: only in owned" });
  const w = winWorld();
  assert.throws(() => w.rebase(), { message: "rebase: only in owned" });
  assert.equal(w.applyCmd(0, { k: "own" }), true);
  const drive = driver(99);
  for (let t = 0; t < 300; t++){ drive(w, 0); w.stepTick(); }
  w.rebase();
  assert.equal(w.tick, 0);
  assert.equal(w.simMs, 0);
  assert.equal(w.cq.t0, 0);
  assert.equal(w.cq.coolUntil, -1);
  const s = w.serialize();
  for (const opts of [{ seed: 9, mode: "conquest" }, { seed: 9, mode: "conquest", owned: true }]){
    const w2 = Core.createWorld(opts);
    w2.restore(s);
    assert.equal(w2.serialize(), s);
    assert.equal(w2.tickHash(), w.tickHash());
  }
  const w2 = Core.createWorld({ seed: 9, mode: "conquest" });
  w2.restore(s);
  const d1 = driver(5), d2 = driver(5);
  for (let t = 0; t < 400; t++){
    d1(w, 0); d2(w2, 0);
    w.stepTick(); w2.stepTick();
    assert.equal(w2.tickHash(), w.tickHash(), "diverged at tick " + t);
  }
  assert.equal(w2.serialize(), w.serialize());
});

test("restore refuses a snapshot whose mode family does not fit the built world", () => {
  // plugins:[] on both sides, so the layer sets match and only the mode differs
  const cl = Core.createWorld({ seed: 9, plugins: [] });
  const cq = Core.createWorld({ seed: 9, mode: "conquest", plugins: [] });
  const sCl = cl.serialize(), sCq = cq.serialize();
  assert.throws(() => cq.restore(sCl), /не пасва на свят/);
  assert.equal(cq.serialize(), sCq, "refused restore wrote into the world");
  assert.throws(() => cl.restore(sCq), /не пасва на свят/);
  assert.equal(cl.serialize(), sCl, "refused restore wrote into the world");
  // owned snapshot: fine in a conquest-built world, refused in a classic one
  const ow = Core.createWorld({ seed: 9, mode: "conquest", owned: true, plugins: [] });
  const sOw = ow.serialize();
  cq.restore(sOw);
  assert.equal(cq.mode, "owned");
  assert.equal(cq.serialize(), sOw);
  assert.throws(() => cl.restore(sOw), /не пасва на свят/);
  assert.equal(cl.serialize(), sCl);
  // and a conquest snapshot fits an owned:true world (conquest-built too)
  ow.restore(sCq);
  assert.equal(ow.mode, "conquest");
  assert.equal(ow.serialize(), sCq);
});

// final fix 4: a ghost's ci indexes w.tpl (sim.js) — a snap whose ci is not
// an integer in 0..ghosts-1 is refused before anything is restored
test("restore refuses a snap with a ghost ci out of range; the world is unchanged", () => {
  const src = Core.createWorld({ seed: 21, mode: "conquest", owned: true });
  for (let i = 0; i < 30; i++) src.stepTick([0]);
  const good = JSON.parse(src.serialize());
  const n = good.layers.actors.gh.length;
  assert.ok(n > 0);
  for (const bad of [n, 99, -1, 1.5, "0", null, undefined]) {
    const w = Core.createWorld({ seed: 21, mode: "conquest", owned: true });
    for (let i = 0; i < 5; i++) w.stepTick([0]);
    const before = w.serialize(), h0 = w.tickHash();
    const s = JSON.parse(JSON.stringify(good));
    s.layers.actors.gh[n - 1].ci = bad;
    if (bad === undefined) delete s.layers.actors.gh[n - 1].ci;
    assert.throws(() => w.restore(s), /ci/, "ci " + JSON.stringify(bad) + " accepted");
    assert.equal(w.serialize(), before, "ci " + JSON.stringify(bad) + " changed the world");
    assert.equal(w.tickHash(), h0);
  }
  // the good snap still restores
  const w = Core.createWorld({ seed: 21, mode: "conquest", owned: true });
  w.restore(good);
  assert.equal(w.tickHash(), src.tickHash());
});
