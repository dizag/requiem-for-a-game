// wire-hash.test.mjs — net protocol §6.3 (plan Task 6): the hash peers
// compare (H, catch-up, the relay's snapshot check) is w.wireHash(). With no
// plugin layers it is w.tickHash() bit for bit (classic stays wire-identical);
// otherwise fnv1a(tickHash + "|" + "id:sum,…") over the plugin layer ids
// sorted by id, sums from w.layerSums(). A plugin layer must carry a
// checksum, or say `checksum: null` to stay out of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const { makeLayers } = await import("../src/adapters/net-relay/layers.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const BASE_IDS = ["actors", "effects", "ownership", "pickups", "terrain"];
const plug = (id, layers) => ({ id, version: 1, layers, kinds: [], templates: [], hooks: {} });
const layer = (id, extra) => Object.assign({
  id, kind: "EVENT", deps: [],
  init(w){ w.layerState[id] = { v: 0 }; },
  serialize(w){ return { v: w.layerState[id].v }; },
  restore(w, d){ w.layerState[id].v = d.v; },
}, extra);

// bombs spec Ruling 17: the bombs layer runs in classic too, so an STD
// classic world has a plugin layer and its wireHash is the formula (pinned
// below); "wireHash equals tickHash" holds for classic worlds without the
// bombs plugin (STD minus bombs). World map Task 2: the portals layer
// follows bombs (every mode, in wireHash), so: STD minus bombs and portals.
// Artifacts Task 5: the artifacts layer too (every mode, in wireHash)
const NO_BOMBS = Core.STD_PLUGINS.filter(p => !["artifacts", "bombs", "portals", "mission"].includes(p.id));
test("classic wireHash equals tickHash (every tick of every classic golden run)", () => {
  const classic = scenarios.filter(sc => !sc.opts.mode);
  assert.ok(classic.length >= 5);
  for (const sc of classic){
    let n = 0;
    // the golden runner drives the world; every stepTick is checked right after
    const Spy = Object.assign({}, Core, {
      createWorld(o){
        const w = Core.createWorld({ plugins: NO_BOMBS, ...o }), step = w.stepTick;
        w.stepTick = function(...a){
          const r = step.apply(w, a);
          assert.equal(w.wireHash(), w.tickHash(), sc.id + " tick " + w.tick);
          n++;
          return r;
        };
        return w;
      },
    });
    runScenario(Spy, sc);
    assert.ok(n >= sc.ticks, sc.id + ": " + n + " steps");
  }
});

test("STD classic carries the artifacts, bombs and portals layers: wireHash follows the formula", () => {
  const w = Core.createWorld({ seed: 9 }); w.start();
  for (let t = 0; t < 40; t++) w.stepTick();
  assert.deepEqual(Object.keys(w.layerSums()).filter(id => BASE_IDS.indexOf(id) < 0).sort(), ["artifacts", "bombs", "mission", "portals"]);
  assert.equal(w.wireHash(), Core.fnv1a(String(w.tickHash()) + "|artifacts:" + w.layerSums().artifacts +
                                        ",bombs:" + w.layerSums().bombs +
                                        ",mission:" + w.layerSums().mission + ",portals:" + w.layerSums().portals));
});

test("wireHash is the spec formula over the sorted plugin layer ids", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  w.start();
  for (let t = 0; t < 40; t++) w.stepTick();
  const sums = w.layerSums();
  const ids = Object.keys(sums).filter(id => BASE_IDS.indexOf(id) < 0).sort();
  assert.deepEqual(ids, ["artifacts", "bombs", "mission", "orders", "portals", "siege", "towers"]);   // ambush-pincer Task 2: + orders; bombs spec: + bombs; world map Task 2: + portals; artifacts Task 5: + artifacts
  const want = Core.fnv1a(String(w.tickHash()) + "|" +
                          ids.map(id => id + ":" + sums[id]).join(","));
  assert.equal(w.wireHash(), want);
  assert.notEqual(w.wireHash(), w.tickHash());
  assert.equal(w.wireHash(), w.wireHash() >>> 0, "uint32");
});

test("plugin layer change shows in wireHash only", () => {
  const a = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  const b = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  assert.equal(b.wireHash(), a.wireHash());
  // a tower's key is plugin-layer state outside tickHash (the taken bit is
  // also in tickHash through cqSnap's legacy mask, so it cannot show this)
  b.layerState.towers.list[0].key += 1;
  assert.equal(b.tickHash(), a.tickHash());
  assert.notEqual(b.wireHash(), a.wireHash());
});

test("layer without checksum throws; checksum: null is allowed and stays out", () => {
  assert.throws(() => loadPlugins([plug("p", [layer("pl")])]),
                /plugin p: layer pl needs checksum/);
  assert.throws(() => loadPlugins([plug("p", [layer("pl", { checksum: 7 })])]),
                /plugin p: layer pl needs checksum/);
  const w = Core.createWorld({ seed: 3, plugins: [plug("p", [layer("pl", { checksum: null })])] });
  assert.equal("pl" in w.layerSums(), false);
  assert.equal(w.wireHash(), w.tickHash(), "a null-checksum layer is not folded in");
  const s = w.serialize();
  w.restore(s);                                    // still serialized/restored
  assert.equal(w.serialize(), s);
});

test("a checksummed plugin layer is folded in, sorted by id", () => {
  const ck = id => layer(id, { checksum(w){ return 100 + w.layerState[id].v; } });
  const w = Core.createWorld({ seed: 3, plugins: [plug("p", [ck("zz"), ck("aa")])] });
  w.layerState.aa.v = 5;
  assert.equal(w.wireHash(),
               Core.fnv1a(String(w.tickHash()) + "|aa:105,zz:100"));
});

test("attribution names the plugin layer", () => {
  const L = makeLayers(Core);
  const a = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  const b = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  const ref = Object.assign(L.project(a), a.layerSums());
  b.layerState.towers.list[2].key += 1;
  assert.equal(L.attribute(b, ref), "towers");
  // a base-layer difference is still named
  const c = Core.createWorld({ seed: 9, mode: "conquest", nHeroes: 2 });
  c.dots.delete(c.dots.values().next().value);
  assert.equal(L.attribute(c, ref), "pickups");
  // a {dots, live}-only reference still works as before
  assert.equal(L.attribute(c, L.project(a)), "dots");
});
