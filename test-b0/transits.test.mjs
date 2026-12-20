// transits.test.mjs — SOLID split Task 6: Transits (the owner's notices,
// the transit's settlement, earned points). Real wallets and RelayEvents;
// fake store, sockets, records and timeline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Transits } = require("../server/transit/transits.cjs");
const { RelayEvents } = require("../server/events.cjs");
const Wallet = require("../relay-wallet.cjs");
const { DEFAULTS } = require("../src/config/numbers.js");
const { bankedOf } = require("../src/config/wallet-rate.js");

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const make = () => {
  const store = { addPoints: () => Promise.resolve() };
  const wallets = Wallet.createWallets(store, () => () => {});
  const events = new RelayEvents();
  const sockets = [];
  const transits = new Transits({
    wallets, events, records: { ownedRec: () => null }, homes: { grid: null },
    knowledge: {}, timeline: { pushLog: () => {} },
    seatAttacks: () => true, attackersIn: () => 0,
    tagOf: (cid) => "tag-" + cid, clients: () => sockets,
  });
  return { transits, wallets, events, sockets };
};
// a join's turn as the relay runs it: the fee paid, then the seat
const payAndSeat = ({ wallets }, ws, r, fee) => {
  wallets.pay(ws.cid, "cid-O", fee, r.code);
  ws.paid = { fee, to: "cid-O", code: r.code };
  ws.room = r; ws.idx = 1; r.players[1] = ws;
};

test("settle pays the owner the fee", () => {
  const t = make();
  const owner = sock("cid-O");
  t.sockets.push(owner);
  t.wallets.load({ "cid-T": 50 });
  const r = { code: "MZ1", players: [null, null] };
  const ws = sock("cid-T", { nick: "Tom" });
  payAndSeat(t, ws, r, 20);
  t.transits.settleTransit(ws);
  assert.equal(t.wallets.points("cid-O"), 20);
  assert.equal(t.wallets.points("cid-T"), 30);
  assert.equal(ws.paid, undefined);
  assert.deepEqual(r.transits.get(1), { cid: "cid-T", owner: "cid-O" });
  assert.deepEqual(owner.sent, [{ t: "transit", code: "MZ1", seat: 1, label: "Tom" }]);
});

test("a transit with no seat gets its fee back", () => {
  const t = make();
  t.wallets.load({ "cid-T": 50 });
  const r = { code: "MZ1", players: [null, null] };
  const ws = sock("cid-T");
  t.wallets.pay("cid-T", "cid-O", 20, "MZ1");
  ws.paid = { fee: 20, to: "cid-O", code: "MZ1" };
  t.transits.settleTransit(ws);
  assert.equal(t.wallets.points("cid-O"), 0);
  assert.equal(t.wallets.points("cid-T"), 50);
  assert.equal(r.transits, undefined);
});

test("endTransit emits transitEnded with the room and seat", () => {
  const t = make();
  const owner = sock("cid-O");
  t.sockets.push(owner);
  const order = [];
  t.events.on("transitEnded", (r, seat) => order.push(["ended", r.code, seat, owner.sent.length]));
  const r = { code: "MZ1", transits: new Map([[1, { cid: "cid-T", owner: "cid-O" }],
                                                [2, { cid: "cid-U", owner: "cid-O" }]]) };
  t.transits.endTransit(r, 1);
  assert.deepEqual(order, [["ended", "MZ1", 1, 0]]);      // before the owner's notice
  assert.deepEqual(owner.sent, [{ t: "transitEnd", code: "MZ1", seat: 1 }]);
  t.transits.endTransit(r, 1);                           // gone: nothing again
  assert.equal(order.length, 1);
  t.transits.endTransits(r);
  assert.deepEqual(order[1], ["ended", "MZ1", 2, 1]);
  assert.equal(r.transits.size, 0);
});

test("earned is capped by WALLET_EARN_MAX", () => {
  const t = make();
  const ws = sock("cid-A", { stays: new Set(["R1", "R2"]) });
  t.transits.onEarned(ws, { code: "R1", score: DEFAULTS.WALLET_EARN_MAX + 5 });
  assert.equal(t.wallets.points("cid-A"), DEFAULTS.WALLET_EARN_MAX);
  t.transits.onEarned(ws, { code: "R1", score: 7 });       // once per stay
  assert.equal(t.wallets.points("cid-A"), DEFAULTS.WALLET_EARN_MAX);
  t.transits.onEarned(ws, { code: "R2", score: -1 });      // no gain: the stay stays
  assert.equal(ws.stays.has("R2"), true);
});

test("a stay in a big maze brings its map's share of the score to the wallet", () => {
  const t = make(), big = "weave-50x70-portals";
  t.transits.homes = { grid: { byCode: (code) => (code === "BIG" ? { form: big } : null) } };
  const ws = { cid: "big-pid", stays: new Set(["BIG", "R1"]), send() {} };
  t.transits.onEarned(ws, { code: "BIG", score: 1000 });
  assert.equal(t.wallets.points("big-pid"), bankedOf(1000, big));
  t.transits.onEarned(ws, { code: "R1", score: 1000 });   // no square: the whole score
  assert.equal(t.wallets.points("big-pid"), bankedOf(1000, big) + 1000);
});

test("going back within the resume window pays no new fee", () => {
  const t = make();
  const owner = sock("cid-O");
  t.sockets.push(owner);
  t.wallets.load({ "cid-T": 50 });
  const r = { code: "MZ1", players: [null, null] };
  const ws = sock("cid-T", { nick: "Tom" });
  payAndSeat(t, ws, r, 20);
  t.transits.settleTransit(ws);
  // its own identity back on the seat (resume): the owner is told again
  const back = sock("cid-T", { nick: "Tom" });
  t.transits.tellTransit(r, 1, back);
  t.transits.settleTransit(back);                         // nothing paid on resume
  assert.equal(t.wallets.points("cid-T"), 30);
  assert.equal(t.wallets.points("cid-O"), 20);
  assert.equal(owner.sent.length, 2);
  assert.deepEqual(owner.sent[1], { t: "transit", code: "MZ1", seat: 1, label: "Tom" });
  t.transits.truceOffAt(r, 1, 77);                       // truce off: no more notice
  t.transits.tellTransit(r, 1, back);
  assert.deepEqual(owner.sent.slice(2), [{ t: "transitOff", code: "MZ1", seat: 1, tick: 77 }]);
});

test("entered pushes the map to every player of the room (the new seat's colour)", () => {
  const pushed = [], known = [];
  const transits = new Transits({
    wallets: Wallet.createWallets({ addPoints: () => Promise.resolve() }, () => () => {}),
    events: new RelayEvents(), records: { ownedRec: () => null }, homes: { grid: {} },
    knowledge: { addKnown: (cid, x, y) => known.push([cid, x, y]), pushMap: (cid) => pushed.push(cid) },
    timeline: { pushLog: () => {} }, seatAttacks: () => true, attackersIn: () => 0,
    tagOf: (cid) => "tag-" + cid, clients: () => [],
  });
  const a = sock("cid-A"), b = sock("cid-B");
  const r = { code: "MZ1", sq: { x: 2, y: 3 }, players: [a, null, b] };
  a.room = r; a.idx = 0; b.room = r; b.idx = 2;
  transits.entered(r, b);
  assert.deepEqual(known, [["cid-B", 2, 3]]);
  assert.deepEqual(pushed.sort(), ["cid-A", "cid-B"]);
});

test("an attacker entering an owned maze alerts the owner and pushes its map", () => {
  const pushed = [], sockets = [sock("cid-O")];
  const t = new Transits({
    wallets: {}, events: new RelayEvents(), records: { ownedRec: () => ({}) }, homes: { grid: null },
    knowledge: { pushMap: (c) => pushed.push(c) }, timeline: { pushLog: () => {} },
    seatAttacks: () => true, attackersIn: () => 2, tagOf: (c) => "tag-" + c, clients: () => sockets,
  });
  const ws = sock("cid-A");
  const r = { code: "ABC", owner: "cid-O", seq: 0, players: [null, ws] };
  ws.room = r; ws.idx = 1;
  t.alertOwner(r, ws);
  assert.deepEqual(sockets[0].sent, [{ t: "alert", code: "ABC", n: 2 }]);
  assert.deepEqual(pushed, ["cid-O"]);
});
