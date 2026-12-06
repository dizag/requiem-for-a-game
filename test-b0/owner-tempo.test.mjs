// owner-tempo.test.mjs — maze tempo Task 5: OwnerTempo, the owner's slider
// of a maze ({t:"tempo", code[, v]}).
//  1. the owner sets a value: on the square, saved, synced into the room,
//     the maps repainted, answered with the cooldown;
//  2. a read answers and changes nothing;
//  3. not the owner (or no such square): refused.tempoOwner;
//  4. a value out of the range or off the step: refused.tempoValue;
//  5. a second change inside the cooldown: refused.tempoWait with the
//     seconds left; after it, accepted;
//  6. the same value again starts no cooldown; the cooldown is per maze;
//  7. "tempo" is a relay-only command on both sides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { OwnerTempo } = require("../server/world/owner-tempo.cjs");
const { createGrid } = require("../relay-world.cjs");
const WORLD = require("../src/config/world.json");
const { DEFAULTS: REAL } = await import("../src/config/numbers.js");
// these tests pin the slider arithmetic on a neutral base of 100; the real
// base (160 since 2026-12-06) is pinned by numbers.test.mjs
const DEFAULTS = { ...REAL, TEMPO_BASE_PACMAN: 100, TEMPO_BASE_WEAVE: 100 };
const { RELAY_ONLY } = await import("../src/adapters/net-relay/relay-protocol.js");

// a grid with three squares: a and c owned by cid "o", b by "x"
function setup(nums = DEFAULTS) {
  let n = 0;
  const grid = createGrid({ world: WORLD, rnd: () => ++n });
  const a = grid.place("o"), b = grid.place("x"), c = grid.place("o2");
  const recs = new Map([[a.code, { cid: "o" }], [b.code, { cid: "x" }], [c.code, { cid: "o" }]]);
  const s = { grid, a, b, c, t: 1000, saved: [], sent: [], changed: [], pushed: [] };
  grid.changed();   // the places are not this test's saves
  s.tempo = new OwnerTempo({
    records: { recAt: (sq) => (sq ? recs.get(sq.code) || null : null) },
    homes: { grid, saveGrid: () => { s.saved.push(...grid.changed()); } },
    knowledge: { pushAll: () => s.pushed.push("all") },   // every map shows the tempo of an owned square
    sync: { change: (code) => s.changed.push(code) },
    clock: { now: () => s.t }, nums, send: (ws, m) => s.sent.push(m),
  });
  return s;
}
const ws = (cid) => ({ cid });
const set = (s, v, code = s.a.code) => s.tempo.onTempo(ws("o"), { t: "tempo", code, v });

test("owner sets 120: stored, saved, synced, answered with the cooldown", () => {
  const s = setup(); s.tempo.onTempo(ws("o"), { t: "tempo", code: s.a.code, v: 120 });
  assert.equal(s.grid.byCode(s.a.code).tempo, 120); assert.equal(s.saved.length, 1);
  assert.deepEqual(s.changed, [s.a.code]);
  assert.deepEqual(s.pushed, ["all"]);
  assert.deepEqual(s.sent, [{ t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 20 }]);
});

test("a read answers without changing anything", () => {
  const s = setup(); s.tempo.onTempo(ws("o"), { t: "tempo", code: s.a.code });
  assert.deepEqual(s.sent, [{ t: "tempo", code: s.a.code, v: 100, pct: 100, wait: 0 }]);
  assert.equal(s.saved.length, 0); assert.deepEqual(s.changed, []);
});

test("a read inside the cooldown tells the seconds left", () => {
  const s = setup(); set(s, 120); s.t += 500;
  s.tempo.onTempo(ws("o"), { t: "tempo", code: s.a.code });
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 20 });
});

test("the percent follows the map's base", () => {
  const s = setup({ ...DEFAULTS, TEMPO_BASE_PACMAN: 110, TEMPO_BASE_WEAVE: 110 }); set(s, 120);
  assert.equal(s.sent[0].pct, 132);
});

test("not the owner: refused.tempoOwner (set and read)", () => {
  const s = setup();
  s.tempo.onTempo(ws("x"), { t: "tempo", code: s.a.code, v: 120 });
  s.tempo.onTempo(ws("x"), { t: "tempo", code: s.a.code });
  const no = { t: "tempo", code: s.a.code, v: 100, pct: 100, wait: 0, refused: "refused.tempoOwner" };
  assert.deepEqual(s.sent, [no, no]);
  s.sent.length = 0;
  s.tempo.onTempo(ws("o"), { t: "tempo", code: "no-such", v: 120 });
  s.tempo.onTempo(ws("o"), { t: "tempo", code: 7 });
  assert.deepEqual(s.sent, [
    { t: "tempo", code: "no-such", v: null, pct: null, wait: 0, refused: "refused.tempoOwner" },
    { t: "tempo", code: 7, v: null, pct: null, wait: 0, refused: "refused.tempoOwner" }]);
  assert.equal(s.grid.byCode(s.a.code).tempo ?? null, null);
  assert.equal(s.saved.length, 0); assert.deepEqual(s.changed, []);
});

test("a socket without an id gets no answer", () => {
  const s = setup(); s.tempo.onTempo({}, { t: "tempo", code: s.a.code, v: 120 });
  s.tempo.onTempo(ws("o"), null);
  assert.deepEqual(s.sent, []); assert.equal(s.saved.length, 0);
});

test("review focus 4: bad values refused.tempoValue, nothing stored", () => {
  const s = setup();
  for (const v of [79, 151, 81, 500, "120", null, NaN, Infinity, 99.5, [100], { v: 100 }, 0, -100]) {
    set(s, v);
    assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 100, pct: 100, wait: 0,
                                     refused: "refused.tempoValue" }, String(v));
  }
  assert.equal(s.grid.byCode(s.a.code).tempo ?? null, null);
  assert.equal(s.saved.length, 0); assert.deepEqual(s.changed, []);
});

test("review focus 4: a second change inside 20 s is refused.tempoWait with the seconds left", () => {
  const s = setup(); set(s, 120); s.t += 15000; set(s, 90);
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 5, refused: "refused.tempoWait", n: 5 });
  assert.deepEqual(s.changed, [s.a.code]);
  assert.equal(s.grid.byCode(s.a.code).tempo, 120);
  s.t += 4001; set(s, 90);
  assert.equal(s.sent.pop().refused, "refused.tempoWait");   // 999 ms left is still 1 s
  s.t += 999; set(s, 90);
  assert.equal(s.grid.byCode(s.a.code).tempo, 90);
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 90, pct: 90, wait: 20 });
});

test("the same value again: no cooldown, no sync", () => {
  const s = setup(); set(s, 100);
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 100, pct: 100, wait: 0 });
  assert.equal(s.saved.length, 0); assert.deepEqual(s.changed, []); assert.deepEqual(s.pushed, []);
  set(s, 120);
  assert.equal(s.grid.byCode(s.a.code).tempo, 120);
  set(s, 120);   // inside the cooldown, yet the same value: answered as it stands
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 20 });
  assert.deepEqual(s.changed, [s.a.code]);
});

test("the cooldown is per maze", () => {
  const s = setup(); set(s, 120); set(s, 90, s.c.code);
  assert.equal(s.grid.byCode(s.c.code).tempo, 90);
  assert.deepEqual(s.changed, [s.a.code, s.c.code]);
});

test("tempo is relay-only on both sides", () => {
  assert.equal(require("../server/config/relay-limits.cjs").RELAY_ONLY.has("tempo"), true);
  assert.equal(RELAY_ONLY.has("tempo"), true);   // src/adapters/net-relay/relay-protocol.js
});
