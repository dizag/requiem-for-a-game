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
