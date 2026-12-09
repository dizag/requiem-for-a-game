// portal-entry.test.mjs — SOLID split Task 6: PortalEntry (a join's via,
// the private room, what is past a portal). Real HomeSquares, MazeRecords
// and MapKnowledge on world.json; fake store and sockets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PortalEntry, VIA_HOWS, VIA_FITS } = require("../server/portal/portal-entry.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RelayEvents } = require("../server/events.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const Wallet = require("../relay-wallet.cjs");
const WORLD = require("../src/config/world.json");

const NOT_ATTACK = new Set(["transit", "enter", "own"]);
const fakeStore = () => ({
  putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve(),
  addPoints: () => Promise.resolve(),
});
const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const make = (more = {}) => {
  const store = fakeStore(), events = new RelayEvents(), onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const wallets = Wallet.createWallets(store, () => () => {});
  const feeOf = (sq) => Wallet.feeOf(sq ? sq.fee : null);
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf, world: WORLD,
                                   notAttack: NOT_ATTACK, ...more });
  homes.load([]);
  return { homes, records, wallets, feeOf, portal };
};
// two placed squares, A's (spiral 0) and B's (spiral 1); B's has a record
const twoSquares = (t) => {
  const a = t.homes.placeHome("cid-A"), b = t.homes.placeHome("cid-B");
  t.records.putRec({ code: b.code, cid: "cid-B", label: "Bo", x: b.x, y: b.y, rules: "r", plugins: [] });
  const side = Object.keys(WORLD.sides).find((s) => {
    const nb = t.homes.grid.neighbour(b.x, b.y, s);
    return nb && nb.code === a.code;
  });
  return { a, b, side };
};

test("unknown how is refused", () => {
  const t = make();
  const { b } = twoSquares(t);
  assert.deepEqual(t.portal.viaCheck({ how: "fly" }, b, "cid-A"), { ok: false, why: "режим fly" });
  assert.deepEqual(t.portal.viaCheck(null, b, "cid-A"), { ok: false, why: "via" });
  assert.deepEqual(t.portal.viaCheck({ how: "attack" }, null, "cid-A"), { ok: false, why: "не е квадрат" });
  assert.equal(VIA_HOWS.has("fly"), false);
});

test("own maze is not an attack", () => {
  const t = make();
  const { b } = twoSquares(t);
  // the owner on its own square: "own" fits, "attack" does not
  assert.deepEqual(t.portal.viaCheck({ how: "attack" }, b, "cid-B"), { ok: false, why: "режимът не пасва" });
  assert.deepEqual(t.portal.viaCheck({ how: "own" }, b, "cid-B"), { ok: false, why: "без портал" });
  const r = { kind: "conquest", creator: "cid-B" };
  assert.equal(t.portal.foreign(r, sock("cid-B")), false);
  assert.equal(t.portal.foreign(r, sock("cid-A")), true);
  assert.equal(t.portal.foreign(r, sock("")), true);
  assert.equal(t.portal.foreign({ ...r, open: true }, sock("cid-A")), false);
  assert.equal(t.portal.foreign({ ...r, sieged: true }, sock("cid-A")), false);
  assert.equal(t.portal.foreign({ kind: "classic" }, sock("cid-A")), false);
});

test("each VIA_FITS row accepts its case and refuses the others", () => {
  const cases = { own: ["mine", null], enter: ["empty", null], transit: ["foreign", {}], attack: ["foreign", {}] };
  assert.deepEqual(Object.keys(VIA_FITS).sort(), [...VIA_HOWS].sort());
  for (const how of Object.keys(VIA_FITS)) {
    const [whose, rec] = cases[how];
    assert.equal(VIA_FITS[how](whose, rec), true, how + " accepts " + whose);
    for (const other of ["mine", "foreign"].filter((w) => w !== whose))
      assert.equal(VIA_FITS[how](other, other === "foreign" ? {} : (how === "enter" ? {} : null)), false,
                   how + " refuses " + other);
  }
  // through the portal: a transit from the neighbour gets portalIn
  const t = make();
  const { a, b, side } = twoSquares(t);
  const v = t.portal.viaCheck({ how: "transit", from: a.code, side }, b, "cid-A");
  const form = WORLD.forms.find((f) => f.map === b.form);
  assert.deepEqual(v, { ok: true, portal: { k: "portalIn", x: form.portals[side][0],
                                            y: form.portals[side][1], how: "transit" } });
  assert.deepEqual(t.portal.viaCheck({ how: "transit", from: "MAZE-X", side }, b, "cid-A"),
                   { ok: false, why: "не е съсед" });
  assert.deepEqual(t.portal.viaCheck({ how: "transit", from: a.code }, b, "cid-A"),
                   { ok: false, why: "from без side" });
  assert.deepEqual(t.portal.viaCheck({ how: "attack" }, b, "cid-A"), { ok: true, portal: null });
});

test("beyond answers whose/code/map of the neighbour", () => {
  const t = make();
  const { a, b, side } = twoSquares(t);
  t.wallets.load({ "cid-B": 9 });
  // B plays in its square and looks at A's (empty: no record) ...
  const opp = WORLD.opposite[side];
  const ws = sock("cid-B", { idx: 0 });
  ws.room = { sq: { x: b.x, y: b.y, gen: b.gen } };
  t.portal.onBeyond(ws, { side: side });
  assert.deepEqual(ws.sent[0], { t: "beyond", side, to: { code: a.code, map: a.form, x: a.x, y: a.y,
                                                         whose: "empty", label: "", tempo: 100 } });
  // ... A looks back at B's maze: foreign, with the fee and its balance
  const wa = sock("cid-A", { idx: 0 });
  wa.room = { sq: { x: a.x, y: a.y, gen: a.gen } };
  t.portal.onBeyond(wa, { side: opp });
  assert.deepEqual(wa.sent[0], { t: "beyond", side: opp, to: { code: b.code, map: b.form, x: b.x, y: b.y,
                                                               whose: "foreign", label: "Bo", tempo: 100,
                                                               fee: t.feeOf(b), you: 0 } });
  // not seated: nothing past
  const off = sock("cid-A");
  t.portal.onBeyond(off, { side: opp });
  assert.deepEqual(off.sent[0], { t: "beyond", side: opp, to: null });
});

// maze tempo Task 7: what is past a portal carries that maze's tempo
test("beyond gives the tempo of the neighbour: mine, foreign and empty", () => {
  const t = make({ tempoOf: (sq) => (sq.tempo ?? 100) });
  const { a, b, side } = twoSquares(t);
  const opp = WORLD.opposite[side];
  t.homes.grid.setTempo(b.code, 120);
  const look = (cid, from, s) => {
    const ws = sock(cid, { idx: 0 });
    ws.room = { sq: { x: from.x, y: from.y, gen: from.gen } };
    t.portal.onBeyond(ws, { side: s });
    return ws.sent[0].to;
  };
  const foreign = look("cid-A", a, opp);
  assert.deepEqual([foreign.whose, foreign.tempo], ["foreign", 120]);
  const empty = look("cid-B", b, side);          // A's square has no record
  assert.deepEqual([empty.whose, empty.tempo], ["empty", 100]);
  t.homes.grid.setTempo(a.code, 85);
  t.records.putRec({ code: a.code, cid: "cid-B", label: "Bo", x: a.x, y: a.y, rules: "r", plugins: [] });
  const mine = look("cid-B", b, side);           // B owns A's square too now
  assert.deepEqual([mine.whose, mine.tempo], ["mine", 85]);
});

// Market T4: beyond answers "market"; no join enters a market; joins leave from it
const marketAt = (t) => {
  t.homes.placeHome("cid-A");
  const mk = t.homes.grid.at(...(([m]) => [m.x, m.y])(t.homes.grid.markets()));
  const sides = Object.keys(WORLD.sides).filter((s) => t.homes.grid.neighbour(mk.x, mk.y, s));
  return { mk, sides };
};

test("market T4: beyond to a market neighbour is whose market, no fee", () => {
  const t = make();
  const { mk, sides } = marketAt(t);
  const s = sides[0];
  const nb = t.homes.grid.neighbour(mk.x, mk.y, s);
  const ws = sock("cid-A", { idx: 0 });
  ws.room = { sq: { x: nb.x, y: nb.y, gen: nb.gen } };
  t.portal.onBeyond(ws, { side: WORLD.opposite[s] });
  const to = ws.sent[0].to;
  assert.equal(to.whose, "market");
  assert.equal(to.code, mk.code);
  assert.equal("fee" in to, false);
  assert.equal("you" in to, false);
  assert.deepEqual(t.portal.toOf(mk, "cid-A"), to);
});

test("market T4: no mode enters a market (VIA_FITS), join of its code is refused", () => {
  const t = make();
  const { mk, sides } = marketAt(t);
  for (const how of VIA_HOWS) {
    assert.equal(VIA_FITS[how]("market", null), false, how);
    assert.equal(t.portal.viaCheck({ how }, mk, "cid-A").ok, false, how);
  }
  const nb = t.homes.grid.neighbour(mk.x, mk.y, sides[0]);
  for (const how of VIA_HOWS)
    assert.equal(t.portal.viaCheck({ how, from: nb.code, side: WORLD.opposite[sides[0]] }, mk, "cid-A").ok, false, how);
});

test("market T4: joins leave from the market to its neighbours", () => {
  const t = make();
  const { mk, sides } = marketAt(t);
  const s = sides[0];
  const nb = t.homes.grid.neighbour(mk.x, mk.y, s);
  const form = WORLD.forms.find((f) => f.map === nb.form);
  const portal = (how) => ({ ok: true, portal: { k: "portalIn", x: form.portals[WORLD.opposite[s]][0],
                                                 y: form.portals[WORLD.opposite[s]][1], how } });
  const via = (how) => ({ how, from: mk.code, side: WORLD.opposite[s] });
  assert.deepEqual(t.portal.viaCheck(via("enter"), nb, "cid-A"), portal("enter"));
  t.records.putRec({ code: nb.code, cid: "cid-B", label: "Bo", x: nb.x, y: nb.y, rules: "r", plugins: [] });
  assert.deepEqual(t.portal.viaCheck(via("attack"), nb, "cid-A"), portal("attack"));
  assert.deepEqual(t.portal.viaCheck(via("transit"), nb, "cid-A"), portal("transit"));
});

// clans part 2 (owner 2026-12-10): a clanmate of the maze's owner sees
// and pays no transit fee
test("clan mates: transitFee is 0 for the owner's mate; beyond says mate and fee 0", () => {
  const t = make({ mates: (x, y) => (x === "cid-B" && y === "cid-A") || (x === "cid-A" && y === "cid-B") });
  const { a, b, side } = twoSquares(t);
  assert.equal(t.portal.transitFee(b, "cid-A"), 0);
  assert.equal(t.portal.transitFee(b, "cid-C"), t.feeOf(b));
  assert.equal(t.portal.mateOwns(b, "cid-A"), true);
  assert.equal(t.portal.mateOwns(b, "cid-C"), false);
  assert.equal(t.portal.mateOwns(a, "cid-B"), false, "no record: nobody owns it");
  const wa = sock("cid-A", { idx: 0 });
  wa.room = { sq: { x: a.x, y: a.y, gen: a.gen } };
  t.portal.onBeyond(wa, { side: WORLD.opposite[side] });
  assert.equal(wa.sent[0].to.fee, 0);
  assert.equal(wa.sent[0].to.mate, true);
  // with no mates given, nobody is a mate
  const u = make();
  const two = twoSquares(u);
  assert.equal(u.portal.mateOwns(two.b, "cid-A"), false);
});
