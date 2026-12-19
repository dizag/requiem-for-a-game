// wallet-line.test.mjs — owner 2026-12-19: the player sees its points grow.
// The relay's side (wallets -> "walletMoved" -> WalletTeller), the page's
// model and wiring, the route of {t:"wallet"}, and the stay's running gain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { WalletWiring } from "../src/app/wallet/wiring.js";
import { createPortalController } from "../src/app/portal/controller.js";
import { SignalRouter } from "../src/app/signals.js";
import { PageState } from "../src/app/session/page-state.js";
import { ECON_T } from "../src/adapters/net-relay/relay-protocol.js";
import en from "../src/lang/en.js";
import bg from "../src/lang/bg.js";
import WORLD from "../src/config/world.json" with { type: "json" };

const require = createRequire(import.meta.url);
const { createWallets } = require("../relay-wallet.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { WalletTeller } = require("../server/world/wallet-teller.cjs");

function relay(){
  const events = new RelayEvents(), sent = [];
  const wallets = createWallets({ addPoints: async () => {} }, () => () => {},
                                (cid) => events.emit("walletMoved", cid));
  new WalletTeller({ events, wallets, toCid: (cid, m) => sent.push([cid, m]) });
  return { events, wallets, sent };
}

test("every move of a balance is told to its player, with the new balance", () => {
  const { wallets, sent } = relay();
  wallets.load({ a: 100 });
  assert.deepEqual(sent, [], "the load is not a move");
  wallets.add("a", 50, "earn", "M");
  wallets.pay("a", "b", 10, "M");
  assert.deepEqual(sent, [["a", { t: "wallet", points: 150 }], ["a", { t: "wallet", points: 140 }],
                          ["b", { t: "wallet", points: 10 }]]);
  sent.length = 0;
  assert.equal(wallets.add("b", -11, "shop", ""), false);
  assert.deepEqual(sent, [], "a refused move says nothing");
});

test("an identified socket hears its balance at once; no id, nothing", () => {
  const { wallets, events } = relay();
  wallets.load({ a: 7 });
  const got = [], send = (s) => got.push(JSON.parse(s));
  events.emit("identified", { cid: "a", send });
  events.emit("identified", { cid: null, send });
  assert.deepEqual(got, [{ t: "wallet", points: 7 }]);
});

function page(){
  const hud = { textContent: "" }, map = { textContent: "" };
  let gained = 0;
  const w = new WalletWiring({ places: { hud, map, gone: null }, gained: () => gained,
                               t: (k, a) => [k, a.points, a.gained].join(" ") });
  return { w, hud, map, gain: (n) => { gained = n; w.refresh(); } };
}

test("both places show the balance and the running gain", () => {
  const { w, hud, map, gain } = page();
  assert.equal(hud.textContent, "wallet.hud 0 0", "a new player has none");
  w.onMsg({ t: "wallet", points: 1240 });
  assert.equal(map.textContent, "wallet.map 1240 0");
  gain(85);
  assert.equal(hud.textContent, "wallet.hudGain 1240 85");
  assert.equal(map.textContent, "wallet.mapGain 1240 85");
  for (const points of [undefined, -1, "9", NaN]) w.onMsg({ t: "wallet", points });
  assert.equal(hud.textContent, "wallet.hudGain 1240 85", "a bad word changes nothing");
});

test("the words exist in both languages", () => {
  for (const k of ["wallet.hud", "wallet.hudGain", "wallet.map", "wallet.mapGain"])
    for (const lang of [en, bg]) assert.match(lang[k], /\{points\}/, k);
});

test("the relay's wallet word reaches the page's wallet, and opens no socket", () => {
  assert.ok(ECON_T.has("wallet"));
  const got = [];
  const r = new SignalRouter({ state: new PageState(), alertBar: {}, portal: {}, lobby: null,
                               openPresence: () => { throw new Error("no socket"); },
                               econ: { wallet: (m) => got.push(m.points) } });
  r.onSignal({ t: "wallet", points: 5 });
  assert.deepEqual(got, [5]);
});

test("the stay's gain: from the entry score, nothing once it is handed in", () => {
  const earned = [], net = { earned: (c, n) => earned.push(n) };
  const p = createPortalController({ view: { hide(){} }, app: {}, world: WORLD });
  const at = (score) => p.frame({ net, opened: true, seat: 0, code: "M", home: "M", owned: true,
                                  parked: {}, score, dead: false });
  assert.equal(p.gained(), 0, "no stay yet");
  at(40); at(125);
  assert.equal(p.gained(), 85);
  p.stayEnd();
  assert.deepEqual([earned, p.gained()], [[85], 0]);
});
