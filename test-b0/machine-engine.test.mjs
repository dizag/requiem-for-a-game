// machine-engine.test.mjs — state machine Task 1: the engine that reads the
// JSON layer tables. Loader (merge + checks + number paths -> ints), the
// method registry, walk (default, then active states in layer key order) and
// match (specific key before "*", fixed dimension order).
import { test } from "node:test";
import assert from "node:assert/strict";

const { loadLayers, numbersAt } = await import("../src/core/machine/loader.js");
const { createMethods } = await import("../src/core/machine/methods.js");
const { walk, match, INTERACTION_DIMS } = await import("../src/core/machine/lookup.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { createChecks, registerBaseChecks } = await import("../src/core/machine/states.js");

const methodsWith = (...names) => {
  const m = createMethods();
  names.forEach((n) => m.register(n, (acc) => acc));
  return m;
};
// Task 2: the loader vets the states layer's names against the checks
const baseChecks = () => {
  const c = createChecks();
  registerBaseChecks(c);
  return c;
};
const REG = { methods: methodsWith("set", "mul"), checks: baseChecks() };
const NUMS = { "ghosts.speed.base": 565, "ghosts.frightened.speed": 761 };

test("loader: unknown method is a clear error", () => {
  assert.throws(
    () => loadLayers([{ id: "t", layers: { speed: { default: { hero: { pace: [["nope"]] } } } } }], NUMS, REG),
    /layer speed: unknown method nope/);
});

test("loader: unknown number path is a clear error", () => {
  assert.throws(
    () => loadLayers([{ id: "t", layers: { speed: { default: { ghost: { pace: [["set", "ghosts.speed.nope"]] } } } } }], NUMS, REG),
    /unknown argument ghosts\.speed\.nope/);
});

test("loader: unknown state key is a clear error", () => {
  assert.throws(
    () => loadLayers([{ id: "t", layers: { speed: { zzz: { ghost: { pace: [["mul", "ghosts.frightened.speed"]] } } } } }], NUMS, REG),
    /unknown state zzz/);
});

test("loader: coefficient args become ‰ ints at load", () => {
  const layers = {
    states: { frightened: ["worldFright"] },
    speed: { frightened: { ghost: { pace: [["mul", "ghosts.frightened.speed"]] } } },
  };
  const out = loadLayers([{ id: "t", layers }], NUMS, REG);
  const [[method, k]] = out.layers.speed.frightened.ghost.pace;
  assert.equal(method, "mul");
  assert.equal(k, 761);
  assert.ok(Number.isInteger(k));
});

test("loader: single-call leaf form becomes a list of one call", () => {
  const layers = { speed: { default: { ghost: { pace: ["set", "ghosts.speed.base"] } } } };
  const out = loadLayers([{ id: "t", layers }], NUMS, REG);
  assert.deepEqual(out.layers.speed.default.ghost.pace, [["set", 565]]);
});

test("loader: a leaf or call that is not an array is a clear error", () => {
  const load = (pace) => () => loadLayers([{ id: "t", layers: { speed: { default: { hero: { pace } } } } }], NUMS, REG);
  assert.throws(load("x"), /layer speed: call must be \[method, \.\.\.args\]/);
  assert.throws(load([["set", "ghosts.speed.base"], "mul"]), /layer speed: call must be \[method, \.\.\.args\]/);
});

test("walk: default first, then active states in layer key order", () => {
  const layer = {
    frightened: { ghost: { pace: [["mul", "F"]] } },
    default: { ghost: { pace: [["set", "D"]] } },
    onDot: { ghost: { pace: [["mul", "O"]] } },
  };
  assert.deepEqual(walk(layer, ["onDot", "frightened"], "ghost", "pace"),
    [["set", "D"], ["mul", "F"], ["mul", "O"]]);
  assert.deepEqual(walk(layer, [], "hero", "pace"), []);
  assert.deepEqual(walk(undefined, ["onDot"], "ghost", "pace"), []);
});

// A table that is `node` at the given depth, with "*" for every other level.
const nest = (depth, here) => INTERACTION_DIMS.slice(0, depth).reduceRight(
  (inner) => ({ "*": inner }), here);
const LEAF = [["specific"]], STAR = [["star"]];

test("lookup: specific beats * at every level, dim order fixed", () => {
  assert.deepEqual(INTERACTION_DIMS, ["mode", "rel", "shield", "aState", "bState", "tpl"]);
  const keys = { mode: "owned", rel: "foreign", shield: "on", aState: "powered", bState: "frightened", tpl: "hunt" };
  INTERACTION_DIMS.forEach((dim, i) => {
    const tail = (leaf) => INTERACTION_DIMS.slice(i + 1).reduceRight((inner) => ({ "*": inner }), leaf);
    const both = nest(i, { [keys[dim]]: tail(LEAF), "*": tail(STAR) });
    const starFirst = nest(i, { "*": tail(STAR), [keys[dim]]: tail(LEAF) });
    const onlyStar = nest(i, { "*": tail(STAR) });
    const none = nest(i, { other: tail(LEAF) });
    assert.equal(match(both, keys, INTERACTION_DIMS), LEAF, "level " + i);
    assert.equal(match(starFirst, keys, INTERACTION_DIMS), LEAF, "level " + i + " key order");
    assert.equal(match(onlyStar, keys, INTERACTION_DIMS), STAR, "level " + i);
    assert.equal(match(none, keys, INTERACTION_DIMS), undefined, "level " + i);
  });
});

test("lookup: earlier dim wins over later dim", () => {
  const keys = { mode: "owned", rel: "foreign" };
  const dims = ["mode", "rel"];
  const table = {
    "*": { foreign: [["relSpecific"]] },
    owned: { "*": [["modeSpecific"]] },
  };
  assert.deepEqual(match(table, keys, dims), [["modeSpecific"]]);
  // a specific branch with no leaf below falls back to "*"
  const fallback = { owned: { own: [["x"]] }, "*": { foreign: [["relSpecific"]] } };
  assert.deepEqual(match(fallback, keys, dims), [["relSpecific"]]);
});

test("lookup: a dimension missing from keys tries only *", () => {
  const dims = ["mode", "rel"];
  assert.deepEqual(match({ owned: { undefined: [["wrong"]], "*": [["star"]] } }, { mode: "owned" }, dims), [["star"]]);
  assert.equal(match({ owned: { undefined: [["wrong"]] } }, { mode: "owned" }, dims), undefined);
});

test("machine.hash: key order changes hash", () => {
  const methods = methodsWith("set", "mul"), checks = baseChecks();
  const states = { powered: ["heroPow"], frightened: ["worldFright"] };
  const set = { hero: { pace: [["set", "hero.powerSpeed"]] } };
  const mulA = { hero: { pace: [["mul", "hero.powerSpeed"]] } };
  const a = { states, speed: { default: set, powered: mulA, frightened: mulA } };
  const b = { states, speed: { default: set, frightened: mulA, powered: mulA } };
  const ha = createMachine({ layers: a, methods, checks }).hash;
  assert.ok(Number.isInteger(ha));
  assert.equal(createMachine({ layers: structuredClone(a), methods, checks }).hash, ha);
  assert.notEqual(createMachine({ layers: b, methods, checks }).hash, ha);
});

// state machine Task 17: only the order that is part of the table counts —
// the states of a walked layer (lookup.js walk) and the calls in a leaf;
// layer, object and property keys are hashed sorted.
test("machine.hash: layer, object and property key order do not change the hash", () => {
  const methods = methodsWith("set", "mul"), checks = baseChecks();
  const states = { powered: ["heroPow"], frightened: ["worldFright"] };
  const two = { pace: [["set", "hero.powerSpeed"]], speed: [["mul", "hero.powerSpeed"]] };
  const owt = { speed: two.speed, pace: two.pace };
  const a = { states, speed: { default: { hero: two, ghost: two } } };
  const b = { speed: { default: { ghost: owt, hero: owt } }, states: { frightened: states.frightened, powered: states.powered } };
  assert.equal(createMachine({ layers: b, methods, checks }).hash,
    createMachine({ layers: a, methods, checks }).hash);
  const c = structuredClone(a);
  c.speed.default.hero.pace = [["set", "hero.powerSpeed"], ["mul", "hero.powerSpeed"]];
  const d = structuredClone(a);
  d.speed.default.hero.pace = [["mul", "hero.powerSpeed"], ["set", "hero.powerSpeed"]];
  assert.notEqual(createMachine({ layers: c, methods, checks }).hash,
    createMachine({ layers: d, methods, checks }).hash, "the calls in a leaf keep their order");
});

test("machine.hash: changing a method changes the hash", () => {
  const methods = methodsWith("set", "mul"), checks = baseChecks();
  const a = { speed: { default: { hero: { pace: [["set", "hero.powerSpeed"]] } } } };
  const c = structuredClone(a);
  c.speed.default.hero.pace[0][0] = "mul";
  assert.notEqual(createMachine({ layers: c, methods, checks }).hash,
    createMachine({ layers: a, methods, checks }).hash);
  assert.equal(typeof numbersAt()["hero.powerSpeed"], "number");
});
