// layer-interaction.test.mjs — state machine Task 6: the interaction layer
// (src/config/layers/interaction.json + the siege/towers plugins' rows)
// replaces the old when/then table with prio and guard. Every old row's
// result comes back from a key lookup in the fixed dimension order
// mode → rel → shield → aState → bState → tpl; the guards are states
// (powered, conqueredOwn; aState is one of dead | powered | plain, which
// exclude each other); an old row with no actions ([]) is now the named
// no-op ["pass"]; the plugin methods take their numbers from the row
// (takeTower, siegeFlag, siegeDotBack read w.numbers before). Plus: no prio/guard anywhere, the event order inside a
// substep (heroes, then ghosts, then collisions), the score numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const { loadPlugins, createWorld } = await import("./fixtures/core.mjs");
const { STD_PLUGINS } = await import("../src/plugins/index.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS, NUMBERS } = await import("../src/config/numbers.js");

const B = loadPlugins(STD_PLUGINS);
const M = createMachine(B.machine, DEFAULTS);
const POW = DEFAULTS.POW_MS, SHORT = DEFAULTS.POW_SHORT_MS;

// hero x ghost keys: aState is the hero's one state, dead | powered | plain
const HG = (mode, rel, shield, aState, bState) => ({ mode, rel, shield, aState, bState, tpl: "none" });
const ALIVE = "plain", POWERED = "powered";

// [old row id, event, a, b, ctx keys, expected calls]
const PAIRS = [
  // base
  ["eatDot", "enterCell", "hero", "dot", { mode: "classic" }, [["eatDot", 10]]],
  ["eatEnergizer classic", "enterCell", "hero", "energizer", { mode: "classic" }, [["eatEnergizer", POW, 100]]],
  ["eatEnergizer conquest (short)", "enterCell", "hero", "energizer", { mode: "conquest" }, [["eatEnergizer", SHORT, 100]]],
  ["eatEnergizer owned (short)", "enterCell", "hero", "energizer", { mode: "owned" }, [["eatEnergizer", SHORT, 100]]],
  ["ghostKillsHero", "collide", "hero", "ghost", HG("classic", "none", undefined, ALIVE, "normal"), [["killHero", "a"]]],
  ["ghostKillsHero powered", "collide", "hero", "ghost", HG("classic", "none", undefined, POWERED, "normal"), [["killHero", "a"]]],
  ["ghostKillsHeroConquest", "collide", "hero", "ghost", HG("conquest", "own", undefined, ALIVE, "normal"),
    [["killHero", "a"], ["startCool"]]],
  ["heroEatsGhost (powered + fright)", "collide", "hero", "ghost", HG("classic", "none", undefined, POWERED, "fright"),
    [["eatGhost", 150]]],
  ["heroEatsGhost conquest", "collide", "hero", "ghost", HG("conquest", "own", undefined, POWERED, "fright"), [["eatGhost", 150]]],
  ["frightPass", "collide", "hero", "ghost", HG("classic", "none", undefined, ALIVE, "fright"), [["pass"]]],
  ["eyesPass", "collide", "hero", "ghost", HG("classic", "none", undefined, POWERED, "eyes"), [["pass"]]],
  ["eyesPass dead hero", "collide", "hero", "ghost", HG("conquest", "own", undefined, "dead", "eyes"), [["pass"]]],
  ["no row: dead hero, normal ghost", "collide", "hero", "ghost", HG("classic", "none", undefined, "dead", "normal"), []],
  ["ownedTouchOwn", "collide", "hero", "ghost", HG("owned", "own", undefined, POWERED, "fright"), [["pass"]]],
  ["ownedTouchForeign", "collide", "hero", "ghost", HG("owned", "foreign", "off", POWERED, "fright"), [["pass"]]],
  ["ownedTouchForeign eyes", "collide", "hero", "ghost", HG("owned", "foreign", "off", ALIVE, "eyes"), [["pass"]]],
  ["poweredEatsHero", "collide", "hero", "hero", { mode: "classic", rel: "none", aState: "powered", bState: "plain" },
    [["killHero", "b"]]],
  ["heroBlocks plain/plain", "collide", "hero", "hero", { mode: "conquest", rel: "own", aState: "plain", bState: "plain" },
    [["block"]]],
  ["heroBlocks plain/powered", "collide", "hero", "hero", { mode: "classic", rel: "none", aState: "plain", bState: "powered" },
    [["block"]]],
  ["heroBlocks powered/powered", "collide", "hero", "hero", { mode: "owned", rel: "foreign", shield: "off/off",
    aState: "powered", bState: "powered" }, [["block"]]],
  // world map, Task 1: the dead row enterCell hero portal -> enterMaze is gone (the portals plugin owns it);
  // Task 2: the portals plugin's one row parks the hero, whatever the keys
  ["enterPortal (portals row)", "enterCell", "hero", "portal", { rel: "own", aState: "conqueredOwn" }, [["portalPark"]]],
  ["enterPortal unconquered (portals row)", "enterCell", "hero", "portal", { rel: "own", aState: "plain" }, [["portalPark"]]],
  ["enterPortal foreign (portals row)", "enterCell", "hero", "portal", { rel: "foreign", aState: "conqueredOwn" }, [["portalPark"]]],
  // siege / towers
  // world map Task 2: the conquest tower row is the portals plugin's: the same call, then portalsMark
  ["takeTower", "enterCell", "hero", "tower", { mode: "conquest" }, [["takeTower", POW, 100], ["portalsMark"]]],
  ["siegeTakeTower", "enterCell", "hero", "tower", { mode: "owned" }, [["siegeFlag", POW, DEFAULTS.TOWER_BACK, SHORT]]],
  ["siegeEatDot", "enterCell", "hero", "dot", { mode: "owned" }, [["eatDot", 10], ["siegeDotBack", DEFAULTS.DOT_BACK]]],
  ["ghostKillsForeign", "collide", "hero", "ghost", HG("owned", "foreign", "off", ALIVE, "normal"), [["killHero", "a"]]],
  ["foreignPoweredEatsGhost", "collide", "hero", "ghost", HG("owned", "foreign", "off", POWERED, "normal"), [["eatGhost", 150]]],
  ["ownBlocksGhost", "collide", "hero", "ghost", HG("owned", "own", "off", ALIVE, "normal"), [["block"]]],
  ["ownBlocksGhost powered", "collide", "hero", "ghost", HG("owned", "own", "off", POWERED, "normal"), [["block"]]],
  ["shieldedForeignPassesGhost", "collide", "hero", "ghost", HG("owned", "foreign", "on", ALIVE, "normal"), [["pass"]]],
  // world map Task 3 (Ruling R1): this pair's row is now truceGhost, which
  // does what pass did for an attacker in his entry shield (and eats the
  // ghost only for a paid transit: test-b0/transit.test.mjs)
  ["shieldedForeignPassesGhost powered", "collide", "hero", "ghost", HG("owned", "foreign", "on", POWERED, "normal"), [["truceGhost", 150]]],
  ["shieldedPassesHero", "collide", "hero", "hero", { mode: "owned", rel: "foreign", shield: "on/off",
    aState: "powered", bState: "plain" }, [["pass"]]],
  // world map Task 3 (Ruling R1): powered meets plain in this pair is now
  // truceHero "b", which does what pass did unless b is a paid transit
  // (then killHero "b": test-b0/transit.test.mjs)
  ["passesShieldedHero", "collide", "hero", "hero", { mode: "owned", rel: "foreign", shield: "off/on",
    aState: "powered", bState: "plain" }, [["truceHero", "b"]]],
  ["shieldedPassShielded", "collide", "hero", "hero", { mode: "owned", rel: "own", shield: "on/on",
    aState: "plain", bState: "plain" }, [["pass"]]],
  ["no shield: powered eats in owned", "collide", "hero", "hero", { mode: "owned", rel: "foreign", shield: "off/off",
    aState: "powered", bState: "plain" }, [["killHero", "b"]]],
];

test("interaction parity: every old row result reproduced", () => {
  for (const [id, event, a, b, keys, want] of PAIRS)
    assert.deepEqual(M.calls(event, a, b, keys), want, id);
});

test("interaction: no prio/guard keys in any layer", () => {
  const found = [];
  const scan = (node, where) => {
    if (node === null || typeof node !== "object" || Array.isArray(node)) return;
    for (const k of Object.keys(node)){
      if (k === "prio" || k === "guard") found.push(where + "." + k);
      scan(node[k], where + "." + k);
    }
  };
  B.machine.sources.forEach(({ id, layers }) => scan(layers, id));
  assert.deepEqual(found, []);
  assert.ok(B.machine.sources.some(({ layers }) => layers.interaction), "an interaction layer exists");
  assert.equal(B.rows, undefined, "no when/then rows left (state machine Task 16: no rows key)");
  for (const f of ["base-rules", "siege", "towers"])
    assert.equal(existsSync(new URL("../src/config/decisions/" + f + ".json", import.meta.url)), false, f + ".json gone");
});

// A spy plugin: one always-on state whose speed rows record a hero or a
// ghost read (a mover), and classic rows that record enterCell and collide.
// Records are [w.simMs, rank]: rank hero 0, ghost 1, collision 2; simMs
// grows by SUB_MS after every substep, so it names the substep. Every substep
// reads the lead hero's speed first, so each has a record; inside one the
// ranks never fall.
const HERO = 0, GHOST = 1, COLL = 2;
// a leaf under "*" for the five dims after mode (rel shield aState bState tpl)
const anyFive = (leaf) => [1, 2, 3, 4, 5].reduce((node) => ({ "*": node }), leaf);
const probed = (env) => env.event === "collide" && !env.world.heroes.includes(env.ctx.subj.a);
function spyPlugin(rec){
  const rank = (env) => (env.a !== undefined ? (env.event === "collide" ? COLL : HERO)
    : (env.world.heroes.includes(env.subject) ? HERO : GHOST));
  return {
    id: "spy", version: 1,
    tables: {
      states: { spyOn: ["spyAlways"] },
      speed: { spyOn: { hero: { pace: [["spy"]] }, ghost: { pace: [["spy"]] } } },
      interaction: {
        enterCell: { hero: { dot: { classic: anyFive([["eatDot", "score.dot"], ["spy"]]) } } },
        collide: { hero: { ghost: { classic: anyFive([["spy"]]) } } },
      },
    },
    // the movement layer's copy probe (Task 7, machine/probe.js) runs the
    // collide rows on copies of the pair inside the mover's own phase: no
    // event of the world, so not recorded (on the 28x31 map seed 7's hero
    // steps next to a ghost at tick 92; the generated maze never probed)
    methods: { spy: (acc, env) => { if (!probed(env)) rec.push([env.world.simMs, rank(env)]); return acc; } },
    checks: { spyAlways: () => true },
  };
}

test("interaction: event order heroes→ghosts→collisions within a substep", () => {
  const rec = [];
  const w = createWorld({ seed: 7, mode: "classic", nHeroes: 1, plugins: [...STD_PLUGINS, spyPlugin(rec)] });
  w.start();
  let substeps = 0;
  // the hero turns now and then; every 50 ticks a ghost is put on its cell,
  // so collisions happen (the spy rows let the pair pass)
  for (let t = 0; t < 1500 && w.state === "play"; t++){
    if (t % 50 === 49 && w.ghosts.length) Object.assign(w.ghosts[0], { x: w.heroes[0].x, y: w.heroes[0].y });
    w.stepTick([t % 23 === 0 ? 1 : 0]);
    substeps += 10;
  }
  const runs = new Map();
  for (const [ms, r] of rec) runs.set(ms, [...(runs.get(ms) ?? []), r]);
  assert.equal(runs.size, substeps, "records in every substep");
  for (const run of runs.values())
    assert.deepEqual(run, [...run].sort((x, y) => x - y), "ranks never fall inside a substep");
  const ranks = new Set(rec.map(([, r]) => r));
  for (const r of [HERO, GHOST, COLL]) assert.ok(ranks.has(r), "rank " + r + " seen");
});

test("numbers: SCORE_DOT 10 SCORE_ENERG 100 SCORE_GHOST 150", () => {
  assert.equal(DEFAULTS.SCORE_DOT, 10);
  assert.equal(DEFAULTS.SCORE_ENERG, 100);
  assert.equal(DEFAULTS.SCORE_GHOST, 150);
  assert.deepEqual([NUMBERS.SCORE_DOT.at, NUMBERS.SCORE_ENERG.at, NUMBERS.SCORE_GHOST.at],
    ["score.dot", "score.energizer", "score.ghost"]);
});
