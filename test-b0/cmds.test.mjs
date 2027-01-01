// cmds.test.mjs — net protocol §6.2 (plan Task 4): commands come from a
// registry the plugins declare. A plugin's `cmds: {k: {check, apply}}` is
// merged by loadPlugins into bundle.cmds (a key twice throws);
// w.applyCmd(seat, c) -> boolean looks c.k up there, runs check(w, seat, c)
// and, only on true, apply(w, seat, c). Unknown k or a false check = false
// and the world untouched — the same refusal on every machine, so a replay
// of the same commands lands on the same hash.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins, sessionHash } = await import("../src/core/plugins.js");
const { buildBundle, splitBundle, replayBundle } =
  await import("../src/adapters/net-relay/catchup.js");

const plug = (id, cmds) => ({ id, version: 1, layers: [], kinds: [], templates: [], hooks: {}, cmds });
const nop = { check: () => true, apply: () => {} };
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];

function ownedWorld(seed){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts: 2 }); // maps start 1
  assert.equal(w.mode, "owned");
  assert.equal(w.ownerSeat, 0);
  return w;
}
function patrol(w, ghost, r, onDetect){
  const [gx, gy] = cellOf(w.ghosts[ghost]);
  // owner 2026-12-08: round patrol: a centre (the ghost's cell); r is unused now
  return { k: "tpl", ghost, kind: "ghost.patrol", center: [gx, gy], onDetect, range: 4 };
}
function codesOf(seed, n){
  let s = seed >>> 0; const out = [];
  for (let i = 0; i < n; i++){
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out.push((s >>> 16) % 7 === 0 ? 1 + ((s >>> 8) % 3) : 0);
  }
  return out;
}

test("duplicate cmd key throws", () => {
  assert.throws(() => loadPlugins([plug("a", { x: nop }), plug("b", { x: nop })]),
                /^Error: plugin b: cmd twice: x$/);
  // a plugin cannot take over a command another plugin owns
  assert.throws(() => loadPlugins([...Core.STD_PLUGINS, plug("c", { own: nop })]),
                /cmd twice: own/);
  assert.throws(() => loadPlugins([plug("d", { y: { check: () => true } })]),
                /plugin d: cmd y needs check and apply/);
});

// ghost modifiers Task 1: ghost-mods adds the cmd "mod"
test("bundle.cmds: frozen, STD owns exit/mod/own/portalBack/portalIn/portalOut/portalWrap/tpl/tplClear/truceOff; sessionHash covers the keys", () => {
  const b = loadPlugins(Core.STD_PLUGINS);
  assert.ok(Object.isFrozen(b.cmds));
  assert.deepEqual(Object.keys(b.cmds).sort(), ["baitClear", "baitSet", "carry", "exit", "give", "kit", "mod", "own", "packTake", "pkgClear", "pkgDrop", "pkgPlace", "portalBack", "portalIn", "portalOut", "portalWrap", "tempo", "tpl", "tplClear", "truceOff"]);   // maze tempo (spec 2026-12-06): + tempo; ghost command: + baitClear/baitSet/packTake (artifacts)
  // bombs spec: bombs is appended last; world map Task 2: portals after it;
  // artifacts T7: bombs is gone (an artifact)
  // (its commands portalBack / portalIn / portalOut; Task 3: truceOff);
  // artifacts Task 5: artifacts right after ghost-ambush (no commands)
  assert.deepEqual(Core.STD_PLUGINS.map(p => p.id), ["core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route", "ghost-hunt", "ghost-orders", "ghost-ambush", "ghost-position", "ghost-spread", "artifacts", "portals", "mission", "spawn-shield", "tempo", "gates"]);   // owner 2026-12-08: + ghost-position after the ambush; maze tempo (spec 2026-12-06): + tempo, last
  // spawn-shield (owner 2026-11-29): appended last, no commands
  const a = loadPlugins([plug("p", { x: nop })]), c = loadPlugins([plug("p", { z: nop })]);
  // state machine Task 16: no rule table any more (no a.table); the ids
  // and the cmd keys are what differs
  assert.equal(a.table, undefined);
  assert.deepEqual(a.ids, c.ids);
  assert.notEqual(sessionHash(a), sessionHash(c), "the cmd keys are not in sessionHash");
});

test("unknown cmd ignored", () => {
  const w = ownedWorld(5);
  for (let t = 0; t < 20; t++) w.stepTick();
  const h0 = w.tickHash(), s0 = w.serialize();
  for (const c of [{ k: "nope" }, { k: "toString" }, { k: "__proto__" }, { k: 1 }, {}, null, "own"]){
    assert.equal(w.applyCmd(0, c), false, JSON.stringify(c));
    assert.equal(w.tickHash(), h0);
    assert.equal(w.serialize(), s0);
  }
});

test("tpl from non-owner seat ignored", () => {
  const w = ownedWorld(5);
  const s0 = w.serialize(), h0 = w.tickHash();
  assert.equal(w.applyCmd(1, patrol(w, 0, 3, "aggressive")), false);
  assert.equal(w.applyCmd(1, { k: "tplClear", ghost: 0 }), false);
  assert.equal(w.tickHash(), h0);
  assert.equal(w.serialize(), s0);
  assert.equal(w.tpl[0], null);
});

test("tpl from owner applies", () => {
  const w = ownedWorld(5);
  const c = patrol(w, 0, 3, "aggressive");
  assert.equal(w.applyCmd(0, c), true);
  assert.equal(w.tpl[0].kind, "ghost.patrol");
  assert.deepEqual(w.tpl[0].center, c.center);   // owner 2026-12-08: round patrol
  assert.equal(w.applyCmd(0, { k: "tplClear", ghost: 0 }), true);
  assert.equal(w.tpl[0], null);
});

test("cmd check runs in replay", () => {
  const seed = 4242, N = 70;
  // the relay's base: the owner's maze in its owned shape (two seats)
  const base = JSON.parse(ownedWorld(seed).serialize());
  const fresh = () => Core.createWorld({ seed, nHeroes: 2, mode: "conquest" });
  const probe = fresh();
  probe.restore(base); probe.rebase();
  // [tick, seat, c]: seat 1 is not the owner -> refused live and in replay
  const cmds = [
    [12, 0, patrol(probe, 0, 3, "aggressive")],
    [30, 1, { k: "tplClear", ghost: 0 }],
    [55, 1, patrol(probe, 0, 6, "passive")],
    [60, 0, patrol(probe, 1, 2, "passive")],
    [62, 0, { k: "nope" }],
  ];
  const codes = [codesOf(7, N), codesOf(8, N)];
  const live = fresh();
  live.restore(base); live.rebase();
  const results = [];
  for (let t = 0; t < N; t++){
    for (const [ct, s, c] of cmds) if (ct === t) results.push(live.applyCmd(s, c));
    live.stepTick([codes[0][t], codes[1][t]]);
  }
  assert.deepEqual(results, [true, false, false, true, false]);
  assert.equal(live.tpl[0].onDetect, "aggressive", "a refused cmd changed the live world");

  const byTick = new Map();
  for (const [t, s, c] of cmds){
    if (!byTick.has(t)) byTick.set(t, []);
    byTick.get(t).push([s, c]);
  }
  const room = { seed, N: 2, free: new Set(), base, cmds: byTick, worldOpts: { mode: "conquest" },
                 arch: new Map(codes.map((row, s) => [s, new Map(row.map((v, t) => [t, v]))])) };
  const b = buildBundle(room, Core, { window: 20 });
  assert.ok(b.ok, b.why);
  assert.equal(b.T0, 50); assert.equal(b.C, N);
  const { bundle } = splitBundle(b.msg);
  const rw = fresh();
  const r = replayBundle(rw, bundle);
  assert.ok(r.ok, r.why);
  assert.equal(rw.wireHash(), live.wireHash());
  assert.equal(rw.serialize(), live.serialize());
});

// artifacts Task 9: kit / give are read by two plugins (artifacts: pack
// and hp; mission: rescue). Entries marked `shared` on both sides merge
// into one: every check must allow it, the applies run in plugin order.
test("shared cmd keys merge: all checks, applies in plugin order", () => {
  const seen = [];
  const part = (id, ok) => ({ shared: true, check: () => ok, apply: () => { seen.push(id); } });
  const b = loadPlugins([plug("a", { x: part("a", true) }), plug("b", { x: part("b", true) })]);
  assert.equal(b.cmds.x.check(null, 0, {}), true);
  b.cmds.x.apply(null, 0, {});
  assert.deepEqual(seen, ["a", "b"]);
  const no = loadPlugins([plug("a", { x: part("a", true) }), plug("b", { x: part("b", false) })]);
  assert.equal(no.cmds.x.check(null, 0, {}), false);
  // only when both sides say so
  assert.throws(() => loadPlugins([plug("a", { x: part("a", true) }), plug("b", { x: nop })]),
                /^Error: plugin b: cmd twice: x$/);
  assert.throws(() => loadPlugins([plug("a", { x: nop }), plug("b", { x: part("b", true) })]),
                /^Error: plugin b: cmd twice: x$/);
});
