// tempo-plugin.test.mjs — maze tempo (spec 2026-12-06, plan Task 2): the
// core plugin `tempo`. One percent in the game state (the layer `tempo`
// {pct, next}) multiplies the speed of heroes and ghosts; the relay-only
// command {k:"tempo", pct, at} changes it at a tick; the pending change is
// in the snapshot and the wire hash, never in the rules hash.
import { test } from "node:test";
import assert from "node:assert/strict";

const Base = await import("./fixtures/core.mjs");
const { started } = await import("./fixtures/art-bombs.mjs");
const TEMPO = (await import("../src/plugins/tempo/index.js")).default;

const on = (opts = {}) => started(Base, { seed: 2, mode: "conquest", ...opts });
const kHero = (w) => w.machine.value("speed", "hero", "pace", w, w.heroes[0]);
const kGhost = (w) => w.machine.value("speed", "ghost", "pace", w, w.ghosts[0]);
const cmd = (w, pct, at) => w.applyCmd(0, { k: "tempo", pct, at });

test("100 % changes nothing: same {pace, k} as a set without the plugin", () => {
  const a = on(), b = started(Base, { seed: 2, mode: "conquest", plugins: Base.STD_PLUGINS.filter(p => p.id !== "tempo") });
  assert.deepEqual(kHero(a), kHero(b)); assert.deepEqual(kGhost(a), kGhost(b));
});
test("120 % now: k of hero and ghost is 1.2x, pace untouched", () => {
  const w = on(), h0 = kHero(w), g0 = kGhost(w);
  assert.equal(cmd(w, 120, 0), true);
  assert.equal(kHero(w).k, (h0.k * 1200 / 1000) | 0); assert.equal(kHero(w).pace, h0.pace);
  assert.equal(kGhost(w).k, (g0.k * 1200 / 1000) | 0);
});
test("a future `at`: old speed until that tick, new from it on; the view counts down", () => {
  const w = on(), k0 = kHero(w).k, at = w.tick + 5;
  cmd(w, 150, at);
  assert.deepEqual(TEMPO.viewData(w), { pct: 100, next: { pct: 150, left: 5 } });
  while (w.tick < at) { assert.equal(kHero(w).k, k0); w.stepTick(); }
  assert.equal(kHero(w).k, (k0 * 1500 / 1000) | 0);
  assert.deepEqual(TEMPO.viewData(w), { pct: 150, next: null });
});
test("a newer command replaces a pending one; a due one is folded first", () => {
  const w = on();
  cmd(w, 150, w.tick + 5); cmd(w, 90, w.tick + 3);
  assert.deepEqual(w.layerState.tempo, { pct: 100, next: { pct: 90, at: w.tick + 3 } });
  for (let i = 0; i < 4; i++) w.stepTick();
  cmd(w, 120, w.tick + 10);
  assert.deepEqual(w.layerState.tempo, { pct: 90, next: { pct: 120, at: w.tick + 10 } });
});
test("review focus 2: a snapshot taken mid-countdown restores the pending change", () => {
  const a = on(); cmd(a, 80, a.tick + 40); a.stepTick();
  const b = on(); b.restore(JSON.parse(a.serialize()));
  assert.equal(b.wireHash(), a.wireHash());
  for (let i = 0; i < 60; i++) { a.stepTick(); b.stepTick(); }
  assert.equal(b.wireHash(), a.wireHash());
  assert.equal(TEMPO.viewData(b).pct, 80);
});
test("the wire hash sees the tempo; the rules hash does not", () => {
  const a = on(), b = on(), rules = Base.sessionHash(Base.loadPlugins(Base.STD_PLUGINS));
  cmd(a, 120, 0);
  assert.notEqual(a.wireHash(), b.wireHash());
  assert.equal(Base.sessionHash(Base.loadPlugins(Base.STD_PLUGINS)), rules);
});
test("bad commands are refused and change nothing", () => {
  const w = on(), h = w.wireHash();
  for (const c of [{ pct: 0, at: 0 }, { pct: 1001, at: 0 }, { pct: 120.5, at: 0 }, { pct: "120", at: 0 }, { pct: 120, at: -1 }, { pct: 120 }])
    assert.equal(w.applyCmd(0, { k: "tempo", ...c }), false, JSON.stringify(c));
  assert.equal(w.wireHash(), h);
});
test("classic has no tempo layer", () => {
  const w = Base.createWorld({ seed: 2 });
  assert.equal(w.layerState.tempo, undefined);
  assert.equal(TEMPO.viewData(w), null);
});
test("a restore refuses a broken layer", () => {
  const snap = JSON.parse(on().serialize());
  for (const bad of [{ pct: 0, next: null }, { pct: "x", next: null }, { pct: 100, next: { pct: 1 } },
                     { pct: 100, next: { pct: 120, at: -1 } }, { pct: 100 }, null]) {
    const s = structuredClone(snap); s.layers.tempo = bad;
    assert.throws(() => on().restore(s), /invalid layer tempo/, JSON.stringify(bad));
  }
});

// final review: next.at is a tick of the round the snapshot was taken in; a
// rebuilt owned round (restore + rebase) starts its clock at 0 again
test("final review: a snapshot taken after the switch says the new percent, with nothing pending", () => {
  const a = on(); cmd(a, 120, a.tick + 5);
  for (let i = 0; i < 9; i++) a.stepTick();
  const snap = JSON.parse(a.serialize());
  assert.deepEqual(snap.layers.tempo, { pct: 120, next: null });
  const b = on(); b.restore(snap);
  assert.equal(b.wireHash(), a.wireHash());
  assert.deepEqual(TEMPO.viewData(b), { pct: 120, next: null });
});
