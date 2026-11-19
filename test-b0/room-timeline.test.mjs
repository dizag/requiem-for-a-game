// room-timeline.test.mjs — SOLID split Task 2: RoomTimeline (the holes and
// spans of a seat, the X frontier, the room log, the common pause, the
// revival tick). Pure class, plain rooms, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");

const tl = () => new RoomTimeline({ logMax: 400, staleMs: 3000, tickMs: 50, margin: 29 });

test("pushLog appends with today's shape", () => {
  const t = tl(), r = { log: [] };
  t.pushLog(r, { q: 1, t: "V+DECL", seat: 0 });
  assert.deepEqual(r.log, [{ q: 1, t: "V+DECL", seat: 0 }]);
  for (let i = 0; i < 400; i++) t.pushLog(r, { q: i + 2 });
  // over LOG_MAX the oldest 100 go at once
  assert.equal(r.log.length, 301);
  assert.equal(r.log[0].q, 101);
});

test("spanOpen then spanClose records the hole", () => {
  const t = tl(), r = {};
  assert.equal(t.spanOpen(r, 1, 10), true);
  assert.equal(t.spanOpen(r, 1, 12), false);          // already open
  assert.deepEqual(r.vac.get(1), [[10, null]]);
  assert.equal(t.spanClose(r, 1, 20), true);
  assert.equal(t.spanClose(r, 1, 30), false);         // none open
  assert.deepEqual(r.vac.get(1), [[10, 20]]);
  t.spanOpen(r, 1, 40, "away");
  t.spanClose(r, 1, 50, "back");
  assert.deepEqual(r.vac.get(1), [[10, 20], [40, 50, "away", "back"]]);
  assert.equal(t.spanClose(r, 2, 5), false);
});

test("zeroInHole fills unfinalised ticks with 0", () => {
  const t = tl(), r = {};
  t.spanOpen(r, 0, 10); t.spanClose(r, 0, 12);
  t.spanOpen(r, 0, 20);
  const i = { t: "I", tick: 8, codes: [1, 2, 3, 4, 5, 6] };   // 8..13
  t.zeroInHole(r, 0, i);
  assert.deepEqual(i.codes, [1, 2, 0, 0, 5, 6]);
  const f = { t: "F", tick: 25, code: 7 };
  t.zeroInHole(r, 0, f);
  assert.equal(f.code, 0);
  const g = { t: "F", tick: 15, code: 7 };
  t.zeroInHole(r, 0, g);
  assert.equal(g.code, 7);
  const other = { t: "F", tick: 25, code: 7 };
  t.zeroInHole(r, 1, other);                          // no holes for seat 1
  assert.equal(other.code, 7);
});

test("backKind tells a resume from a take-over", () => {
  const t = tl(), r = {};
  assert.equal(t.backKind(r, 0), "in");
  t.spanOpen(r, 0, 10, "away");
  assert.equal(t.backKind(r, 0), "back");
  r.vac.get(0)[0][4] = [[30, "out"]];                 // away became out
  assert.equal(t.backKind(r, 0), "in");
  t.spanOpen(r, 1, 10);
  assert.equal(t.backKind(r, 1), "in");
});

test("seedTop starts a returning seat at its BACK tick", () => {
  const t = tl(), r = { proto: 1 };
  assert.equal(t.cutOn(r), true);
  assert.equal(t.topOf(r, 0), -1);
  t.seedTop(r, 0, 50);
  assert.equal(t.topOf(r, 0), 50);
  t.seedTop(r, 0, 40);                                // only raises
  assert.equal(t.topOf(r, 0), 50);
  t.seedTop(r, 0, 2.5);                               // not a tick
  assert.equal(t.topOf(r, 0), 50);
  const legacy = {};                                  // no proto, no cmds
  assert.equal(t.cutOn(legacy), false);
  t.seedTop(legacy, 0, 50);
  assert.equal(t.topOf(legacy, 0), -1);
});

test("revivalTick and pauseSend keep today's numbers and messages", () => {
  const t = tl(), sent = [];
  const live = { readyState: 1, pos: 100, posAt: 1000, send: (m) => sent.push(m) };
  const stale = { readyState: 1, pos: 500, posAt: 0, send: (m) => sent.push(m) };
  const r = { maxT: 90, players: [live, null, stale], watch: [{ readyState: 1, send: (m) => sent.push("w" + m) }] };
  assert.deepEqual(t.revivalTick(r, 4000, null), { at: 189, measured: 189, guess: 115, unknown: 1 });
  t.pauseSend(r, 2, true);
  assert.deepEqual(sent, ['{"t":"p","on":1,"src":2}', '{"t":"p","on":1,"src":2}', 'w{"t":"p","on":1,"src":2}']);
});
