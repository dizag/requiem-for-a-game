// ghost-hooks.test.mjs — ghost types Task 1: the core hook points the ghost
// type plugins (patrol route, HUNT, AMBUSH) build on, and their numbers.
//  1. the ghost-type numbers have their defaults;
//  2. a plugin speed row (state machine Task 5: the ghostSpeed hook is gone,
//     a plugin adds a state and a "speed" layer row): a ghost at 543 ‰ covers
//     about half the ground of the same run without the row;
//  3. a template aim of -1 = "stay on this cell" (state machine Task 8: the
//     layer ghostTemplate, was the ghostTarget hook): the ghost does not move;
//  4. ghostTags: w.ghostTags(g) is the union of every plugin's lists (owned +
//     templated only; state machine Task 16: the rows of the layer
//     ghostTemplate at ghost.tags, was the hook ghostTags); a "stealth" tag
//     keeps the ghost off every minimap but
//     the owner's (or the owner's commander tab), and the canvas renderer
//     still draws it in the maze for every viewer;
//  5. a world with only ghost.patrol templates hashes as before the hooks.
// The hooks and rows are driven by the test-only fixture plugin
// test-b0/fixtures/ghost-hook-plugin (one template kind per answer).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
// maps are data: an owned world on a map starts 1 ghost (the generated
// mazes started 2), so the worlds that use two ghosts pass ghosts: 2
const { DEFAULTS } = await import("../src/config/numbers.js");
const { buildView } = await import("../src/core/view.js");
const { HOOKS } = await import("../src/core/plugins.js");
const Patrol = await import("../src/plugins/ghost-patrol/index.js");
const hookPlugin = (await import("./fixtures/ghost-hook-plugin/index.js")).default;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const PLUGINS = [...Core.STD_PLUGINS, hookPlugin];
// state machine Task 16: an inline probe that tags ghost `ci` with `tags`,
// through a ghostTemplate row at ghost.tags (was the hook ghostTags)
const tagProbe = (ci, tags) => ({ id: "tag-probe", version: 1, layers: [], kinds: [], templates: [],
  hooks: {},
  tables: { states: { probeTagged: ["probeCi"] },
            ghostTemplate: { probeTagged: { ghost: { tags: [["probeTags"]] } } } },
  methods: { probeTags: (acc) => [...(acc ?? []), ...tags] },
  checks: { probeCi: (w, g) => g.ci === ci } });

function ownedWorld(nHeroes, seed, plugins){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, ghosts: 2, nHeroes,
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

// ambush-pincer Task 4: the stalker's SENSE / CREEP / WAKE_TICKS went; the
// commander's JOIN / ESCAPE / REST came (follow-up 3: JOIN went again)
test("the ghost-type numbers have their defaults", () => {
  assert.equal(DEFAULTS.HUNT_GSPD, 850);
  assert.equal(DEFAULTS.AMBUSH_RANGE, 3);
  assert.equal("AMBUSH_JOIN" in DEFAULTS, false, "follow-up 3: every living ghost joins, no radius");
  assert.equal(DEFAULTS.AMBUSH_ESCAPE, 12);
  assert.equal(DEFAULTS.AMBUSH_REST, 200);
});

// state machine Task 5: ghostSpeed is no longer a hook (speed is the machine's
// "speed" layer; a plugin brings its rows in `tables`); Task 16: nor is
// ghostTags (the ghostTemplate layer's ghost.tags rows)
test("the loader knows neither ghostTags nor ghostSpeed; ghost-patrol exports its helpers", () => {
  assert.ok(!HOOKS.includes("ghostSpeed"));
  assert.ok(!HOOKS.includes("ghostTags"));
  assert.equal(typeof Patrol.bfs, "function");
  assert.equal(typeof Patrol.detect, "function");
  assert.equal(Patrol.key(3, 7), 3007);
});

// total ground (milli-cells) ghost 0 covers in `ticks` ticks with template kind.
// bombs (2026-11-18): seed 5 -> 1. The bomb box's draws at attempt tick 0
// (Ruling 5) shift the wander values; on seed 5 the free ghost (test.none)
// then spends twice as many ticks on dot cells, where ghosts.onDot.speed
// slows it to the same 543 per mille, so its ground fell 14457 -> 13300 and
// slow/full rose to 0.639. The slow ghost is untouched (8498 both ways, 45
// milli-cells a tick = 543 per mille of 83). Before bombs seed 5 gave
// slow/full 8498/14457 = 0.588. Seed 1 keeps the free ghost mostly off the
// dots: slow/full 8673/15976 = 0.543.
// artifacts Task 8: seed 1 -> 2. The floor spawn schedule draws at attempt
// tick 0 (1 pickType draw + 2 a try), the wander values shift and on seed 1
// the free ghost's ground fell 15976 -> 14296 (slow/full 0.607). Seed 2:
// slow/full 8597/15809 = 0.544.
const SPEED_SEED = 2;
function groundCovered(kind, ticks){
  const w = ownedWorld(1, SPEED_SEED);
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

test("a plugin speed row at 543 ‰: about half the ground of the same run without it", () => {
  const slow = groundCovered("test.slow", 200);
  const full = groundCovered("test.none", 200);
  assert.ok(full > 5000, "the ghost barely moved: " + full);
  const r = slow / full;
  assert.ok(r > 0.4 && r < 0.6, "slow/full = " + r + " (" + slow + "/" + full + ")");
});

test("ghostTemplate -1: the ghost stays on its cell", () => {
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

test("ghostTags: a tagged ghost is off the foreign minimap only; the owner sees it all", () => {
  const w = ownedWorld(2, 5);
  assert.ok(w.ghosts.length >= 2);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "test.tag" }), true);
  assert.deepEqual(w.ghostTags(w.ghosts[0]), ["stealth"]);
  const other = w.ownerSeat === 0 ? 1 : 0;
  const ex = { plugins: PLUGINS };
  const ALL = { maze: true, minimap: true };
  const foreign = buildView(w, other, ex);
  assert.deepEqual(foreign.ghosts[0].see, { maze: true, minimap: false });
  const owner = buildView(w, w.ownerSeat, ex);
  assert.deepEqual(owner.ghosts[0].see, ALL);
  // the owner's commander tab (a watcher of its own maze, Siege Task 19)
  const cmdr = buildView(w, -1, { ...ex, commander: true });
  assert.deepEqual(cmdr.ghosts[0].see, ALL);
  for (const v of [foreign, owner, cmdr])
    for (let i = 1; i < v.ghosts.length; i++) assert.deepEqual(v.ghosts[i].see, ALL);
});

// ghost modifiers Task 3: w.ghostTags(g) is the union of every plugin's
// tag list (plugin order, no repeats; no row = none), asked only in owned
// for a templated ghost (state machine Task 16: ghostTemplate rows)
test("ghostTags: the union of every plugin's lists, owned + templated only", () => {
  const probe = tagProbe(0, ["stealth", "probe"]);
  const w = ownedWorld(2, 5, [...PLUGINS, probe]);
  assert.ok(w.ghosts.length >= 2);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "test.tag" }), true);
  assert.deepEqual(w.ghostTags(w.ghosts[0]), ["stealth", "probe"], "union, no repeats");
  assert.deepEqual(w.ghostTags(w.ghosts[1]), [], "no template: no tags");
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "test.none" }), true);
  assert.deepEqual(w.ghostTags(w.ghosts[1]), [], "no tag row holds: no tags");
  const cq = Core.createWorld({ seed: 5, mode: "conquest", nHeroes: 2, plugins: [...PLUGINS, probe] });
  assert.equal(cq.mode, "conquest");
  for (const g of cq.ghosts) assert.deepEqual(cq.ghostTags(g), [], "not owned: no tags");
});

// ambush-pincer Task 4 (moved from ghost-ambush-hide.test.mjs): the
// ghostTags -> View see -> renderer path, with an inline probe tagging ghost 1
// "stealth". The real canvas renderer on a stub 2D context draws the tagged
// ghost in the maze, plainly, for the foreign viewer and for the owner (ghost
// modifiers Task 3: no ghost is hidden or faded in the maze any more).
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const RW = 460, RH = 640;
const GRAD = { addColorStop(){} };
function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      if (k === "createRadialGradient") return () => GRAD;
      if (k === "measureText") return t => ({ width: String(t).length * 7 });
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
const ASSETS = loadAssets(PIXEL_NIGHT);
function draw(v){
  const log = [];
  const cv = { width: RW, height: RH, dataset: {}, getContext: () => stubCtx(log) };
  const r = createCanvas2D({ assets: ASSETS });
  r.mount(cv);
  r.frame(v, 0);
  const g = v.ghosts.find(q => q.ci === 1);
  const p = g && r.toScreen(v, g.x, g.y);
  const on = !!p && p[0] >= 0 && p[0] <= RW && p[1] >= 0 && p[1] <= RH;
  return { log, drawn: (cv.dataset.ghosts || "").split(",").filter(Boolean), on1: on };
}

test("ghostTags stealth: the renderer draws the ghost in the maze for every viewer", () => {
  const probe = tagProbe(1, ["stealth"]);
  const w = ownedWorld(2, 5, [...Core.STD_PLUGINS, probe]);
  assert.ok(w.ghosts.length >= 2);
  w.energ.clear();                           // no fright: the colours stay plain
  const other = w.ownerSeat === 0 ? 1 : 0;
  // ghost 1 one or two cells from a viewer's hero: on that viewer's canvas
  const putNear = (seat) => {
    const [hx, hy] = cellOf(w.heroes[seat]);
    const near = [[hx, hy - 2], [hx + 2, hy], [hx, hy + 2], [hx - 2, hy],
                  [hx, hy - 1], [hx + 1, hy], [hx, hy + 1], [hx - 1, hy]]
      .find(([x, y]) => w.cell(x, y));
    assert.ok(near, "an open cell near hero " + seat);
    w.ghostSet(1, near[0], near[1], w.ghosts[1].h, 0);
  };
  // the core asks ghostTags only for a templated ghost
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.hunt" }), true);
  const col1 = PIXEL_NIGHT.palette.ghost[1];
  for (const [seat, see] of [[other, { maze: true, minimap: false }],
                             [w.ownerSeat, { maze: true, minimap: true }]]){
    putNear(seat);
    const v = buildView(w, seat, {});
    assert.deepEqual(v.ghosts[1].see, see, "seat " + seat);
    const d = draw(v);
    assert.ok(d.on1, "ghost 1 is inside seat " + seat + "'s canvas");
    assert.ok(d.drawn.includes("1"), d.drawn.join());
    assert.ok(d.log.some(e => e[0] === "=fillStyle" && e[1] === col1), "its body is drawn");
  }
});

// recorded from the unchanged code (BASE, before the hooks were added) as
// 144323282; re-recorded in state machine Task 5, which changes the ghost's
// speed on purpose (own pace 604 ms/cell, no freeze while no hero moves).
// Maps are data: re-pinned on the weave map with 2 ghosts (was 3169053121 on
// the generated maze); the same run gives 3715746166 on 02982b9, on 9df9faa
// (both with opts.layout) and on acb444f. Towers from T (the map's corner
// o cells are T, findTowers gone): the towers moved, so re-pinned again
// (was 3715746166); the old trees cannot read T.
// bombs (2026-11-18): 767286544 -> 161780951. The bombs layer runs in owned
// too (Ruling 1); its box schedule draws at attempt tick 0 after the
// energizer (Ruling 5: 7 tries here, 14 draws), so every later wander value
// shifts and the ghosts' paths differ. No hero takes a box, nobody drops (the
// driver only steers), both heroes live, loopErr empty; the same run without
// the bombs plugin still gives 767286544.
// artifacts Task 2 (every hero's hp is in tickHash): 161780951 -> 3419423979,
// the hash string now carries each hero's hp.
// artifacts Task 7: the bombs plugin and its box schedule are gone (no box
// draws at attempt tick 0): 3419423979 -> 329481684.
// artifacts Task 8: the floor spawn schedule draws at attempt tick 0 (1
// pickType draw + 2 a placement try), so every later wander value shifts:
// 329481684 -> 2518273390. loopErr empty.
// owner 2026-12-05 (ghost pace 604 -> 465): 2518273390 -> 92001167.
// owner 2026-12-08: round patrol (centre templates, area target, personalities): 92001167 -> 935213050.
// owner 2026-12-08: the ghosts keep apart (plugin ghost-spread: each patrol ghost walks its
// own way to its target and the one right behind another is slower): 935213050 -> 583541486.
const PATROL_HASH_600 = 583541486;

test("a world with only ghost.patrol templates hashes as before", () => {
  const w = ownedWorld(2, 7, Core.STD_PLUGINS);
  const drive = driver(9090);
  for (let i = 0; i < w.ghosts.length; i++){
    const [gx, gy] = cellOf(w.ghosts[i]);
    const center = [gx, gy];   // owner 2026-12-08: round patrol (center = the ghost's cell)
    assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: i, kind: "ghost.patrol", center,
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

// final fix wave M5: route, hunt and ambush have no say on a GUARD ghost
// (template ghost.patrol) nor on an untemplated one. State machine Task 8:
// their answers are ghostTemplate rows (states router, hunter, homeEdge /
// homeFar), not ghostTarget hooks; none of those states is on for either ghost
test("route / hunt / ambush rows: off on a GUARD and an untemplated ghost", () => {
  const w = ownedWorld(2, 7, Core.STD_PLUGINS);
  const [gx, gy] = cellOf(w.ghosts[0]);
  const center = [gx, gy];   // owner 2026-12-08: round patrol (center = the ghost's cell)
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.patrol", center,
                                         onDetect: "aggressive", range: 4 }), true);
  assert.equal(w.tpl[0].kind, "ghost.patrol");
  assert.equal(w.tpl[1] || null, null, "ghost 1 has no template");
  const byId = id => Core.STD_PLUGINS.find(p => p.id === id);
  const NEW = [["ghost-route", ["router"], []],
               ["ghost-hunt", ["hunter"], []],
               // state machine Task 9: its old onTick is a timers row (ambushClock)
               // ghost command Task 3: the radar layer's old-snap upgrade (addRadar)
               ["ghost-ambush", ["homeEdge", "homeFar"], ["upgradeSnap"]]];
  let n = 0;
  for (const [id, states, hooks] of NEW){
    const p = byId(id);
    assert.deepEqual(Object.keys(p.hooks).sort(), hooks, id + " hooks");
    for (const st of states){
      assert.ok(p.tables.ghostTemplate[st], id + " has a ghostTemplate row for " + st);
      for (const g of [w.ghosts[0], w.ghosts[1]]){
        assert.ok(!w.machine.states(w, g).includes(st), id + " state " + st + " on ghost " + g.ci);
        n++;
      }
    }
  }
  assert.equal(n, 8);
  assert.equal(w.machine.value("ghostTemplate", "ghost", "aim", w, w.ghosts[1]) ?? null, null,
               "no aim for the untemplated ghost");
  // state machine Task 5: hunt speed is the machine's "hunt" state now
  for (const g of [w.ghosts[0], w.ghosts[1]])
    assert.ok(!w.machine.states(w, g).includes("hunt"), "hunt state on ghost " + g.ci);
  assert.equal(w.tpl[0].kind, "ghost.patrol", "no row touched the GUARD entry");
});

// ---------------------------------------------------------------------------
// ambush-pincer Task 1: the controller's core points. An order is asked
// first for an owned ghost (before the template); onTplSet(w, ghost) fires
// after the owner's template for a ghost changed (w.tplSet). State machine
// Task 8: the order is the layer ghostOrder (was the ghostOrder hook), so a
// probe brings a state "probeOrdered" (orderable and its answer not null) and
// its ghostOrder row; the template's answer is the layer ghostTemplate. Each
// test builds an owned world with an inline probe plugin after the STD plugins.

// a probe plugin: `answer(w, g)` -> cell key / -1 / -2 / null is its order;
// `hooks` its other hooks (onTplSet)
const probeOf = (answer, hooks = {}) => ({
  id: "order-probe", version: 1, layers: [], kinds: [], templates: [], hooks,
  tables: { states: { probeOrdered: ["orderable", "probeHasOrder"] },
            ghostOrder: { probeOrdered: { ghost: { order: [["probeOrder"]] } } } },
  methods: { probeOrder: (acc, { world, subject }) => answer(world, subject) },
  checks: { probeHasOrder: (w, g) => answer(w, g) !== null },
});
// a spy plugin (after the STD plugins): records, by ghost index, every time a
// ghost's template target is asked (its state "spySeen" = every owned ghost;
// its row passes the answer before it on unchanged)
function spyPlugin(){
  const calls = { ghostTarget: [] };
  const plugin = { id: "order-spy", version: 1, layers: [], kinds: [], templates: [], hooks: {},
                   tables: { states: { spySeen: ["owned"] },
                             ghostTemplate: { spySeen: { ghost: { target: [["spyTarget"]] } } } },
                   methods: { spyTarget: (acc, { subject }) => { calls.ghostTarget.push(subject.ci); return acc; } } };
  return { plugin, calls };
}
// the STD plugins with ghost-hunt's huntIntruder (its aim and target method)
// wrapped to record calls (ghost-hunt answers for a hunt ghost)
function wrappedStd(){
  const calls = { ghostTarget: [] };
  const list = Core.STD_PLUGINS.map(p => {
    if (p.id !== "ghost-hunt") return p;
    const f = p.methods.huntIntruder;
    const huntIntruder = (acc, env, ...a) => { calls.ghostTarget.push(env.subject.ci); return f(acc, env, ...a); };
    return { ...p, methods: { ...p.methods, huntIntruder } };
  });
  return { list, calls };
}
const ownedWith = (seed, plugins) => ownedWorld(2, seed, plugins);
// a cell key (x*1000+y) exactly `far` steps (BFS over open cells) from
// (gx,gy); the first such cell in BFS order
function farCell(w, gx, gy, far){
  const seen = new Set([gx * 1000 + gy]);
  let ring = [[gx, gy]];
  for (let d = 0; d < far; d++){
    const next = [];
    for (const [x, y] of ring)
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = nx * 1000 + ny;
        if (!w.cell(nx, ny) || seen.has(k)) continue;
        seen.add(k); next.push([nx, ny]);
      }
    ring = next;
  }
  if (!ring.length) throw new Error("no cell " + far + " steps away");
  return ring[0][0] * 1000 + ring[0][1];
}
const keyCell = k => [(k / 1000) | 0, k % 1000];
// step until ghost gi stands on cell key K (bound ticks); each(t) per tick
function stepUntilOn(w, gi, K, bound, each){
  for (let t = 0; t < bound; t++){
    w.stepTick();
    if (each) each(t);
    const [x, y] = cellOf(w.ghosts[gi]);
    if (x * 1000 + y === K) return t;
  }
  return -1;
}

// state machine Task 8: ghostOrder and ghostTarget are layers, not hooks
test("the loader knows onTplSet; ghostOrder / ghostTarget are layers now", () => {
  assert.ok(!HOOKS.includes("ghostOrder"));
  assert.ok(!HOOKS.includes("ghostTarget"));
  assert.ok(HOOKS.includes("onTplSet"));
  const orders = Core.STD_PLUGINS.find(p => p.id === "ghost-orders");
  assert.ok(Object.keys(orders.tables.ghostOrder).length > 0, "ghost-orders brings ghostOrder rows");
  assert.throws(() => Core.createWorld({ seed: 5, mode: "conquest", owned: true, ghosts: 2, nHeroes: 2,
    plugins: [...Core.STD_PLUGINS, { ...probeOf(() => null), tables: {},
                                     hooks: { ghostOrder: () => null } }] }));
});

test("ghostOrder steers an untemplated ghost", () => {
  let K = null;
  const probe = probeOf((w, g) => (g.ci === 0 && K !== null ? K : null));
  const w = ownedWith(5, [...Core.STD_PLUGINS, probe]);
  const [gx, gy] = cellOf(w.ghosts[0]);
  K = farCell(w, gx, gy, 8);
  assert.equal(w.tpl[0], null);
  const t = stepUntilOn(w, 0, K, 400, () => assert.equal(w.tpl[0], null));
  assert.ok(t >= 0, "ghost 0 never reached the ordered cell");
  assert.deepEqual(cellOf(w.ghosts[0]), keyCell(K));
  assert.equal(w.tpl[0], null);
  assert.equal(w.loopErr, "");
});

test("ghostOrder beats the template and gives normal speed", () => {
  let K = null;
  const probe = probeOf((w, g) => (g.ci === 0 && K !== null ? K : null));
  const std = wrappedStd();
  const spy = spyPlugin();
  const w = ownedWith(5, [...std.list, spy.plugin, probe]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  const [gx, gy] = cellOf(w.ghosts[0]);
  K = farCell(w, gx, gy, 12);
  // state machine Task 5: "normal speed" = the hunt state is off while ordered
  // (was: the ghostSpeed hooks are not asked for ghost 0)
  let hunted = 0;
  const g0 = w.ghosts[0];
  assert.ok(stepUntilOn(w, 0, K, 400, () => { if (w.machine.states(w, g0).includes("hunt")) hunted++; }) >= 0,
            "ghost 0 never reached the ordered cell");
  assert.deepEqual(cellOf(w.ghosts[0]), keyCell(K));
  assert.equal(hunted, 0, "the hunt state was on for ordered ghost 0");
  assert.equal(w.machine.value("speed", "ghost", "pace", w, g0).k === DEFAULTS.HUNT_GSPD, false);
  assert.ok(!std.calls.ghostTarget.includes(0), "hunt ghostTarget was asked for ghost 0");
  assert.equal(w.tpl[0].kind, "ghost.hunt", "the template stays");
  assert.equal(w.loopErr, "");
});

test("ghostOrder speed: an ordered hunt ghost moves at the normal speed", () => {
  function ground(withOrder){
    const probe = probeOf((w, g) => (withOrder && g.ci === 0 ? -2 : null));
    // seed 3: on the weave map seed 5 gives 0.92 (the ordered ghost 0 stands
    // still more ticks: the route, not the speed); seeds 1-4 and 6 give 0.85
    const w = ownedWith(3, [...Core.STD_PLUGINS, probe]);
    assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
    const g = w.ghosts[0];
    let sum = 0;
    for (let t = 0; t < 200; t++){
      const x0 = g.x, y0 = g.y;
      w.stepTick();
      sum += Math.abs(g.x - x0) + Math.abs(g.y - y0);
    }
    assert.equal(w.loopErr, "");
    return sum;
  }
  const ordered = ground(true), hunt = ground(false);
  const r = hunt / ordered;
  const want = DEFAULTS.HUNT_GSPD / 1000;
  assert.ok(Math.abs(r - want) < 0.05, "hunt/ordered = " + r + " (" + hunt + "/" + ordered + ")");
});

test("-1 from ghostOrder holds the ghost", () => {
  let K = null;
  const probe = probeOf((w, g) => {
    if (g.ci !== 0 || K === null) return null;
    const [x, y] = cellOf(g);
    return x * 1000 + y === K ? -1 : K;
  });
  const w = ownedWith(5, [...Core.STD_PLUGINS, probe]);
  const [gx, gy] = cellOf(w.ghosts[0]);
  K = farCell(w, gx, gy, 8);
  assert.ok(stepUntilOn(w, 0, K, 400) >= 0, "ghost 0 never reached the ordered cell");
  for (let t = 0; t < 60; t++){
    w.stepTick();
    assert.deepEqual(cellOf(w.ghosts[0]), keyCell(K), "ghost 0 left K at tick " + t);
  }
  assert.equal(w.loopErr, "");
});

test("-2 from ghostOrder roams and ignores the template", () => {
  const probe = probeOf((w, g) => (g.ci === 0 ? -2 : null));
  const std = wrappedStd();
  const spy = spyPlugin();
  const w = ownedWith(5, [...std.list, spy.plugin, probe]);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  // an intruder in sight: ghost-hunt alone would have a target for ghost 0
  assert.notEqual(w.machine.value("ghostTemplate", "ghost", "aim", w, w.ghosts[0]) ?? null, null,
                  "no intruder in sight");
  std.calls.ghostTarget.length = 0;
  let changes = 0, last = cellOf(w.ghosts[0]).join();
  for (let t = 0; t < 100; t++){
    w.stepTick();
    const c = cellOf(w.ghosts[0]).join();
    if (c !== last){ changes++; last = c; }
  }
  assert.ok(changes >= 5, "ghost 0 changed cell only " + changes + " times");
  assert.ok(!spy.calls.ghostTarget.includes(0), "spy ghostTarget was asked for ghost 0");
  assert.ok(!std.calls.ghostTarget.includes(0), "hunt ghostTarget was asked for ghost 0");
  assert.equal(w.loopErr, "");
});

test("no order: same rnd draws and tickHash as without the probe", () => {
  const probe = probeOf(() => null, { onTplSet: () => {} });
  const a = ownedWith(7, Core.STD_PLUGINS);
  const b = ownedWith(7, [...Core.STD_PLUGINS, probe]);
  for (const w of [a, b])
    assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  const da = driver(4242), db = driver(4242);
  for (let t = 0; t < 600; t++){
    da(a, 0); da(a, 1); db(b, 0); db(b, 1);
    a.stepTick(); b.stepTick();
    assert.equal(b.tickHash(), a.tickHash(), "tickHash differs at tick " + t);
  }
  assert.equal(JSON.parse(b.serialize()).rn, JSON.parse(a.serialize()).rn);
  assert.equal(a.loopErr, "");
  assert.equal(b.loopErr, "");
});

test("tplSet fires onTplSet once per command", () => {
  const seen = [];
  const probe = probeOf(() => null, { onTplSet: (w, ghost) => { seen.push(ghost); } });
  const w = ownedWith(5, [...Core.STD_PLUGINS, probe]);
  assert.ok(w.ghosts.length >= 2);
  assert.equal(typeof w.tplSet, "function");
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 1, kind: "ghost.hunt" }), true);
  assert.equal(w.tpl[1].kind, "ghost.hunt");
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tplClear", ghost: 1 }), true);
  assert.deepEqual(seen, [1, 1]);
  assert.equal(w.tpl[1], null);
});
