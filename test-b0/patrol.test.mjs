// patrol.test.mjs — B0 Task 10: the ghost patrol template (plugin
// src/plugins/ghost-patrol). In an owned maze the owner (seat w.ownerSeat)
// sends {k:"tpl", ghost, kind:"ghost.patrol", center, onDetect, range}
// (owner 2026-12-08: a circle of PATROL_AREA path steps, not a square): the
// ghost picks its targets in that area, and a foreign hero within `range` BFS steps is
// chased (aggressive) or fled (passive). Since siege Task 15 (spec §7.1) a
// touch is the general siege rows' call for both (a plain attacker dies); the
// passive test below checks the fleeing, and its hero is never touched.
// {k:"tplClear", ghost} removes it. A bad command is refused, nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const patrolView = await import("../src/plugins/ghost-patrol/view.js");
const { areaCells } = await import("../src/plugins/ghost-patrol/index.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];

function ownedWorld(nHeroes, seed){
  const w = Core.createWorld({ seed: seed === undefined ? 5 : seed, mode: "conquest",
                               owned: true, nHeroes });
  assert.equal(w.mode, "owned");
  assert.ok(w.ghosts.length >= 1);
  return w;
}

// test-local BFS over open cells; Map key -> steps
function bfs(w, sx, sy){
  const d = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
  for (let s = 1; fr.length; s++){
    const nx = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = key(x + dx, y + dy);
        if (!d.has(k) && w.cell(x + dx, y + dy)){ d.set(k, s); nx.push([x + dx, y + dy]); }
      }
    fr = nx;
  }
  return d;
}
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);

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

const rnOf = w => JSON.parse(w.serialize()).rn;

// net protocol §6.2: applyCmd -> boolean. The command-level reasons (not
// owned, not owner, bad ghost, bad kind) are only `false` now; a field
// reason is still the template's check() answer, asserted here.
const PATROL = loadPlugins(Core.STD_PLUGINS).templates.find(t => t.kind === "ghost.patrol");
const FIELD_WHYS = new Set(["bad center", "empty area", "bad onDetect", "bad range"]);   // owner 2026-12-08: round patrol
function rejects(w, seat, c, why){
  const before = w.serialize(), h0 = w.tickHash();
  assert.equal(w.applyCmd(seat, c), false, JSON.stringify(c));
  if (FIELD_WHYS.has(why)) assert.equal(PATROL.check(w, c), why, JSON.stringify(c));
  assert.equal(w.serialize(), before, "a rejected command changed the world");
  assert.equal(w.tickHash(), h0);
}

// siege Task 15 (spec §7.1, named contract change): the plugin has no touch
// row now; the general siege rows decide for passive and aggressive alike
test("plugin is in STD_PLUGINS and gives the touch key tpl (gTpl) and a ghostTemplate row", () => {
  // bombs spec: bombs is appended last; world map Task 2: portals after it;
  // artifacts T7: bombs is gone (an artifact);
  // artifacts Task 5: artifacts right after ghost-ambush
  assert.deepEqual(Core.STD_PLUGINS.map(p => p.id), ["core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route", "ghost-hunt", "ghost-orders", "ghost-ambush", "ghost-position", "ghost-spread", "artifacts", "portals", "mission", "spawn-shield", "tempo", "gates"]);   // owner 2026-12-08: POSITION after the ambush; maze tempo (spec 2026-12-06): + tempo, last
  const b = loadPlugins(Core.STD_PLUGINS);
  // state machine Task 16: the bundle has no dims; the template's gTpl()
  // gives the interaction key tpl
  assert.equal(b.dims, undefined);
  const patrolTpl = Core.STD_PLUGINS.find(p => p.id === "ghost-patrol").templates[0];
  assert.equal(patrolTpl.gTpl({ onDetect: "aggressive" }), "patrol-aggressive");
  // ghost types Task 2: ghost-route adds the second template answer;
  // Task 3: ghost-hunt the third; Task 4: ghost-ambush the fourth (state
  // machine Task 8: ghostTemplate rows, not ghostTarget hooks)
  assert.ok(!("ghostTarget" in b.hooks));
  const tplRows = Core.STD_PLUGINS.filter(p => p.tables && p.tables.ghostTemplate).map(p => p.id);
  // state machine Task 16: ghost-mods adds a ghostTemplate row too (the
  // ghostTags hook as ghost.tags rows)
  assert.deepEqual(tplRows, ["ghost-mods", "ghost-patrol", "ghost-route", "ghost-hunt", "ghost-ambush", "ghost-position", "ghost-spread"]);   // owner 2026-12-08: POSITION, ghost-spread (the last row: it gets the others' answer)
  assert.equal(b.hooks.legacyHash.length, 1, "ghost-patrol has no legacyHash (cqSnap stays)");
  // state machine Task 6: the touch is the interaction layer's; the template
  // is its key tpl (from the gTpl hook)
  const M = createMachine(b.machine, DEFAULTS);
  const base = { aState: "plain", mode: "owned", shield: "off", bState: "normal" };
  for (const tpl of ["patrol-aggressive", "patrol-passive"]){
    assert.deepEqual(M.calls("collide", "hero", "ghost", { ...base, rel: "foreign", tpl }),
      [["killHero", "a"]], "ghostKillsForeign");
    assert.deepEqual(M.calls("collide", "hero", "ghost", { ...base, rel: "own", tpl }),
      [["block"]], "ownBlocksGhost");
  }
  const patrol = Core.STD_PLUGINS.find(p => p.id === "ghost-patrol");
  assert.equal(patrol.tables && patrol.tables.interaction, undefined, "no patrol touch row");
});

test("patrol rejects bad params", () => {
  const w = ownedWorld(2);
  const [gx, gy] = cellOf(w.ghosts[0]);
  const ok = { k: "tpl", ghost: 0, kind: "ghost.patrol", center: [gx, gy],
               onDetect: "aggressive", range: 4 };
  // 1. not owned (classic, unwon conquest)
  const cl = Core.createWorld({ seed: 1 });
  rejects(cl, 0, ok, "not owned");
  rejects(cl, 0, { k: "tplClear", ghost: 0 }, "not owned");
  const cq = Core.createWorld({ seed: 9, mode: "conquest" });
  rejects(cq, 0, ok, "not owned");
  // 2. not owner (checked before every field)
  rejects(w, 1, ok, "not owner");
  rejects(w, "0", ok, "not owner");
  rejects(w, 1, { k: "tpl", ghost: -5, kind: "x", center: 1, onDetect: 2, range: 99 }, "not owner");
  rejects(w, 1, { k: "tplClear", ghost: 0 }, "not owner");
  // 3. bad ghost
  for (const ghost of [-1, w.ghosts.length, 0.5, "0", null, undefined]){
    rejects(w, 0, { ...ok, ghost }, "bad ghost");
    rejects(w, 0, { k: "tplClear", ghost }, "bad ghost");
  }
  // 4. bad kind
  for (const kind of ["ghost.nope", undefined, 7]) rejects(w, 0, { ...ok, kind }, "bad kind");
  // 5. bad center
  const C = w.COLS, R = w.ROWS;
  for (const center of [undefined, "1,2", [0], [0, 0, 1], [C, 1], [1, R], [-1, 0], [0, -1],
                        [0.5, 1], [1, "1"], 5, null])
    rejects(w, 0, { ...ok, center }, "bad center");
  // 6. empty area: a wall cell
  let wall = null;
  for (let y = 0; y < R && !wall; y++)
    for (let x = 0; x < C && !wall; x++) if (!w.cell(x, y)) wall = [x, y];
  rejects(w, 0, { ...ok, center: [wall[0], wall[1]] }, "empty area");
  // 7. bad onDetect
  for (const onDetect of ["angry", undefined, "", 1]) rejects(w, 0, { ...ok, onDetect }, "bad onDetect");
  // 8. bad range
  for (const range of [0, 9, 99, -1, 1.5, "3", undefined]) rejects(w, 0, { ...ok, range }, "bad range");

  // the order: the first failing check is the why
  rejects(w, 0, { ...ok, ghost: -1, kind: "x" }, "bad ghost");
  rejects(w, 0, { ...ok, kind: "x", center: [0] }, "bad kind");
  rejects(w, 0, { ...ok, center: [0], range: 0 }, "bad center");
  rejects(w, 0, { ...ok, onDetect: "x", range: 0 }, "bad onDetect");

  // accepted: stored on the ghost, no w.rnd() draw at command time
  const rn0 = rnOf(w);
  assert.deepEqual(w.applyCmd(0, ok), true);
  assert.equal(rnOf(w), rn0);
  assert.equal(w.tpl[0].kind, "ghost.patrol");
  assert.deepEqual(w.tpl[0].center, ok.center);
  assert.notEqual(w.tpl[0].center, ok.center, "center is copied, not aliased");
  assert.equal(w.tpl[0].tgt, null, "no target picked yet");
  assert.equal(w.tpl[0].onDetect, "aggressive");
  assert.equal(w.tpl[0].range, 4);
  // a second tpl replaces the first
  assert.deepEqual(w.applyCmd(0, { ...ok, onDetect: "passive", range: 2 }), true);
  assert.equal(w.tpl[0].onDetect, "passive");
  assert.equal(w.tpl[0].range, 2);
  // the template travels in the snapshot
  const w2 = ownedWorld(2);
  w2.restore(w.serialize());
  assert.deepEqual(w2.tpl[0], w.tpl[0]);
  // tplClear: back to null; on no template ok and a no-op
  assert.deepEqual(w.applyCmd(0, { k: "tplClear", ghost: 0 }), true);
  assert.equal(w.tpl[0], null);
  const s = w.serialize();
  assert.deepEqual(w.applyCmd(0, { k: "tplClear", ghost: 0 }), true);
  assert.equal(w.serialize(), s);
  assert.equal(rnOf(w), rn0);
});

// owner 2026-12-08: round patrol: the ghost is not held in the area, but its
// target (tgt) is always a cell of the area (areaCells), and it keeps moving
test("the patrol ghost's target is always a cell of its area for 2000 ticks with no foreign hero", () => {
  const w = ownedWorld(1);
  const g = w.ghosts[0];
  const [gx, gy] = cellOf(g);
  assert.ok(reachable(w, gx, gy));
  assert.deepEqual(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", center: [gx, gy],
                                   onDetect: "aggressive", range: 8 }), true);
  const area = new Set(areaCells(w, [gx, gy]));
  assert.ok(area.size > 1, "an area of more than the centre");
  const drive = driver(777);
  const seen = new Set(), tgts = new Set();
  for (let t = 0; t < 2000; t++){
    drive(w, 0);
    w.stepTick();
    const tgt = w.tpl[0].tgt;
    assert.ok(tgt === null || area.has(tgt), "target outside the area at tick " + t + ": " + tgt);
    if (tgt !== null) tgts.add(tgt);
    seen.add(key(...cellOf(g)));
  }
  assert.equal(w.loopErr, "");
  assert.equal(w.state, "play");
  assert.ok(seen.size >= 4, "the ghost barely moved: " + seen.size + " cells");
  assert.ok(tgts.size >= 2, "the ghost never picked a second target: " + tgts.size);
});

// owned, 2 heroes: ghost 0 at an open cell with a dead-end-free spot; hero 1
// (foreign) parked at BFS distance `d` facing a wall; hero 0 (owner) roams far
function chaseSetup(onDetect, d){
  for (let seed = 1; seed < 60; seed++){
    const w = ownedWorld(2, seed);
    const [gx, gy] = cellOf(w.ghosts[0]);
    if (!reachable(w, gx, gy)) continue;
    const dist = bfs(w, gx, gy);
    let spot = null;
    for (const [k, v] of dist){
      if (v !== d) continue;
      const x = (k / 1000) | 0, y = k % 1000;
      const h = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
      if (h >= 0){ spot = [x, y, h]; break; }
    }
    if (!spot) continue;
    w.energ.clear();                           // no fright, no PvP from power
    w.setPos(1, spot[0], spot[1], spot[2]);
    w.ghostSet(0, gx, gy, w.ghosts[0].h, 0);
    assert.deepEqual(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", center: [gx, gy],
                                     onDetect, range: 6 }), true);
    return { w, spot };
  }
  throw new Error("no setup found");
}
function ghostDist(w, spot){
  const [gx, gy] = cellOf(w.ghosts[0]);
  const v = bfs(w, spot[0], spot[1]).get(key(gx, gy));
  return v === undefined ? 1e9 : v;
}

test("aggressive: moves closer within 40 ticks and a touch kills hero 1", () => {
  const { w, spot } = chaseSetup("aggressive", 3);
  const d0 = ghostDist(w, spot);
  const drive = driver(4242);
  let closer = false, killedAt = -1;
  for (let t = 0; t < 40 && killedAt < 0; t++){
    drive(w, 0);
    w.stepTick();
    if (ghostDist(w, spot) < d0) closer = true;
    if (!w.heroes[1].alive) killedAt = t;
  }
  assert.ok(closer, "the aggressive ghost never got closer");
  assert.ok(killedAt >= 0, "hero 1 not killed in 40 ticks");
  assert.deepEqual(w.heroes[1].deadTo, { key: "by.ghost" });
  assert.ok(w.heroes[0].alive, "the owner is safe");
  // B0: a dead hero stays dead in owned — no cool, no reset, no over
  for (let t = 0; t < 50; t++){ drive(w, 0); w.stepTick(); }
  assert.equal(w.state, "play");
  assert.equal(w.mode, "owned");
  assert.equal(w.cq.coolUntil, -1);
  assert.equal(w.heroes[1].alive, false);
});

test("passive: increases distance and never kills", () => {
  const { w, spot } = chaseSetup("passive", 3);
  const d0 = ghostDist(w, spot);
  const drive = driver(4242);
  let farther = false;
  for (let t = 0; t < 400; t++){
    drive(w, 0);
    w.stepTick();
    if (t < 40 && ghostDist(w, spot) > d0) farther = true;
    assert.ok(w.heroes[1].alive || w.heroes[1].deadTo.key !== "by.ghost",
              "passive ghost killed hero 1 at tick " + t);
  }
  assert.ok(farther, "the passive ghost never moved away");
  assert.ok(w.heroes[1].alive);
});

test("owned: when every hero is dead the world stays in play (no cool branch)", () => {
  const w = ownedWorld(2);
  const fire = w.fire;
  // force a ghost kill on every touch, so both die
  const [cx, cy] = cellOf(w.ghosts[0]);
  w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol",
                  center: [cx, cy], onDetect: "aggressive", range: 8 });   // owner 2026-12-08: round patrol
  w.fire = (event, a, b, ctx) => (event === "collide" && b === "ghost"
    ? fire(event, a, b, { ...ctx, rel: "foreign", tpl: "patrol-aggressive" })
    : fire(event, a, b, ctx));
  const g = w.ghosts[0];
  for (let t = 0; t < 400 && w.heroes.some(h => h.alive); t++){
    for (const h of w.heroes) if (h.alive){ g.x = h.x; g.y = h.y; break; }
    w.stepTick();
  }
  assert.ok(w.heroes.every(h => !h.alive), "precondition: everyone dead");
  assert.equal(w.state, "play");
  assert.equal(w.cq.coolUntil, -1);
  for (let t = 0; t < 10; t++) w.stepTick();
  assert.equal(w.state, "play");
});

// siege Task 12 fix round 1 (I1, spec §7.1, named contract change): owned
// keeps the ghost count of the conquest — the spawn queue is emptied on own,
// so no ghost spawns there and tpl stays aligned with the ghosts
test("no ghost spawns in owned; tpl stays aligned", () => {
  const w = ownedWorld(1);
  w.dots.clear();                       // every dot eaten
  const n0 = w.ghosts.length;
  assert.deepEqual(w.spawnQueue, []);
  const drive = driver(99);
  for (let t = 0; t < 3000; t++){ drive(w, 0); w.stepTick(); }
  assert.equal(w.ghosts.length, n0);
  assert.equal(w.tpl.length, w.ghosts.length);
  // a ghost is still commandable
  const [x, y] = cellOf(w.ghosts[0]);
  assert.deepEqual(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol",
                                   center: [x, y], onDetect: "passive",
                                   range: 1 }), true);
});

test("two worlds given the same cmds at the same ticks keep equal hashes", () => {
  const mk = () => ownedWorld(2, 11);
  const a = mk(), b = mk(), c = mk();
  const [gx, gy] = cellOf(a.ghosts[0]);
  const cmds = new Map([
    [5, [0, { k: "tpl", ghost: 0, kind: "ghost.patrol", center: [gx, gy],
              onDetect: "aggressive", range: 8 }]],
    [9, [1, { k: "tpl", ghost: 1, kind: "ghost.patrol", center: [gx, gy],
              onDetect: "passive", range: 3 }]],                 // refused: not owner
    [300, [0, { k: "tpl", ghost: 1, kind: "ghost.patrol", center: [gx, gy],
                onDetect: "passive", range: 5 }]],
    [900, [0, { k: "tplClear", ghost: 0 }]],
  ]);
  const da = driver(31), db = driver(31), dc = driver(31);
  let differs = false;
  for (let t = 0; t < 1500; t++){
    const cmd = cmds.get(t);
    if (cmd){
      const ra = a.applyCmd(cmd[0], cmd[1]), rb = b.applyCmd(cmd[0], cmd[1]);
      assert.deepEqual(ra, rb);
    }
    for (let i = 0; i < 2; i++){ da(a, i); db(b, i); dc(c, i); }
    a.stepTick(); b.stepTick(); c.stepTick();
    assert.equal(a.tickHash(), b.tickHash(), "tick " + t);
    if (a.tickHash() !== c.tickHash()) differs = true;
  }
  assert.equal(a.serialize(), b.serialize());
  assert.ok(differs, "the templates changed nothing");
});

test("view: drawArea marks each cell of the area in the given colour", () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => { o[k] = v; calls.push(["set", k, v]); return true; },
  });
  patrolView.drawArea(ctx, [[2, 3], [4, 6]], "#f0a", 10);   // owner 2026-12-08: round patrol
  assert.ok(calls.some(c => c[0] === "set" && c[1] === "fillStyle" && c[2] === "#f0a"));
  const rects = calls.filter(c => c[0] === "fillRect");
  assert.equal(rects.length, 2, "a mark per cell");
  assert.deepEqual(rects[0].slice(1), [17.5, 27.5, 5, 5]);
  assert.deepEqual(rects[1].slice(1), [37.5, 57.5, 5, 5]);
  calls.length = 0;
  patrolView.drawArea(ctx, [], "#f0a", 10);
  assert.equal(calls.length, 0, "an empty area draws nothing");
});

// fix round 1: a snapshot's stored templates are vetted (template.valid via
// the ownership check) before any layer is written
test("restore refuses bad stored templates and leaves the world unchanged", () => {
  const src = ownedWorld(2);
  const [gx, gy] = cellOf(src.ghosts[0]);
  assert.equal(src.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol",
                              center: [gx, gy], onDetect: "passive",
                              range: 5 }), true);
  for (let t = 0; t < 30; t++) src.stepTick();       // a tgt gets picked
  const good = JSON.parse(src.serialize());
  const own = d => d.layers.ownership;
  let wallCell = null;
  for (let y = 0; y < src.ROWS && !wallCell; y++)
    for (let x = 0; x < src.COLS && !wallCell; x++) if (!src.cell(x, y)) wallCell = [x, y];

  const bad = [
    ["unknown kind", d => { own(d).tpl[0].kind = "ghost.nope"; }, /шаблон на страж 0: bad kind/],
    ["missing center", d => { delete own(d).tpl[0].center; }, /bad center/],
    ["non-array center", d => { own(d).tpl[0].center = "1,2"; }, /bad center/],
    ["center out of the maze", d => { own(d).tpl[0].center = [999, 1]; }, /bad center/],
    ["center in a wall", d => { own(d).tpl[0].center = wallCell; }, /empty area/],
    ["bad onDetect", d => { own(d).tpl[0].onDetect = "angry"; }, /bad onDetect/],
    ["bad range", d => { own(d).tpl[0].range = 99; }, /bad range/],
    ["bad tgt (string)", d => { own(d).tpl[0].tgt = "5005"; }, /bad tgt/],
    ["bad tgt (missing)", d => { delete own(d).tpl[0].tgt; }, /bad tgt/],
    ["not an object", d => { own(d).tpl[0] = 7; }, /bad entry/],
    ["tpl too short", d => { own(d).tpl.pop(); }, /tpl с/],
    ["tpl too long", d => { own(d).tpl.push(null); }, /tpl с/],
  ];
  for (const [name, mut, re] of bad){
    const d = JSON.parse(JSON.stringify(good));
    mut(d);
    const w = ownedWorld(2);
    for (let t = 0; t < 3; t++) w.stepTick();
    const before = w.serialize(), h0 = w.tickHash();
    assert.throws(() => w.restore(JSON.stringify(d)), re, name);
    assert.throws(() => w.restore(JSON.stringify(d)), /^Error: restore: /, name);
    assert.equal(w.serialize(), before, name + ": world changed");
    assert.equal(w.tickHash(), h0, name);
  }
  // a conquest snapshot carries no templates
  const cq = Core.createWorld({ seed: 9, mode: "conquest" });
  const dq = JSON.parse(cq.serialize());
  dq.layers.ownership.tpl = [null];
  const cqBefore = cq.serialize();
  assert.throws(() => cq.restore(JSON.stringify(dq)), /^Error: restore: tpl с 1/);
  assert.equal(cq.serialize(), cqBefore);

  // the valid snapshot still round-trips, and both worlds go on equal
  const w = ownedWorld(2);
  w.restore(src.serialize());
  assert.equal(w.serialize(), src.serialize());
  assert.equal(w.tpl[0].onDetect, "passive");
  const da = driver(5), db = driver(5);
  for (let t = 0; t < 200; t++){
    da(src, 0); db(w, 0);
    src.stepTick(); w.stepTick();
    assert.equal(w.tickHash(), src.tickHash(), "tick " + t);
  }
});
