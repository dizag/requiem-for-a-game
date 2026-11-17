// plugins.test.mjs — B0 Task 7: plugin loader; the corner towers of conquest
// are the first plugin (spec §11). STD_PLUGINS = [towers, ghost-patrol] since Task 10.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createLayerSet } = await import("../src/core/layers/registry.js");
const { createActions } = await import("../src/core/rules/actions.js");
const { createMethods } = await import("../src/core/machine/methods.js");
// a leaf under "*" for the six interaction dims (mode rel shield aState bState tpl)
const anySix = (leaf) => [1, 2, 3, 4, 5, 6].reduce((node) => ({ "*": node }), leaf);
const towers = (await import("../src/plugins/towers/index.js")).default;

const key = (x, y) => x * 1000 + y;
const towerList = w => w.layerState.towers.list;

function runHashes(opts, n){
  const w = Core.createWorld(opts);
  w.start();
  const out = [];
  for (let t = 0; t < n; t++){ w.stepTick(); out.push(w.tickHash()); }
  return { w, out };
}

test("plugin shape is spec §11", () => {
  assert.equal(towers.id, "towers");
  assert.equal(towers.version, 1);
  for (const k of ["dims", "layers", "kinds", "templates"])
    assert.ok(Array.isArray(towers[k]), k);
  // state machine Task 6: the tower row is an interaction row of the
  // plugin's tables, its action a method
  assert.ok(towers.tables.interaction.enterCell.hero.tower);
  assert.equal(typeof towers.methods.takeTower, "function");
  for (const k of ["onCreate", "onReset", "legacyHash"])
    assert.equal(typeof towers.hooks[k], "function", k);
  // state machine Task 11: the old hook winCheck is the goals row world.pending
  assert.ok(towers.tables.goals.towersStand.world.pending);
  assert.deepEqual(towers.kinds, ["tower"]);
  assert.ok(towers.view, "view entry (adapter side)");
});

test("STD_PLUGINS = [core-cmds, towers, siege, ghost-mods, ghost-patrol, ghost-route, ghost-hunt, ghost-orders, ghost-ambush]; index exports sessionHash", () => {
  assert.deepEqual(Core.STD_PLUGINS.map(p => p.id), ["core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route", "ghost-hunt", "ghost-orders", "ghost-ambush"]);
  assert.equal(typeof Core.sessionHash, "function");
});

test("loadPlugins: merged bundle in list order", () => {
  const b = loadPlugins([towers]);
  assert.deepEqual(b.ids, ["towers@1"]);
  assert.deepEqual(b.kinds, ["tower"]);
  // the machine tables: base first, then the plugin's (state machine Task 6)
  assert.deepEqual(b.machine.sources.map(x => x.id), ["base", "towers"]);
  assert.ok(b.machine.sources[0].layers.interaction.enterCell.hero.dot, "base rows included");
  assert.ok(b.machine.sources[1].layers.interaction.enterCell.hero.tower);
  assert.deepEqual(b.layers.map(l => l.id), ["towers"]);
  assert.equal(b.hooks.legacyHash.length, 1);
  assert.ok(b.machine.methods.has("takeTower") && b.machine.methods.has("eatDot"));
  assert.deepEqual(loadPlugins([]).ids, []);
});

test("loadPlugins([towers, towers]) throws plugin twice", () => {
  assert.throws(() => loadPlugins([towers, towers]), /^Error: plugin twice: towers$/);
});

// state machine Task 6: the base row is a leaf of the interaction layer; a
// plugin leaf at the same keys is a duplicate
test("a plugin row overlapping a base row throws (T4)", () => {
  const bad = { id: "bad", version: 1, dims: [], layers: [], kinds: [], templates: [], hooks: {},
    tables: { interaction: { enterCell: { hero: { dot: anySix([["pass"]]) } } } } };
  assert.throws(() => loadPlugins([bad]), /layer .*duplicate/);
});

test("a plugin method named like a base or another plugin's method throws", () => {
  const p = (id, name) => ({ id, version: 1, dims: [], layers: [], kinds: [], templates: [],
    hooks: {}, methods: { [name]: (acc) => acc } });
  assert.throws(() => loadPlugins([p("x", "eatDot")]), /method eatDot registered twice/);
  assert.throws(() => loadPlugins([p("x", "zap"), p("y", "zap")]), /method zap registered twice/);
  const m = createMethods();
  m.register("k", (acc) => acc);
  assert.throws(() => m.register("k", (acc) => acc), /method k registered twice/);
  // the old action registry (rules/table.js, until Task 16) still refuses a name twice
  const pa = (id, name) => ({ id, version: 1, dims: [], layers: [], kinds: [], rules: [],
    actions: { [name]: () => {} }, templates: [], hooks: {} });
  assert.throws(() => loadPlugins([pa("x", "zap"), pa("y", "zap")]), /action twice: zap/);
  const a = createActions();
  a.register("k", () => {});
  assert.throws(() => a.register("k", () => {}), /action twice: k/);
});

test("sessionHash: uint32, stable, changes with the towers version", () => {
  const h1 = Core.sessionHash(loadPlugins([towers]));
  assert.equal(h1, h1 >>> 0);
  assert.equal(Core.sessionHash(loadPlugins([towers])), h1);
  const h2 = Core.sessionHash(loadPlugins([{ ...towers, version: 2 }]));
  assert.notEqual(h2, h1);
  assert.notEqual(Core.sessionHash(loadPlugins([])), h1);
});

test("worlds do not share rows: a plugin row in one world is absent in another", () => {
  const log = [];
  const spy = { id: "spy", version: 1, dims: [], layers: [], kinds: ["thing"],
    tables: { interaction: { enterCell: { hero: { thing: anySix([["spyAct"]]) } } } },
    methods: { spyAct: (acc) => { log.push(1); return acc; } }, templates: [], hooks: {} };
  const a = Core.createWorld({ seed: 1, plugins: [spy] });
  const b = Core.createWorld({ seed: 1 });
  assert.deepEqual(a.fire("enterCell", "hero", "thing"), [["spyAct"]]);
  assert.deepEqual(b.fire("enterCell", "hero", "thing"), []);
  assert.deepEqual(log, [1]);
});

test("conquest STD: towers live in the plugin's layer, not in cq", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  assert.equal(w.cq.towers, undefined);
  const T = towerList(w);
  assert.equal(T.length, 4);
  for (const t of T){ assert.equal(t.taken, false); assert.ok(w.energ.has(t.key)); }
  assert.ok("towers" in w.layerSums());
  assert.ok("towers" in JSON.parse(w.serialize()).layers);
});

test("takeTower row: entering a tower takes it with the full window", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const h = w.heroes[0], tw = towerList(w)[0];
  const calls = w.fire("enterCell", "hero", "tower", { mode: w.mode, subj: { a: h }, key: tw.key });
  assert.deepEqual(calls, [["takeTower", 8000, 100]]);
  assert.equal(tw.taken, true);
  assert.equal(w.energ.has(tw.key), false);
  assert.equal(h.pow, 8000);
  assert.equal(h.score, 100);
  assert.equal(towers.hooks.legacyHash(w), 1);
});

test("plugins: [] on conquest: no towers, win = all dots gone", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest", plugins: [] });
  assert.equal(w.layerState.towers, undefined);
  assert.equal("towers" in w.layerSums(), false);
  assert.equal(w.energ.size, 0, "no tower energizers");
  assert.ok(w.snapshot().includes("|Q0,1,-1,0"));
  w.start();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const h = w.heroes[0];
  const hx = Math.round(h.x / w.SCALE), hy = Math.round(h.y / w.SCALE);
  const d = w.DIRS.findIndex(v => w.cell(hx + v[0], hy + v[1]));
  const nx = hx + w.DIRS[d][0], ny = hy + w.DIRS[d][1];
  w.dots = new Set([key(nx, ny)]);
  w.setPos(0, hx, hy, d);
  for (let t = 0; t < 40 && w.state === "play"; t++) w.stepTick();
  assert.equal(w.state, "win");
  assert.equal(w.conquered, true);
});

test("STD conquest: all dots gone but a tower standing is not a win", () => {
  // state machine Task 11: the goals layer's state conquestCleared (was the
  // hook winCheck): every dot gone and no tower pending
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const won = () => w.machine.states(w, w, ["conquestCleared"]).length === 1;
  assert.equal(won(), false);
  w.dots = new Set();
  assert.equal(won(), false);
  for (const t of towerList(w)) t.taken = true;
  assert.equal(won(), true);
  towers.hooks.onReset(w);
  assert.ok(towerList(w).every(t => !t.taken));
});

test("classic is bit-identical with or without the towers plugin", () => {
  for (const seed of [1, 7]){
    const a = runHashes({ seed }, 300), b = runHashes({ seed, plugins: [] }, 300);
    assert.deepEqual(a.out, b.out);
    assert.equal(a.w.serialize(), b.w.serialize());
    assert.deepEqual(a.w.layerSums(), b.w.layerSums());
    assert.equal("towers" in a.w.layerSums(), false);
  }
});

test("restore refuses a snapshot with an unknown layer id (and a missing one)", () => {
  const set = createLayerSet();
  const w = Core.createWorld({ seed: 2 });
  const d = JSON.parse(w.serialize());
  assert.throws(() => set.restore(w, { ...d.layers, zz: {} }), /непознат пласт zz/);
  // conquest with towers -> conquest without: refused, world untouched
  const withT = Core.createWorld({ seed: 4, mode: "conquest" });
  const noT = Core.createWorld({ seed: 4, mode: "conquest", plugins: [] });
  const before = noT.serialize();
  assert.throws(() => noT.restore(withT.serialize()), /непознат пласт towers/);
  assert.equal(noT.serialize(), before);
  assert.throws(() => withT.restore(before), /снап без пласт towers/);
});

test("conquest restore round-trip keeps the towers", () => {
  const a = Core.createWorld({ seed: 4, mode: "conquest" });
  towerList(a)[2].taken = true;
  const b = Core.createWorld({ seed: 4, mode: "conquest" });
  b.restore(a.serialize());
  assert.deepEqual(towerList(b), towerList(a));
  assert.equal(b.tickHash(), a.tickHash());
  assert.deepEqual(b.layerSums(), a.layerSums());
});

test("towers view: pure import, draw2d draws untaken towers only", async () => {
  const view = await import(towers.view);
  assert.equal(typeof view.draw2d, "function");
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k]
    : (typeof k === "string" ? (...a) => calls.push([k, ...a]) : undefined),
    set: (o, k, v) => { o[k] = v; return true; } });
  view.draw2d(ctx, { simMs: 0, towers: [{ x: 1, y: 1, taken: false }, { x: 5, y: 5, taken: true }] },
              { cell: 24 });
  assert.equal(calls.filter(c => c[0] === "arc").length, 2, "halo + core for one tower");
});

// T8 (R2): plugins may contribute guards; a guard name used twice throws.
// State machine Task 6: the base has no guards any more (heroPowered is the
// state powered, its check heroPow); the old guard registry stays for
// plugins until Task 16, and a plugin check named like a base one throws.
test("plugin guards: registered per bundle; a name twice throws", () => {
  const p = (id, gname, rows = []) => ({ id, version: 1, dims: [], layers: [], kinds: [],
    rules: rows, actions: {}, guards: { [gname]: () => true }, templates: [], hooks: {} });
  assert.throws(() => loadPlugins([p("x", "g1"), p("y", "g1")]), /guard twice: g1/);
  const chk = { id: "c", version: 1, dims: [], layers: [], kinds: [], templates: [], hooks: {},
    checks: { heroPow: () => true } };
  assert.throws(() => loadPlugins([chk]), /check heroPow registered twice/);
  const row = { id: "gRow", when: { event: "enterCell", a: "hero", b: "thing" }, guard: "g1", then: [] };
  const b = loadPlugins([p("x", "g1", [row])]);
  assert.ok(b.guards.has("g1"));
  assert.equal(b.guards.has("heroPowered"), false, "no base guard left");
  assert.equal(b.table.lookup({ event: "enterCell", a: "hero", b: "thing" }, {}).id, "gRow");
  // a row naming a guard nobody registered fails when the bundle is built
  const bad = { ...p("z", "g2"), rules: [{ ...row, guard: "nope" }] };
  assert.throws(() => loadPlugins([bad]), { message: "rules: unknown guard nope in gRow" });
  // bundles do not share guards
  assert.equal(loadPlugins([]).guards.has("g1"), false);
});
