// portal-owner-stats.test.mjs — economy Task 13: the portal window shows
// whom you face — the owner's name, the fee, attacks defended, mazes held.
// The relay's beyond answer for another's maze carries def (the owner's
// profile stats.defended, 0 for a guest) and held (the records the owner
// holds); the page's model labels them from lang keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { choiceOf, payOf } from "../src/app/portal/model.js";
import { t, setLang } from "../src/lang/index.js";

const require = createRequire(import.meta.url);
const { PortalEntry } = require("../server/portal/portal-entry.cjs");
const { ownerStatsOf } = require("../server/portal/owner-stats.cjs");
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
// a fake ProfileBook: only accounts have a view
const fakeProfiles = (book) => ({ view: (pid) => (book[pid] ? { stats: { ...book[pid] } } : null) });

const make = (book) => {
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
  const statsOf = ownerStatsOf({ profiles: fakeProfiles(book), records });
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf, world: WORLD,
                                   notAttack: NOT_ATTACK, statsOf });
  homes.load([]);
  return { homes, records, wallets, feeOf, portal };
};
// A's square (no record) and B's square (B's record), and the side of B
// that faces A; B also holds `extra` other records
const twoSquares = (t, extra = 0) => {
  const a = t.homes.placeHome("cid-A"), b = t.homes.placeHome("cid-B");
  t.records.putRec({ code: b.code, cid: "cid-B", label: "Bo", x: b.x, y: b.y, rules: "r", plugins: [] });
  for (let i = 0; i < extra; i++)
    t.records.putRec({ code: "MAZE-X" + i, cid: "cid-B", label: "Bo", x: 90 + i, y: 90, rules: "r", plugins: [] });
  t.records.putRec({ code: "MAZE-Z", cid: "cid-Z", label: "Zed", x: 80, y: 80, rules: "r", plugins: [] });
  const side = Object.keys(WORLD.sides).find((s) => {
    const nb = t.homes.grid.neighbour(b.x, b.y, s);
    return nb && nb.code === a.code;
  });
  return { a, b, side };
};
// what cid sees past `side` of its square sq
const beyond = (t, cid, sq, side) => {
  const ws = sock(cid, { idx: 0 });
  ws.room = { sq: { x: sq.x, y: sq.y, gen: sq.gen } };
  t.portal.onBeyond(ws, { side });
  return ws.sent[0].to;
};

test("foreign square: to has def and held", () => {
  const t = make({ "cid-B": { defended: 4 } });
  const { a, b, side } = twoSquares(t, 2);
  const to = beyond(t, "cid-A", a, WORLD.opposite[side]);
  assert.equal(to.whose, "foreign");
  assert.equal(to.label, "Bo");
  assert.equal(to.fee, t.feeOf(b));
  assert.equal(to.def, 4);
  assert.equal(to.held, 3, "B's square and its two other records; not Z's");
});

test("guest owner: def 0", () => {
  const t = make({});
  const { a, side } = twoSquares(t);
  const to = beyond(t, "cid-A", a, WORLD.opposite[side]);
  assert.equal(to.whose, "foreign");
  assert.equal(to.def, 0);
  assert.equal(typeof to.def, "number");
  assert.equal(to.held, 1);
});

test("free square: no def/held", () => {
  const t = make({ "cid-A": { defended: 2 } });
  const { b, side } = twoSquares(t);
  const to = beyond(t, "cid-B", b, side);
  assert.equal(to.whose, "empty");
  assert.equal("def" in to, false);
  assert.equal("held" in to, false);
  assert.equal("fee" in to, false);
});

test("portal model labels name, fee, def, held from lang", () => {
  const to = { code: "MAZE-B", whose: "foreign", label: "Bo", fee: 120, you: 300, def: 4, held: 3 };
  const m = choiceOf(to);
  assert.deepEqual(m.label, { key: "portal.stats.owner", args: { name: "Bo" } });
  assert.deepEqual(m.stats, {
    fee: { key: "portal.stats.fee", args: { fee: 120 } },
    def: { key: "portal.stats.def", args: { n: 4 } },
    held: { key: "portal.stats.held", args: { n: 3 } },
  });
  assert.deepEqual(m.buttons, ["attack", "transit", "cancel"]);
  setLang("en");
  assert.equal(t(m.label.key, m.label.args), "Owner: Bo");
  assert.equal(t(m.stats.def.key, m.stats.def.args), "Attacks defended: 4");
  assert.equal(t(m.stats.held.key, m.stats.held.args), "Mazes held: 3");
  // the fee line stays portal.fee (the pay panel)
  assert.deepEqual(payOf(to).label, { key: "portal.fee", args: { fee: 120, you: 300 } });
  assert.equal(t("portal.fee", payOf(to).label.args), "Transit costs 120 points. You have 300.");
});
