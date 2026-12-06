// tempo-sync.test.mjs — maze tempo Task 6: TempoSync, the relay brings the
// maze's tempo (the square's, tempoOf) into the room as a relay-only
// command {k:"tempo", pct, at}.
//  1. a change in a running room is stamped with the countdown;
//  2. a round that starts or wakes gets the square's tempo at once, once;
//  3. a snapshot that already says it (now or pending) adds nothing;
//  4. a stamp that did not land is not remembered;
//  5. a room without the plugin or without a square is never stamped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TempoSync } = require("../server/world/tempo-sync.cjs");
const { DEFAULTS: REAL } = await import("../src/config/numbers.js");
// these tests pin the slider arithmetic on a neutral base of 100; the real
// base (160 since 2026-12-06) is pinned by numbers.test.mjs
const DEFAULTS = { ...REAL, TEMPO_BASE_PACMAN: 100, TEMPO_BASE_WEAVE: 100 };

const PAC = "pacman-28x31-portals", WEAVE = "weave-50x70-portals";

// one square (3,4) gen 2 with its room; T = the tick a stamp lands at
function setup({ T = 400, nums = DEFAULTS, form = PAC, ...room } = {}) {
  const sq = { x: 3, y: 4, gen: 2, code: "SQ-1", form };
  const r = { code: "ROOM-1", sq: { x: 3, y: 4, gen: 2 }, cmds: new Map(),
              plugins: ["core-cmds", "tempo"], ...room };
  const s = { sq, r, stamped: [], seats: [], lands: true };
  const stamps = { tickOf: () => T,
                   stamp: (room, seat, c) => { if (!s.lands) return null;
                                               s.stamped.push(c); s.seats.push(seat); return T; } };
  const grid = { byCode: (code) => (code === sq.code ? sq : null),
                 at: (x, y) => (x === sq.x && y === sq.y ? sq : null) };
  s.sync = new TempoSync({ registry: { values: () => [{ code: "OTHER", sq: { x: 9, y: 9, gen: 0 } }, r] },
                           homes: { grid }, stamps, nums });
  return s;
}

test("a change in a running room: stamped with the 5 s countdown", () => {
  const s = setup({ T: 400 }); s.sq.tempo = 120; s.sync.change(s.sq.code);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 500 }]);
  assert.deepEqual(s.seats, [null]);
});

test("a change back to what the round runs at stamps nothing; the next one does", () => {
  const s = setup(); s.sync.change(s.sq.code);
  assert.deepEqual(s.stamped, []);
  s.sq.tempo = 90; s.sync.change(s.sq.code); s.sync.change(s.sq.code);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 90, at: 500 }]);
});

test("a change of a square with no room, or an unknown code, stamps nothing", () => {
  const s = setup(); s.sq.tempo = 120; s.r.sq = { x: 3, y: 4, gen: 1 };   // an older life of the square
  s.sync.change(s.sq.code); s.sync.change("no-such");
  assert.deepEqual(s.stamped, []);
});

test("a room that is not running (tickOf null) is not stamped on a change", () => {
  const s = setup({ T: null }); s.sq.tempo = 120; s.sync.change(s.sq.code);
  assert.deepEqual(s.stamped, []);
});

test("review focus 3: a fresh round of a maze set to 120 gets it at once on the first join, once", () => {
  const s = setup(); s.sq.tempo = 120;
  s.sync.onJoin(s.r); s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 0 }]);
});

test("a fresh round of a maze at 100 gets no command", () => {
  const s = setup(); s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, []);
});

test("review focus 3: a woken round whose snapshot says 100 while the square says 90", () => {
  const s = setup({ base: { layers: { tempo: { pct: 100, next: null } } }, baseAt: 10 }); s.sq.tempo = 90;
  s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 90, at: 0 }]);
});

test("a woken round whose snapshot says 120 on a square back at 100 is brought to 100", () => {
  const s = setup({ base: { layers: { tempo: { pct: 120, next: null } } }, savedBase: true });
  s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 100, at: 0 }]);
});

// final review: a pending change's tick belongs to the round the snapshot
// was taken in (a rebuilt round's clock starts at 0 again), so it is not
// trusted: the square's tempo is set at once, which also drops the old wait
test("final review: a snapshot with a pending change is unknown: the square's tempo at once, once", () => {
  for (const want of [120, 100, 90]) {
    const s = setup({ base: { layers: { tempo: { pct: 100, next: { pct: 120, at: 306 } } } }, baseAt: 10 });
    s.sq.tempo = want; s.sync.onJoin(s.r); s.sync.onJoin(s.r);
    assert.deepEqual(s.stamped, [{ k: "tempo", pct: want, at: 0 }], "the square says " + want);
  }
});

test("a woken round whose snapshot cannot be read is stamped (unknown)", () => {
  for (const base of [null, {}, { layers: {} }, { layers: { tempo: { pct: "x" } } }]) {
    const s = setup({ base, baseAt: 10 }); s.sync.onJoin(s.r);
    assert.deepEqual(s.stamped, [{ k: "tempo", pct: 100, at: 0 }], JSON.stringify(base));
  }
});

test("nobody live (stamp returns null): not remembered, the next join stamps", () => {
  const s = setup(); s.sq.tempo = 120; s.lands = false;
  s.sync.onJoin(s.r); s.sync.change(s.sq.code);
  assert.deepEqual(s.stamped, []);
  s.lands = true; s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 0 }]);
});

test("a room without the tempo plugin, or without a square, is never stamped", () => {
  const a = setup({ plugins: ["core-cmds"] }); a.sq.tempo = 120;
  a.sync.onJoin(a.r); a.sync.change(a.sq.code);
  const b = setup({ sq: null }); b.sq.tempo = 120;
  b.sync.onJoin(b.r); b.sync.change(b.sq.code);
  const c = setup({ plugins: undefined }); c.sq.tempo = 120; c.sync.onJoin(c.r);
  assert.deepEqual([a.stamped, b.stamped, c.stamped], [[], [], []]);
});

test("a gray maze on a map whose base is 110 starts at 110", () => {
  const s = setup({ nums: { ...DEFAULTS, TEMPO_BASE_WEAVE: 110 }, form: WEAVE });
  s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 110, at: 0 }]);
});

test("a new round (new r.cmds) is looked at again", () => {
  const s = setup(); s.sq.tempo = 120; s.sync.onJoin(s.r);
  s.r.cmds = new Map(); s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 0 }, { k: "tempo", pct: 120, at: 0 }]);
});
