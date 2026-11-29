// plugins.test.mjs — B0 Task 7: plugin loader; the towers of conquest (the
// map's T cells since maps are data) are the first plugin (spec §11). STD_PLUGINS = [towers, ghost-patrol] since Task 10.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createLayerSet } = await import("../src/core/layers/registry.js");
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
  // state machine Task 16: no dims key (rows, dims, guards, actions are gone)
  for (const k of ["layers", "kinds", "templates"])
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

test("STD_PLUGINS = [core-cmds, towers, siege, ghost-mods, ghost-patrol, ghost-route, ghost-hunt, ghost-orders, ghost-ambush, artifacts, portals, mission, spawn-shield]; index exports sessionHash", () => {
  // bombs spec: bombs is appended last; world map Task 2: portals after it;
  // artifacts T7: bombs is gone (an artifact)
  assert.deepEqual(Core.STD_PLUGINS.map(p => p.id), ["core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route", "ghost-hunt", "ghost-orders", "ghost-ambush", "artifacts", "portals", "mission", "spawn-shield"]);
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
  const bad = { id: "bad", version: 1, layers: [], kinds: [], templates: [], hooks: {},
    tables: { interaction: { enterCell: { hero: { dot: anySix([["pass"]]) } } } } };
  assert.throws(() => loadPlugins([bad]), /layer .*duplicate/);
});

test("a plugin method named like a base or another plugin's method throws", () => {
  const p = (id, name) => ({ id, version: 1, layers: [], kinds: [], templates: [],
    hooks: {}, methods: { [name]: (acc) => acc } });
  assert.throws(() => loadPlugins([p("x", "eatDot")]), /method eatDot registered twice/);
  assert.throws(() => loadPlugins([p("x", "zap"), p("y", "zap")]), /method zap registered twice/);
  const m = createMethods();
  m.register("k", (acc) => acc);
  assert.throws(() => m.register("k", (acc) => acc), /method k registered twice/);
});

test("sessionHash: uint32, stable, changes with the towers version", () => {
  const h1 = Core.sessionHash(loadPlugins([towers]));
  assert.equal(h1, h1 >>> 0);
  assert.equal(Core.sessionHash(loadPlugins([towers])), h1);
  const h2 = Core.sessionHash(loadPlugins([{ ...towers, version: 2 }]));
  assert.notEqual(h2, h1);
  assert.notEqual(Core.sessionHash(loadPlugins([])), h1);
});

// state machine Task 17: sessionHash covers every table and the numbers.
// The STD value moved on purpose from 1404060120 (0x53b041d8: the legacy
// empty rules hash + ids + cmd keys) to 2950951934 (0xafe3f3fe); the final
// review moved it again on purpose (new states, the intent layer) to
// 3981775565 (0xed5512cd); the follow-up moved it again on purpose (the
// sim.js literals became numbers) to 1454988588 (0x56b95d2c), and again (the
// states shielded / unshielded for the key shield) to 3306467019 (0xc514aecb),
// and again (AMBUSH_JOIN removed: every living ghost joins) to 3165440776
// (0xbcaccb08).
// No test pins a value. A changed number or table must give a
// different room rules id.
const { DEFAULTS } = await import("../src/config/numbers.js");
const mods = (await import("../src/plugins/ghost-mods/index.js")).default;
const hunt = (await import("../src/plugins/ghost-hunt/index.js")).default;
const huntWith = (tables) => ({ ...hunt, tables });
// every object's keys in reverse order, arrays kept as they are
const reversed = (v) => (v === null || typeof v !== "object" || Array.isArray(v)) ? v
  : Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reversed(v[k])]));

test("sessionHash uint32", () => {
  const h = Core.sessionHash(loadPlugins(Core.STD_PLUGINS));
  assert.equal(h, h >>> 0);
  assert.equal(Core.sessionHash(loadPlugins(Core.STD_PLUGINS), DEFAULTS), h, "numbers default to DEFAULTS");
  assert.notEqual(h, 1404060120, "Task 17 changed the STD sessionHash on purpose");
  assert.notEqual(h, 2950951934, "the final review changed the STD sessionHash on purpose");
  assert.notEqual(h, 3981775565, "the follow-up (sim.js literals into numbers) changed the STD sessionHash on purpose");
  assert.notEqual(h, 1454988588, "the follow-up (states shielded / unshielded) changed the STD sessionHash on purpose");
  assert.notEqual(h, 3306467019, "the follow-up (AMBUSH_JOIN removed) changed the STD sessionHash on purpose");
  // maps are data (the command limits into config, the generator's numbers
  // gone, placePickup with the pickup argument kind, energizerDist gone):
  // 3165440776 (0xbcaccb08) -> 2280103444 -> 4031389112 -> 1767876378
  assert.notEqual(h, 3165440776, "maps are data changed the STD sessionHash on purpose");
  // flee beats ambush (owner ruling 2026-11-18: the trigger states trigInFlee
  // / trigInAmbush / trigFree and the row trigFleeOverAmbush):
  // 1767876378 (0x695fa71a) -> 3094024146 (0xb86b0fd2)
  assert.notEqual(h, 1767876378, "flee beats ambush changed the STD sessionHash on purpose");
  // review fixes (owner rulings I3, M1, M2: join a live event on the hero,
  // the nearest ghost commands, rest does not block the flee signal):
  // 3094024146 (0xb86b0fd2) -> 48887396 (0x2e9f664)
  assert.notEqual(h, 3094024146, "the ambush trigger review fixes changed the STD sessionHash on purpose");
  // the flee too is raised by the nearest ghost (owner 2026-11-18):
  // 48887396 (0x2e9f664) -> 3571496038 (0xd4e0b466)
  assert.notEqual(h, 48887396, "the nearest-ghost flee commander changed the STD sessionHash on purpose");
  // bombs (spec 2026-11-18: the plugin, intent drop, pickup bomb):
  // 3571496038 (0xd4e0b466) -> 3967533129 (0xec7bc049): bombs
  assert.notEqual(h, 3571496038, "bombs: plugin, intent drop, pickup bomb");
  // cells as data, Task 2 (the base layer passage: who may enter which
  // terrain): 3967533129 (0xec7bc049) -> 2434149093 (0x91162ae5)
  assert.notEqual(h, 3967533129, "the passage layer changed the STD sessionHash on purpose");
  // world map, Task 1 (passage hero portal -> open; the dead row enterCell
  // hero portal -> enterMaze removed): 2434149093 (0x91162ae5) -> 3920285679 (0xe9aacfef)
  assert.notEqual(h, 2434149093, "the portal data changed the STD sessionHash on purpose");
  // world map, Task 2 (the portals plugin: its rows enterCell hero portal ->
  // portalPark, the conquest dot / tower rows + portalsMark, its commands):
  // 3920285679 (0xe9aacfef) -> 3044918977 (0xb57dc6c1)
  assert.notEqual(h, 3920285679, "the portals plugin changed the STD sessionHash on purpose");
  // its fix round 1 (the state portalsClock, the timers row portalsTidy):
  // 3044918977 (0xb57dc6c1) -> 1910443984 (0x71df0fd0)
  assert.notEqual(h, 3044918977, "the portals fix round 1 changed the STD sessionHash on purpose");
  assert.notEqual(h, 1910443984, "the portals fix round 1 STD sessionHash");
  // world map, Task 3 (the transit: the siege rows truceGhost / truceHero,
  // the portals command truceOff): 1910443984 (0x71df0fd0) -> 3476256742 (0xcf3377e6)
  assert.notEqual(h, 3476256742, "the transit rules STD sessionHash");
  // world map, Task 4 (new numbers in DEFAULTS: WORLD_FLUSH_MS,
  // WALLET_LEDGER_KEEP, TRANSIT_FEE, TRANSIT_FEE_MIN, TRANSIT_FEE_MAX; the
  // numbers' hash is part of the session hash):
  // 3476256742 (0xcf3377e6) -> 1372790348 (0x51d31e4c)
  assert.notEqual(h, 1372790348, "the store and wallet numbers STD sessionHash");
  // world map, Task 11 (a new number in DEFAULTS: WORLDMAP_CELL_PX, the
  // page's world map cell; the numbers' hash is part of the session hash):
  // 1372790348 (0x51d31e4c) -> 418319070 (0x18ef0ade)
  assert.notEqual(h, 418319070, "the world map cell number STD sessionHash");
  // world map, final review (a new number in DEFAULTS: WALLET_EARN_MAX, the
  // cap on one stay's earned; the numbers' hash is part of the session hash):
  // 418319070 (0x18ef0ade) -> 3249412582 (0xc1ae19e6)
  assert.notEqual(h, 2884695999, "the STD sessionHash after the wallet earn cap");
  // artifacts T1 (BOMB_GIVE, BOMB_MAX, BOMB_RECHARGE, SHOP_BOMB_PRICE left
  // DEFAULTS; ART_SPAWN_EVERY, ART_ON_MAP, HERO_HP, HERO_HP_MAX,
  // BOMB_SHIELD_DAMAGE, BOMB_KILLS came in; the bombs rows schedule every
  // artifacts.spawn.every and call takeBombs without arguments):
  // 2884695999 (0xabf0f7bf) -> 3458586327 (0xce25d6d7)
  assert.notEqual(h, 3458586327, "the STD sessionHash after the artifacts catalog");
  // artifacts T1 fix round 1 (the bombs version carries the catalog's sum:
  // "bombs@1" became "bombs@1:685cca60"):
  // 3458586327 (0xce25d6d7) -> 2648188841 (0x9dd827a9)
  assert.notEqual(h, 2648188841, "the STD sessionHash with the catalog sum");
  // artifacts T2 (the lifecycle table's note documents hero.hurt; the
  // tables' hash covers the note): 2648188841 (0x9dd827a9) -> 1923624658
  assert.notEqual(h, 1923624658, "the STD sessionHash with hero.hurt documented");
  // artifacts T3 (the intent "drop" became "use": the bombs rows hero.use;
  // the intent table's note names use and next):
  // 1923624658 (0x72a82ed2) -> 2641416595 (0x9d70d193)
  assert.notEqual(h, 2641416595, "the STD sessionHash with the use / next intents");
  // artifacts T5 (the artifacts plugin after ghost-ambush: its layer, the
  // states artsOn / artUse, the intent rows next and use):
  // 2641416595 (0x9d70d193) -> 1064397006 (0x3f7168ce)
  assert.notEqual(h, 1064397006, "the STD sessionHash with the artifacts plugin");
  // artifacts T6 (the effects rows: the states useOk / useBack / artFast,
  // use useSelected / turnBack, lifecycle hero.hurt absorbHit, timers
  // world.tick artTick, speed hero.pace mulArt):
  // 1064397006 (0x3f7168ce) -> 1070226563 (0x3fca5c83)
  assert.notEqual(h, 1070226563, "the STD sessionHash with the artifacts effects");
  // artifacts T7 (the bombs plugin gone: its rows, layer and version; the
  // artifacts rows world.tick burnDown / fuseDown / detonate / flameHits,
  // the state artUse gone, the artifacts version carries the catalog sum):
  // 1070226563 (0x3fca5c83) -> 2606329496 (0x9b596e98)
  assert.notEqual(h, 2606329496, "the STD sessionHash with the bombs as an artifact");
  // artifacts T8 (the floor: states artRoom / artCell, spawn rows
  // world.artifact and cell.kind, timers world.schedule spawnArtifact, the
  // interaction enterCell hero artifact, kinds ["artifact"]; the numbers
  // row BOMB_ON_MAP gone):
  // 2606329496 (0x9b596e98) -> 2261817199 (0x86d0976f)
  assert.notEqual(h, 2261817199, "the STD sessionHash with the floor piles");
  // artifacts T9 (timers world.tick tellPacks, the pack reports):
  // 2261817199 (0x86d0976f) -> 2247997339 (0x85fdb79b)
  assert.notEqual(h, 2247997339, "the STD sessionHash with the pack reports");
  // owner 2026-11-28 (the useBack row gone: a use that cannot go does
  // nothing; conquest.cooldown 30 -> 5 s; input.bothThumbs gone):
  // 2247997339 (0x85fdb79b) -> 3497802444 (0xd07c5ccc)
  assert.notEqual(h, 3497802444, "the STD sessionHash: no use turn back, cooldown 5 s");
  // owner 2026-11-28 (a flag energizer comes back: towersClock row,
  // TOWER_RESPAWN): 3497802444 -> 3197309912 (0xbe9349d8)
  assert.notEqual(h, 3197309912, "the STD sessionHash: flag energizer comes back");
  // owner 2026-11-28 (one ENTER Task 1: the cmd portalWrap, a closed exit
  // is the tunnel): 3197309912 -> 327390684 (0x138395dc)
  assert.notEqual(h, 327390684, "the STD sessionHash: portalWrap");
  // owner 2026-11-28 (one ENTER Task 3: the lobby layer and its states
  // myRoomNone / myRoomDone / myRoomLive gone): 327390684 -> 2498131856
  // (0x94e67790)
  assert.notEqual(h, 2498131856, "the STD sessionHash: no lobby layer");
  // owner 2026-11-29 ("само знамената": conquest.needPct, the check
  // dotsEnough): 2498131856 -> 1718022137
  assert.notEqual(h, 1718022137, "the STD sessionHash: conquest.needPct");
  // owner 2026-11-29 (the spawn shield: plugin spawn-shield, its layer,
  // state spawnClock and timers row): 1718022137 -> 1108240431
  assert.notEqual(h, 1108240431, "the STD sessionHash: spawn-shield");
  // panel COMMAND (new numbers in DEFAULTS; the numbers' hash is part of the
  // session hash): commands.range.default / guard.half (390f89e) 1108240431
  // -> 1249191917; commands.plan.* (0517bf3) -> 397980439; a plan value
  // (837af30) -> 78670251; commands.plan.routeR / routeFont (2240c44)
  // -> 403049970
  assert.equal(h, 403049970, "the STD sessionHash: command panel numbers");
});

// artifacts T1 fix round 1: the plugin reading CATALOG.types (count, max),
// which are not numbers, carries the catalog's sum in its version, so a page
// and a relay with different artifacts.json rows never share a rules id
// (artifacts T7: the artifacts plugin; versionFor lives in catalog.js)
test("sessionHash changes when one catalog type value changes", async () => {
  const arts = (await import("../src/plugins/artifacts/index.js")).default;
  const { loadCatalog, CATALOG, versionFor } = await import("../src/plugins/artifacts/catalog.js");
  const ART = (await import("../src/config/artifacts.json", { with: { type: "json" } })).default;
  assert.equal(arts.version, versionFor(CATALOG));
  const j = JSON.parse(JSON.stringify(ART));
  j.types.bombs.max = 9;
  const h = Core.sessionHash(loadPlugins([arts]));
  const moved = Core.sessionHash(loadPlugins([{ ...arts, version: versionFor(loadCatalog(j)) }]));
  assert.notEqual(moved, h);
});

test("sessionHash changes when one number or one layer leaf changes", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  const n = { ...DEFAULTS, GHOST_PACE: DEFAULTS.GHOST_PACE + DEFAULTS.GHOST_PACE };
  assert.notEqual(Core.sessionHash(b, n), h, "a number");
  const t = structuredClone(hunt.tables);
  t.speed.hunt.ghost.pace.push(["mul", "ghosts.hunt.speed"]);
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(t)])), h, "a row added to a leaf");
  const u = structuredClone(hunt.tables);
  u.ghostTemplate.hunter.ghost.target = [["huntIntruder"], ["huntIntruder"]];
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(u)])), h, "another leaf");
  // the base tables are in it too: an empty plugin list still has a machine
  assert.notEqual(Core.sessionHash(loadPlugins([])), Core.sessionHash(loadPlugins([mods])));
});

test("sessionHash stable across key order of layers and numbers", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  assert.equal(Core.sessionHash(loadPlugins([mods, huntWith(reversed(hunt.tables))])), h, "layer keys");
  assert.equal(Core.sessionHash(b, reversed({ ...DEFAULTS })), h, "number keys");
});

test("worlds do not share rows: a plugin row in one world is absent in another", () => {
  const log = [];
  const spy = { id: "spy", version: 1, layers: [], kinds: ["thing"],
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
  // world map Task 2: in conquest the portals plugin's tower row makes the
  // same call, then notes the finisher (portalsMark)
  assert.deepEqual(calls, [["takeTower", 8000, 100], ["portalsMark"]]);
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
  // maps are data: the map's own energizers stay; the towers add none
  const map = Core.createWorld({ seed: 4, mode: "classic" });
  assert.deepEqual([...w.energ].sort(), [...map.energ].sort(), "no tower energizers");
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

// bombs spec Ruling 17: bombs run in classic too (the box draws w.rnd and
// the layer is in wireHash), so the premise "classic is the base world" holds
// for STD without bombs; the bombs layer itself is pinned in bombs.test.mjs
// and wire-hash.test.mjs. World map Task 2: the portals layer too is in
// every mode (it follows bombs), so the base world is STD without both.
// Artifacts Task 5: the artifacts layer too is in every mode; artifacts
// Task 7: the bombs plugin is gone (the bombs live in artifacts)
const NO_BOMBS = Core.STD_PLUGINS.filter(p => !["artifacts", "portals", "mission"].includes(p.id));
test("classic is bit-identical with or without the towers plugin", () => {
  for (const seed of [1, 7]){
    const a = runHashes({ seed, plugins: NO_BOMBS }, 300), b = runHashes({ seed, plugins: [] }, 300);
    assert.deepEqual(a.out, b.out);
    assert.equal(a.w.serialize(), b.w.serialize());
    assert.deepEqual(a.w.layerSums(), b.w.layerSums());
    assert.equal("towers" in a.w.layerSums(), false);
  }
});

test("restore refuses a snapshot with an unknown layer id (and a missing one)", () => {
  const set = createLayerSet();
  // bombs spec Ruling 17: a base-only layer set reads a world with base
  // layers only, i.e. classic without the bombs plugin (STD classic carries
  // the bombs layer now, which this set would refuse before zz)
  const w = Core.createWorld({ seed: 2, plugins: NO_BOMBS });
  const d = JSON.parse(w.serialize());
  assert.throws(() => set.restore(w, { ...d.layers, zz: {} }), /непознат пласт zz/);
  // conquest with towers -> conquest without: refused, world untouched
  // (world map Task 2: STD minus bombs and portals, so the first layer the
  // bare world lacks is towers; the portals layer comes before it)
  const withT = Core.createWorld({ seed: 4, mode: "conquest", plugins: NO_BOMBS });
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

test("towers view: every tower has a flag; grey while free, owner's colour once taken", async () => {
  const view = await import(towers.view);
  assert.equal(typeof view.draw2d, "function");
  const rec = () => {
    const calls = [], fills = [];
    const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k]
      : (typeof k === "string" ? (...a) => { calls.push([k, ...a]); if (k === "fill") fills.push(o.fillStyle); } : undefined),
      set: (o, k, v) => { o[k] = v; return true; } });
    return { ctx, calls, fills };
  };
  const theme = { cell: 34, neutral: "GREY", base: "BASE", player: ["P0", "P1"] };
  const free = rec();
  view.draw2d(free.ctx, { simMs: 0, towers: [{ x: 1, y: 1, taken: false }], ownerCi: 1 }, theme);
  assert.equal(free.calls.filter(c => c[0] === "arc").length, 4, "plinth + ring + energizer halo + core");
  assert.ok(free.fills.includes("GREY"), "a free tower flies the grey flag");
  assert.ok(!free.fills.includes("P1"));
  const taken = rec();
  view.draw2d(taken.ctx, { simMs: 0, towers: [{ x: 5, y: 5, taken: true }], ownerCi: 1 }, theme);
  assert.equal(taken.calls.filter(c => c[0] === "arc").length, 2, "plinth + ring, the energizer is gone");
  assert.ok(taken.fills.includes("P1"), "a taken tower flies the owner's colour");
  assert.ok(!taken.fills.includes("GREY"));
});

// T8 (R2) -> state machine Task 6/16: guards are gone (a guard is a state
// with a check); a plugin check named like a base one, or another plugin's,
// throws; the bundle has no guards and no table.
test("plugin checks: a name twice throws; no guards, no table", () => {
  const chk = (id, name) => ({ id, version: 1, layers: [], kinds: [], templates: [], hooks: {},
    checks: { [name]: () => true } });
  assert.throws(() => loadPlugins([chk("c", "heroPow")]), /check heroPow registered twice/);
  assert.throws(() => loadPlugins([chk("x", "g1"), chk("y", "g1")]), /check g1 registered twice/);
  const b = loadPlugins([]);
  assert.equal(b.guards, undefined);
  assert.equal(b.table, undefined);
});

// final review: the removed plugin keys (rules, actions, guards, dims) throw at
// load instead of being ignored; a name given twice in one merge throws.
test("removed plugin keys rules/actions/guards/dims throw at load", () => {
  for (const k of ["rules", "actions", "guards", "dims"]) {
    const p = { id: "old", version: 1, layers: [], kinds: [], templates: [], hooks: {}, [k]: {} };
    assert.throws(() => loadPlugins([p]), new RegExp('plugin old: key "' + k + '" removed \\(state machine\\)'));
  }
});

test("mergeUnique: a name in two tables throws", async () => {
  const { mergeUnique } = await import("../src/core/machine/util.js");
  assert.deepEqual(mergeUnique("check", { a: 1 }, { b: 2 }), { a: 1, b: 2 });
  assert.throws(() => mergeUnique("check", { a: 1 }, { a: 2 }), /check a given twice/);
});

// final review: a cell two kind rows claim throws (no first-match)
test("a cell claimed by two kinds throws", () => {
  const twin = { id: "twin", version: 1, layers: [], kinds: [], templates: [], hooks: {},
    checks: { twinCell: (w, o) => w.kindAtProbe === o.key },
    methods: { twinKind: () => "twin" },
    tables: { states: { twinState: ["twinCell"] }, spawn: { twinState: { cell: { kind: [["twinKind"]] } } } } };
  const w = Core.createWorld({ seed: 3, mode: "conquest", plugins: [...Core.STD_PLUGINS, twin] });
  const k = w.layerState.towers.list[0].key;
  w.kindAtProbe = k;
  assert.throws(() => w.kindAt(k), /claimed twice: towerCell, twinState|claimed twice: twinState, towerCell/);
  w.kindAtProbe = k + 1;
  assert.equal(w.kindAt(k + 1), "twin");
});
