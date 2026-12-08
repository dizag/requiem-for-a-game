// artifacts-layer.test.mjs — artifacts plan 2026-11-22, Task 5: the layer
// `artifacts` (pack, sel, dash, floor, bombs, flames, hit, nextBomb), its
// helpers and the intent rows next (selectNext) and use (useSelected, for
// now turnBack). While bombs stays registered (until Task 7) the artifacts
// use row answers only in a world without the bombs layer, so the use test
// runs on a plugin set without bombs.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const artifacts = (await import("../src/plugins/artifacts/index.js")).default;
const { versionFor } = await import("../src/plugins/artifacts/index.js");
const { artOf, packOf, selOf, setPack } = await import("../src/plugins/artifacts/layer.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { spendOne } = await import("../src/plugins/artifacts/pack.js");
const { INTENT, DIRS, HALF_TURN } = await import("../src/core/units.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");

const NEXT = INTENT.indexOf("next");
const USE = INTENT.indexOf("use");
const layer = artifacts.layers[0];
const slot = (type, count) => ({ type, count, left: null, hp: null });

// a started world with ghosts kept away
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
// a world whose layer holds one of every field
function filled(){
  const w = world();
  const s = artOf(w);
  setPack(w, w.heroes[0], [slot("jump", 2), { type: "shield", count: 1, left: 7, hp: 3 }]);
  s.sel[0] = 1;
  s.dash[0] = 4;
  s.floor.push({ key: 5005, type: "life", count: 1, left: null, hp: null });
  s.bombs.push({ id: 0, key: 6006, fuse: 9, by: 0 });
  s.flames.push({ id: 0, key: 7007, left: 3, by: 0 });
  s.hit[0] = [0];
  s.nextBomb = 1;
  return w;
}

test("the plugin carries the catalog sum in its version; STD has it after ghost-ambush", () => {
  assert.equal(artifacts.id, "artifacts");
  assert.equal(artifacts.version, versionFor(CATALOG));
  const ids = STD_PLUGINS.map(p => p.id);
  assert.equal(ids.indexOf("artifacts"), ids.indexOf("ghost-spread") + 1);   // owner 2026-12-08: POSITION and ghost-spread sit between ghost-ambush and artifacts
});

test("layer round-trips", () => {
  const w = filled();
  const snap = layer.serialize(w);
  const sum = layer.checksum(w);
  const v = world();
  layer.check(v, snap);
  layer.restore(v, snap);
  assert.deepEqual(layer.serialize(v), snap);
  assert.equal(layer.checksum(v), sum);
  // a deep copy: changing the restored world leaves the snapshot alone
  packOf(v, v.heroes[0])[0].count = 1;
  assert.equal(snap.pack[0][0].count, 2);
});

const BAD = {
  root:     () => null,
  pack:     d => { d.pack = { 0: [{ type: "nope", count: 1, left: null, hp: null }] }; },
  packN:    d => { d.pack = { 0: [{ type: "jump", count: 0, left: null, hp: null }] }; },
  sel:      d => { d.sel = { 0: -1 }; },
  dash:     d => { d.dash = { 0: 1.5 }; },
  floor:    d => { d.floor = [{ key: "x", type: "life", count: 1, left: null, hp: null }]; },
  bombs:    d => { d.bombs = [{ key: 1, fuse: 1, by: 0 }]; },
  flames:   d => { d.flames = [{ id: 0, key: 1, left: -1, by: 0 }]; },
  hit:      d => { d.hit = { 0: [ "a" ] }; },
  nextBomb: d => { d.nextBomb = -1; },
};
for (const [field, spoil] of Object.entries(BAD)) {
  test("bad snapshot throws: " + field, () => {
    const w = filled();
    const d = JSON.parse(JSON.stringify(layer.serialize(w)));
    const out = spoil(d) === null ? null : d;
    assert.throws(() => layer.check(w, out), /artifacts/);
  });
}

test("checksum enters wireHash", () => {
  const w = filled();
  const h0 = w.wireHash();
  artOf(w).sel[0] = 0;
  assert.notEqual(w.wireHash(), h0);
});

test("next cycles selection", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("jump", 1), slot("life", 1), slot("dash", 1)]);
  const seen = [];
  for (let i = 0; i < 3; i++){ w.stepTick([NEXT]); seen.push(artOf(w).sel[h.id]); }
  assert.deepEqual(seen, [1, 2, 0]);
  assert.equal(selOf(w, h).type, "jump");
});

test("use with empty pack does nothing", () => {
  const plugins = STD_PLUGINS;
  const w = world({ plugins });
  const h = w.heroes[0];
  for (let i = 0; i < 5; i++) w.stepTick([0]);
  const back = (h.h + HALF_TURN) % DIRS.length;
  assert.notEqual(h.want, back);
  w.stepTick([USE]);
  assert.notEqual(h.want, back, "no turn back");
});

test("sel stays valid after spend", () => {
  const w = world();
  const h = w.heroes[0];
  assert.equal(selOf(w, h), null);
  assert.equal(h.id in artOf(w).pack, false, "selOf only reads");
  w.stepTick([NEXT]);
  assert.equal(artOf(w).sel[h.id] ?? 0, 0);
  setPack(w, h, [slot("jump", 1), slot("life", 1)]);
  artOf(w).sel[h.id] = 1;
  spendOne(packOf(w, h), 1, CATALOG);
  assert.equal(selOf(w, h).type, "jump");
  spendOne(packOf(w, h), 0, CATALOG);
  assert.equal(selOf(w, h), null);
  w.stepTick([NEXT]);
  assert.equal(artOf(w).sel[h.id], 0);
});

test("setPack copies the slots and sets hp when given", () => {
  const w = world();
  const h = w.heroes[0];
  const mine = [slot("jump", 1)];
  setPack(w, h, mine, 7);
  mine[0].count = 9;
  assert.equal(packOf(w, h)[0].count, 1);
  assert.equal(h.hp, 7);
  setPack(w, h, []);
  assert.equal(h.hp, 7);
});
