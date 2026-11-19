// owner-commands.test.mjs — SOLID split Task 7: OwnerCommands (the owner's
// commands, XC: their carrier, hold, TTL, drop and landing). Real
// RelayEvents and Transits; fake clock, sockets, timeline and registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { OwnerCommands } = require("../server/owner/owner-commands.cjs");
const { Transits } = require("../server/transit/transits.cjs");
const { RelayEvents } = require("../server/events.cjs");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const fakeClock = () => {
  let n = 0;
  return {
    now: () => 1000,
    setTimeout: () => ++n, clearTimeout: () => {},
    setInterval: () => ++n, clearInterval: () => {},
  };
};
const make = () => {
  const events = new RelayEvents();
  const sockets = [], logs = [], xs = [], rooms = new Map();
  const timeline = { pushLog: (r, e) => logs.push(e), revivalTick: () => ({ at: 7 }) };
  const transits = new Transits({
    wallets: {}, events, records: { ownedRec: () => null }, homes: { grid: null },
    knowledge: {}, timeline, seatAttacks: () => true, attackersIn: () => 0,
    tagOf: (cid) => "tag-" + cid, clients: () => sockets,
  });
  // a seat plays when its socket is open (no holes in these rooms)
  const seatLive = (r, i) => !!r.players[i] && r.players[i].readyState === 1;
  let seq = 0;
  const oc = new OwnerCommands({
    transits, events, clock: fakeClock(), xcHoldMs: 900, xcTtl: 2000, cmdMax: 1024,
    seatLive, reserved: () => false, timeline, registry: { get: (c) => rooms.get(c) },
    sendX: (...a) => xs.push(a), relayOnly: () => false, nextXcId: () => ++seq,
  });
  return { oc, events, sockets, logs, xs, rooms, transits };
};
const room = (players, extra = {}) => ({
  code: "MZ1", N: players.length, players, seq: 0, cmds: new Map(), ...extra,
});
const seated = (r) => r.players.forEach((p, i) => { if (p) p.__idx = i; });

test("the carrier is the lowest live seat", () => {
  const { oc } = make();
  const a = sock("a", { readyState: 3 }), b = sock("b"), c = sock("c");
  const r = room([a, b, c]);
  assert.equal(oc.carrierOf(r), b);
  assert.equal(oc.carrierOf(room([null, sock("d", { readyState: 3 })])), null);
});

test("the target never carries a command aimed at it", () => {
  const { oc } = make();
  const a = sock("a"), b = sock("b");
  const r = room([a, b]);
  assert.equal(oc.carrierFor(r, { target: 0 }), b);
  assert.equal(oc.carrierFor(r, { target: null }), a);
  assert.equal(oc.carrierFor(room([a, null]), { target: 0 }), null);
});

test("the relay stamps it itself when the target is the only live seat", () => {
  const t = make();
  const owner = sock("cid-O");
  const a = sock("cid-T");
  const r = room([a, null], { owner: "cid-O", ownerSeat: 1 });
  seated(r);
  r.transits = new Map([[0, { cid: "cid-T", owner: "cid-O" }]]);
  const e = { id: 5, seat: 1, c: { k: "truceOff", seat: 0 }, target: 0,
              cws: null, timer: 0, hold: 0, from: owner, late: false };
  r.xc = new Map([[5, e]]);
  t.oc.carryXC(r);
  assert.equal(r.xc.size, 0);
  assert.deepEqual(r.cmds.get(7), [[1, { k: "truceOff", seat: 0 }]]);
  assert.deepEqual(t.logs, [{ q: 1, t: "X", от: "релето", tk: 7, за: 1, xc: 5 }]);
  assert.deepEqual(t.xs, [[r, 7, 1, { k: "truceOff", seat: 0 }, null]]);
  assert.deepEqual(a.sent, []);   // the target was never handed it
});

test("a truceOff to a seat with no transit is refused at once", () => {
  const t = make();
  const owner = sock("cid-O");
  const r = room([sock("cid-A"), sock("cid-B")], { owner: "cid-O", ownerSeat: 0 });
  seated(r);
  t.rooms.set("MZ1", r);
  owner.room = r;
  const m = { t: "XC", c: { k: "truceOff", seat: 1 } };
  t.oc.onXC(owner, m, Buffer.from(JSON.stringify(m)));
  assert.deepEqual(owner.sent, [{ t: "XC", id: 1, ok: false }]);
  assert.equal(r.xc, undefined);
  assert.deepEqual(r.players[0].sent, []);
  assert.deepEqual(r.players[1].sent, []);
});

test("transitEnded drops queued commands aimed at the seat and answers ok:false", () => {
  const t = make();
  const owner = sock("cid-O");
  t.sockets.push(owner);
  const a = sock("cid-A"), b = sock("cid-T");
  const r = room([a, b], { owner: "cid-O", ownerSeat: 0 });
  seated(r);
  t.rooms.set("MZ1", r);
  owner.room = r;
  r.transits = new Map([[1, { cid: "cid-T", owner: "cid-O" }]]);
  const m = { t: "XC", c: { k: "truceOff", seat: 1 } };
  t.oc.onXC(owner, m, Buffer.from(JSON.stringify(m)));
  assert.equal(r.xc.size, 1);
  assert.deepEqual(a.sent, [{ t: "XR", id: 1, seat: 0, c: { k: "truceOff", seat: 1 }, hold: 900 }]);
  t.transits.endTransit(r, 1);
  assert.equal(r.xc.size, 0);
  assert.deepEqual(t.logs.map((l) => l.t), ["XC", "XC-"]);
  // the ok:false comes before the owner's transitEnd notice
  assert.deepEqual(owner.sent, [{ t: "XC", id: 1, ok: false },
                                { t: "transitEnd", code: "MZ1", seat: 1 }]);
});

test("a landed truceOff tells the owner transitOff", () => {
  const t = make();
  const owner = sock("cid-O");
  t.sockets.push(owner);
  const r = room([sock("cid-A"), sock("cid-T")], { owner: "cid-O", ownerSeat: 0 });
  r.transits = new Map([[1, { cid: "cid-T", owner: "cid-O" }]]);
  const e = { id: 3, seat: 0, c: { k: "truceOff", seat: 1 }, target: 1,
              cws: null, timer: 0, hold: 0, from: owner, late: false };
  r.xc = new Map([[3, e]]);
  t.oc.xcLanded(r, e, 42);
  assert.equal(r.xc.size, 0);
  assert.equal(r.transits.get(1).off, true);
  assert.deepEqual(owner.sent, [{ t: "transitOff", code: "MZ1", seat: 1, tick: 42 }]);
});
