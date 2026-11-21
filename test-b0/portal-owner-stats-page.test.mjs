// portal-owner-stats-page.test.mjs — economy Task 13 fix 1: the choice
// panel shows the owner's fee beside the stats (the player picks ATTACK
// or TRANSIT knowing both), only when the answer carries the stats; my
// own maze gets no stats; the page hides the stat lines without them.
// The controller is driven as portal-app.test drives it (fake net, view,
// app); the view is checked on a minimal fake of tpl-portal's DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import WORLD from "../src/config/world.json" with { type: "json" };
import { createPortalController } from "../src/app/portal/controller.js";
import { createPortalView } from "../src/app/portal/view.js";
import { choiceOf } from "../src/app/portal/model.js";
import { setLang } from "../src/lang/index.js";

const require = createRequire(import.meta.url);
const { PortalEntry } = require("../server/portal/portal-entry.cjs");
const { ownerStatsOf } = require("../server/portal/owner-stats.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { RelayEvents } = require("../server/events.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const Wallet = require("../relay-wallet.cjs");

const HERE = "MAZE-AAAAAAAA", HOME = "MAZE-HHHHHHHH";
const flush = () => new Promise((r) => setTimeout(r, 0));
const OLD = { code: "MAZE-FFFFFFFF", map: "weave-50x70-portals", x: 1, y: 0, whose: "foreign",
              label: "ann", fee: 100, you: 250 };
const NEW = { ...OLD, def: 5, held: 2 };

// --- the controller, as portal-app.test drives it ---
function frameOf(net, o){
  return { net, code: HERE, home: HOME, seat: 0, opened: true, parked: {}, score: 0, dead: false, ...(o || {}) };
}
function fakes(answer){
  const net = { beyond: () => Promise.resolve(answer), earned: () => true, ownerCmd: () => true };
  const view = {
    shown: [],
    choice(m){ this.shown.push(["choice", m]); }, pay(m){ this.shown.push(["pay", m]); },
    notice(m){ this.shown.push(["notice", m]); }, hide(){}, note(){}, unnote(){},
  };
  const app = { cmd: () => 7, close: () => Promise.resolve(), join: () => Promise.resolve({}),
                home: () => Promise.resolve(), ownerNet: () => net };
  return { net, view, ctl: createPortalController({ view, app, world: WORLD }) };
}

test("the choice shows the owner's fee, defended and held when the answer has them", async () => {
  const f = fakes({ ...NEW });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  const [kind, m] = f.view.shown[0];
  assert.equal(kind, "choice");
  assert.deepEqual(m.label, { key: "portal.stats.owner", args: { name: "ann" } });
  assert.deepEqual(m.stats, {
    fee: { key: "portal.stats.fee", args: { fee: 100 } },
    def: { key: "portal.stats.def", args: { n: 5 } },
    held: { key: "portal.stats.held", args: { n: 2 } },
  });
  // the pay panel keeps portal.fee
  f.ctl.pick("transit");
  assert.deepEqual(f.view.shown.at(-1)[1].label, { key: "portal.fee", args: { fee: 100, you: 250 } });
});

test("an answer without stats: the choice has no stat lines", async () => {
  const f = fakes({ ...OLD });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  const [, m] = f.view.shown[0];
  assert.equal("stats" in m, false);
  assert.deepEqual(m.label, { key: "portal.whose", args: { name: "ann" } });
});

// --- the view, on a minimal fake of tpl-portal ---
function fakeNode(attrs = {}){
  return { attrs, hidden: false, disabled: false, textContent: "",
           getAttribute(k){ return own(this.attrs, k) ? this.attrs[k] : null; } };
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function fakeDom(){
  const made = [];
  const cloneOf = () => {
    const who = fakeNode(), slots = ["fee", "def", "held"].map((s) => fakeNode({ "data-stat": s }));
    const btns = ["attack", "transit", "cancel"].map((x) => fakeNode({ "data-x": x, "data-t": "portal." + x }));
    const SEL = { "[data-t]": btns, "[data-stat]": slots, "[data-x]": btns };
    const el = { who, slots, querySelectorAll: (s) => SEL[s] || [],
                 querySelector: (s) => (s === ".portal-who" ? who : null) };
    made.push(el);
    return el;
  };
  const doc = { getElementById: () => ({ content: { firstElementChild: { cloneNode: cloneOf } } }) };
  const box = () => ({ ownerDocument: doc, hidden: false, children: [], addEventListener(){},
                       replaceChildren(...c){ this.children = c; } });
  return { made, panel: box(), notes: box() };
}

test("the view fills the stat lines, and hides them when the model has none", () => {
  setLang("en");
  const d = fakeDom();
  const v = createPortalView({ panel: d.panel, notes: d.notes }, { pick(){}, unleash(){} });
  v.choice(choiceOf({ ...NEW }));
  const a = d.made.at(-1);
  assert.equal(a.who.textContent, "Owner: ann");
  assert.deepEqual(a.slots.map((n) => [n.hidden, n.textContent]),
                   [[false, "Transit fee: 100 points"], [false, "Attacks defended: 5"], [false, "Mazes held: 2"]]);
  v.choice(choiceOf({ ...OLD }));
  const b = d.made.at(-1);
  assert.equal(b.who.textContent, "ann's maze");
  assert.deepEqual(b.slots.map((n) => [n.hidden, n.textContent]), [[true, ""], [true, ""], [true, ""]]);
});

// --- the relay: my own maze carries no stats ---
test("own maze: no def/held/fee in the beyond answer", () => {
  const store = { putKnown: () => Promise.resolve(), putSquare: () => Promise.resolve(),
                  putRecord: () => Promise.resolve(), dropRecord: () => Promise.resolve(),
                  addPoints: () => Promise.resolve() };
  const events = new RelayEvents(), onStoreErr = () => () => {};
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                       tagOf: (cid) => "tag-" + cid, socketsOf: () => [] });
  const wallets = Wallet.createWallets(store, () => () => {});
  const profiles = { view: () => ({ stats: { defended: 9 } }) };
  const portal = new PortalEntry({ homes, records, knowledge, wallets, world: WORLD,
                                   feeOf: (sq) => Wallet.feeOf(sq ? sq.fee : null),
                                   notAttack: new Set(["transit", "enter", "own"]),
                                   statsOf: ownerStatsOf({ profiles, records }) });
  homes.load([]);
  // A holds both squares: its home and B's old square (a record of A's)
  const a = homes.placeHome("cid-A"), b = homes.placeHome("cid-B");
  records.putRec({ code: b.code, cid: "cid-A", label: "Al", x: b.x, y: b.y, rules: "r", plugins: [] });
  const side = Object.keys(WORLD.sides).find((s) => {
    const nb = homes.grid.neighbour(a.x, a.y, s);
    return nb && nb.code === b.code;
  });
  const ws = { cid: "cid-A", readyState: 1, sent: [], idx: 0, room: { sq: { x: a.x, y: a.y, gen: a.gen } } };
  ws.send = (m) => ws.sent.push(JSON.parse(m));
  portal.onBeyond(ws, { side });
  const to = ws.sent[0].to;
  assert.equal(to.whose, "mine");
  for (const k of ["def", "held", "fee"]) assert.equal(k in to, false, k);
});
