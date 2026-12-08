// owner-bait-reports.test.mjs — final review C1 / I1: the bait reports go
// the real path. Each seat sends {t:"K"} into a real MissionReports; the
// agreed "report" goes over a real RelayEvents to OwnerBait. (owner-bait.test
// emits "report" on the bus directly, which skipped the KINDS filter.)
// Real Outcomes, SeatQueries, RoomTimeline; fake clock, sockets, stamps, kits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MissionReports, reportKey, REPORT_KINDS } = require("../server/mission/mission-reports.cjs");
const { Outcomes } = require("../server/rooms/outcomes.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { RoomTimeline } = require("../server/rooms/room-timeline.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { OwnerBait } = require("../server/world/owner-bait.cjs");

const TICK = 20;
const SQ = { code: "M1", x: 4, y: 5, gen: 1 };
const sock = (cid) => {
  const s = { cid, readyState: 1, topAt: 100000, sent: [] };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};

// one maze room, the owner "A" seated in it (seat 0), a guest "B" (seat 1)
function build({ seated = true } = {}) {
  const clock = { now: () => 100000, setTimeout: () => 0, clearTimeout: () => {} };
  const timeline = new RoomTimeline({ logMax: 200, staleMs: 3000, tickMs: 50, margin: 5 });
  const rooms = new Map(), queries = new SeatQueries(), events = new RelayEvents();
  const outcomes = new Outcomes({
    registry: rooms, timeline, clock, queries, snapJudge: { noteH: () => {} },
    records: { ownedRec: () => null }, conquests: {}, killRoom: () => {},
    oWait: 2000, oLag: 10, oAhead: 40, oPoll: 200, cmdMax: 1024,
  });
  const reports = new MissionReports({ registry: rooms, queries, outcomes, events, timeline, clock,
                                       oPoll: 200, oAhead: 40, cmdMax: 1024 });
  const a = sock("A"), b = sock("B");
  const r = { code: "R-maze", sq: { x: 4, y: 5, gen: 1 }, N: 2, players: [a, b], seq: 0, log: [], rules: "ab",
              started: true, top: new Map([[0, 22], [1, 21]]), cmds: new Map(), plugins: ["mission", "artifacts"], map: "m" };
  [a, b].forEach((p, i) => { p.room = r; p.idx = i; });
  rooms.set(r.code, r);
  const stamps = [], kitLog = [];
  const kits = {
    seatOf: () => (seated ? { r, seat: 0 } : null),
    kitOf: () => ({ pack: [{ type: "bombs", count: 3 }], hp: 3, rescue: 0 }),
    takeOne: (pid, type) => ({ left: null, hp: null }),
    add: (pid, g) => { kitLog.push(["add", pid, g]); },
    giveAt: (rr, st, g) => { kitLog.push(["giveAt", rr.code, st, g]); return 3; },
  };
  const grid = { byCode: (c) => (c === "M1" ? { ...SQ } : null), at: (x, y) => (x === 4 && y === 5 ? { ...SQ } : null) };
  const ob = new OwnerBait({
    records: { recAt: (sq) => (sq && sq.x === 4 ? { cid: "A" } : null) }, homes: { grid }, kits,
    stamps: { tickOf: () => TICK, stamp: (rr, by, c) => { stamps.push([rr.code, by, c]); return TICK; } },
    registry: rooms, events, send: () => {},
  });
  // both seats report e for TICK, as their worlds do
  const both = (e) => { for (const s of [a, b]) reports.onReport(s, { t: "K", tick: TICK, r: { ...e }, h: 7 }, { length: 60 }); };
  return { ob, a, both, stamps, kitLog };
}
const ask = { t: "bait", code: "M1", type: "bombs", x: 2, y: 3 };
const baitSets = (stamps) => stamps.filter(([, , c]) => c.k === "baitSet");

test("the relay's report kinds include the bait reports", () => {
  for (const k of ["baitTook", "baitBack"]) assert.ok(REPORT_KINDS.has(k), k);
});

test("C1: an agreed baitTook through MissionReports stamps the baitSet", () => {
  const { ob, a, both, stamps } = build();
  ob.onBait(a, ask);
  assert.deepEqual(stamps, [["R-maze", 0, { k: "packTake", seat: 0, type: "bombs" }]]);
  both({ k: "baitTook", seat: 0, type: "bombs", left: 4, hp: null, ref: "0" });
  assert.deepEqual(baitSets(stamps), [["R-maze", null, { k: "baitSet", type: "bombs", count: 1, left: 4, hp: null, x: 2, y: 3 }]]);
});

test("C1: an agreed baitBack through MissionReports goes back to the owner's pack", () => {
  const { both, kitLog } = build();
  both({ k: "baitBack", type: "dash", count: 1, left: 3, hp: null, ref: "0" });
  assert.deepEqual(kitLog, [["add", "A", { type: "dash", count: 1 }], ["giveAt", "R-maze", 0, { type: "dash", count: 1 }]]);
});

test("I1: two baitBack of one tick (old bait back, new cell refused) both come back", () => {
  const { both, kitLog } = build({ seated: false });
  both({ k: "baitBack", type: "bombs", count: 1, left: null, hp: null, ref: "0" });
  both({ k: "baitBack", type: "shield", count: 1, left: 40, hp: 1, ref: "1" });
  assert.deepEqual(kitLog, [["add", "A", { type: "bombs", count: 1 }], ["add", "A", { type: "shield", count: 1 }]]);
});

test("I1: two baitTook of one seat in one tick answer both waiting asks", () => {
  const { ob, a, both, stamps } = build();
  ob.onBait(a, ask);
  ob.onBait(a, { ...ask, x: 6, y: 6 });
  both({ k: "baitTook", seat: 0, type: "bombs", left: null, hp: null, ref: "0" });
  both({ k: "baitTook", seat: 0, type: "bombs", left: null, hp: null, ref: "1" });
  assert.deepEqual(baitSets(stamps).map(([, , c]) => [c.x, c.y]), [[2, 3], [6, 6]]);
});

test("the ref keeps the keys apart; the type is not in the key", () => {
  const e = { k: "baitBack", type: "bombs", count: 1 };
  assert.notEqual(reportKey(TICK, { ...e, ref: "0" }), reportKey(TICK, { ...e, ref: "1" }));
  assert.equal(reportKey(TICK, { ...e, ref: "0" }), reportKey(TICK, { ...e, type: "shield", ref: "0" }));
});
