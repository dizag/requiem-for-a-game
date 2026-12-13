// shop-app.test.mjs — economy Task 14: the page's shop window. The model
// (ShopModel: the relay's {t:"shop"} state, canBuy), the commands (open,
// close, buy: the room's net in a maze, the lobby line outside one), the
// view (clones index.html's tpl-shop, tpl-shop-ware, tpl-shop-btn) and the
// net adapter's shop / buy messages (relay-net.js, F14).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ShopModel } from "../src/app/shop/model.js";
import { ShopCommands } from "../src/app/shop/commands.js";
import { createShopView } from "../src/app/shop/view.js";
import { ShopWiring } from "../src/app/shop/wiring.js";
import { createRelayNet, openPresence } from "../src/adapters/net-relay/relay-net.js";
import { setLang, t } from "../src/lang/index.js";
import { PageState } from "../src/app/session/page-state.js";
import { SignalRouter } from "../src/app/signals.js";

const MSG = { t: "shop", points: 120, kit: { pack: [{ type: "bombs", count: 1, left: null, hp: null }], hp: 5, rescue: 0 },
              prices: { bombs: 50, rescue: 200 }, max: { bombs: 3, rescue: 1 } };

test("apply shop msg fills wares and balance", () => {
  const m = new ShopModel();
  const s = m.apply(MSG);
  assert.deepEqual([s.points, s.kit, s.prices, s.max, s.refused],
                   [120, { pack: [{ type: "bombs", count: 1 }], rescue: 0 }, { bombs: 50, rescue: 200 }, { bombs: 3, rescue: 1 }, ""]);
  m.setOpen(true);
  const p = m.panel();
  assert.equal(p.open, true);
  assert.deepEqual(p.balance, { key: "shop.balance", args: { points: 120 } });
  assert.deepEqual(p.wares.map((w) => [w.item, w.name.key, w.price.args.price, w.can]),
                   [["bombs", "shop.bomb", 50, true], ["rescue", "shop.rescue", 200, false]]);
  // another message type changes nothing
  m.apply({ t: "fee", code: "X", fee: 5 });
  assert.equal(m.state.points, 120);
});

test("canBuy false at max and without funds", () => {
  const m = new ShopModel();
  assert.equal(m.canBuy("bombs"), false, "no state yet");
  m.apply({ ...MSG, kit: { pack: [{ type: "bombs", count: 3 }], hp: 5, rescue: 0 } });
  assert.equal(m.canBuy("bombs"), false, "at the cap");
  m.apply({ ...MSG, points: 49 });
  assert.equal(m.canBuy("bombs"), false, "not enough points");
  m.apply({ ...MSG, points: 50 });
  assert.equal(m.canBuy("bombs"), true);
  assert.equal(m.canBuy("__proto__"), false);
  assert.equal(m.canBuy("gun"), false);
});

test("refused key shows its lang text", () => {
  setLang("en");
  const m = new ShopModel();
  m.apply({ ...MSG, refused: "refused.shopFunds" });
  assert.deepEqual(m.panel().refused, "refused.shopFunds");
  const d = fakeDom();
  const v = createShopView(d.doc, { open(){}, close(){}, buy(){} });
  v.mount(d.slot());
  m.setOpen(true);
  v.render(m.panel());
  assert.equal(d.win.err.textContent, "Not enough points for that.");
  assert.equal(d.win.err.hidden, false);
  for (const k of ["refused.shopMax", "refused.shopItem"]) {
    m.apply({ ...MSG, refused: k });
    v.render(m.panel());
    assert.equal(d.win.err.textContent, t(k));
    assert.notEqual(d.win.err.textContent, k, k + " has its text");
  }
  m.apply(MSG);
  v.render(m.panel());
  assert.equal(d.win.err.hidden, true, "a state without refused hides the line");
});

function fakeNet(log, name){
  return { shop(){ log.push([name, "shop"]); return true; },
           buy(item, n){ log.push([name, "buy", item, n]); return true; },
           fee(code, v){ log.push([name, "fee", code, v]); return true; } };
}

test("buy sends {t:buy,item,n:1} on the room net in a maze, on the account line in the lobby", () => {
  const log = [];
  const state = { cur: null };
  const room = fakeNet(log, "room"), lobby = fakeNet(log, "lobby");
  const netOf = () => (state.cur && state.cur.net) || lobby;
  const model = new ShopModel();
  const cmds = new ShopCommands({ model, net: netOf, render(){} });
  cmds.open();
  assert.deepEqual(log.pop(), ["lobby", "shop"]);
  model.apply(MSG);
  assert.equal(cmds.buy("bombs"), true);
  assert.deepEqual(log.pop(), ["lobby", "buy", "bombs", 1]);
  state.cur = { net: room };
  assert.equal(cmds.buy("bombs"), true);
  assert.deepEqual(log.pop(), ["room", "buy", "bombs", 1]);
  assert.equal(cmds.buy("rescue"), false, "greyed out: no funds");
  assert.equal(log.length, 0);
  cmds.close();
  assert.equal(model.state.open, false);

  // on the wire: the room net and the lobby line say {t:"buy", item, n}
  const F = fakeWS();
  const sig = [];
  const net = createRelayNet({ url: "ws://x/room", id: "c", rulesHex: "00000000", WebSocket: F.WS,
                               onSignal: (m) => sig.push(m) });
  net.open("MAZE-A", { mode: "conquest" }).catch(() => {});
  F.up(F.all[0]);
  assert.equal(net.buy("bombs", 1), true);
  assert.equal(net.shop(), true);
  assert.deepEqual(F.all[0].sent.slice(-2), [{ t: "buy", item: "bombs", n: 1 }, { t: "shop" }]);
  F.rx(F.all[0], MSG);
  assert.deepEqual(sig.at(-1), MSG, "the shop state reaches the app");
  const got = [];
  const p = openPresence({ url: "ws://x/room", id: "c", WebSocket: F.WS, onMsg: (m) => got.push(m), retryMs: 0 });
  const ws = F.all[1];
  assert.equal(p.shop(), true, "held until the socket is up");
  assert.equal(p.buy("bombs", 1), false, "a buy is never held");
  F.up(ws);
  assert.deepEqual(ws.sent, [{ t: "home", id: "c" }, { t: "shop" }]);
  assert.equal(p.buy("bombs", 1), true);
  assert.deepEqual(ws.sent.at(-1), { t: "buy", item: "bombs", n: 1 });
  F.rx(ws, MSG);
  assert.deepEqual(got.at(-1), MSG);
  p.close();
});

test("view clones tpl-shop, no innerHTML strings", () => {
  setLang("en");
  const d = fakeDom(), log = [];
  const v = createShopView(d.doc, { open: () => log.push("open"), close: () => log.push("close"),
                                    buy: (item) => log.push("buy:" + item) });
  const slot = d.slot();
  v.mount(slot);
  assert.deepEqual(d.asked.slice(0, 3).sort(), ["tpl-shop", "tpl-shop-btn", "tpl-shop-modal"]);
  const btn = slot.children[0];
  assert.equal(btn.textContent, "Shop");
  btn.click();
  assert.deepEqual(log, ["open"]);
  assert.equal(d.win.parent, d.modal, "the window sits in the modal");
  assert.equal(d.modal.parent, d.doc.body);
  assert.equal(slot.children.length, 1, "the slot keeps only its button");
  const m = new ShopModel();
  m.apply({ ...MSG, points: 60 });
  m.setOpen(true);
  v.render(m.panel());
  assert.equal(d.win.hidden, false);
  assert.equal(d.modal.open, true, "the modal is shown");
  assert.equal(d.win.bal.textContent, "You have 60 points.");
  assert.ok(d.asked.includes("tpl-shop-ware"));
  const rows = d.win.wares.children;
  assert.deepEqual(rows.map((r) => [r.name.textContent, r.price.textContent, r.buy.textContent, r.buy.disabled]),
                   [["Bomb", "50 points", "Buy", false], ["Rescue", "200 points", "Buy", true]]);
  d.win.click(rows[0].buy);
  d.win.click(rows[1].buy);
  d.win.click(d.win.close);
  assert.deepEqual(log, ["open", "buy:bombs", "close"], "a greyed button does nothing");
  m.setOpen(false);
  v.render(m.panel());
  assert.equal(d.win.hidden, true);
  assert.equal(d.modal.open, false, "the modal closes");
  d.modal.on.cancel({ preventDefault(){} });
  d.modal.on.click({ target: d.modal });
  assert.deepEqual(log.slice(-2), ["close", "close"], "Esc and the dim outside close it");
  for (const f of ["model", "commands", "view", "wiring"]) {
    const src = readFileSync(new URL("../src/app/shop/" + f + ".js", import.meta.url), "utf8")
      .replace(/^\s*\/\/.*$/gm, "");   // the code, not its comments
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|createElement|<[a-z]+[ >]/, f);
  }
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const id of ["tpl-shop", "tpl-shop-ware", "tpl-shop-btn"]) assert.ok(page.includes('id="' + id + '"'), id);
});

test("the game screen has one SHOP row: the world map holds no shop slot (the HUD's is under it)", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page.match(/<template id="tpl-worldmap">.*?<\/template>/s)[0], /data-slot="shop"/);
  assert.equal((page.match(/id="hudShop"/g) || []).length, 1);
});

test("ShopWiring: the relay's shop state reaches the window", () => {
  setLang("en");
  const d = fakeDom(), log = [];
  const w = new ShopWiring({ doc: d.doc, net: () => fakeNet(log, "room") });
  w.mount(d.slot());
  w.commands.open();
  assert.deepEqual(log, [["room", "shop"]]);
  w.onMsg(MSG);
  assert.equal(d.win.bal.textContent, "You have 120 points.");
  assert.equal(d.win.hidden, false);
});

// fix round 1 (I1): {t:"home"} makes the relay place a home square
// (WorldQueries.onHome -> homes.placeHome). Opening the shop in the lobby
// must not: the socket it opens says ident (the relay's IdentityGate sets
// ws.cid, the id Shop / OwnerFees use) and then the shop, never home.
test("opening the shop from the lobby sends no home", () => {
  const F = fakeWS(), got = [];
  const state = new PageState();
  const lobbyNull = { setOwned(){} };
  const router = new SignalRouter({ state, alertBar: { code: () => "", show(){}, hide(){} },
    portal: { onTransit(){} }, lobby: lobbyNull,
    openPresence: (onMsg, opt) => openPresence({ url: "ws://x/room", id: "c", WebSocket: F.WS, retryMs: 0,
      onMsg: (m) => { got.push(m); onMsg(m); }, ident: () => ({ id: "g-1", key: "k", tab: "t1" }), ...opt }) });
  const econNet = () => (state.cur && state.cur.net) || (router.ensurePresence(true), state.presence);
  const cmds = new ShopCommands({ model: new ShopModel(), net: econNet, render(){} });
  cmds.open();
  const ws = F.all[0];
  F.up(ws);
  assert.deepEqual(ws.sent, [{ t: "ident", id: "g-1", key: "k", tab: "t1" }, { t: "shop" }],
                   "ident first, then the shop; no home");
  cmds.open();
  assert.equal(F.all.length, 1, "one socket");
  assert.ok(!ws.sent.some((m) => m.t === "home"));
  // a room opens: its net carries the shop; the shop-only socket closes
  router.releaseEcon();
  assert.equal(ws.readyState, 3);
  assert.equal(state.presence, null);
  // an owner's lobby socket says home as before
  state.addMine("MAZE-H");
  router.ensurePresence();
  F.up(F.all[1]);
  assert.deepEqual(F.all[1].sent.map((m) => m.t), ["ident", "home"]);
  router.releaseEcon();
  assert.equal(F.all[1].readyState, 1, "an owner's socket stays");
  // a shop-only socket that comes to own a maze says home then
  const st2 = new PageState(), F2 = fakeWS();
  const r2 = new SignalRouter({ state: st2, alertBar: { code: () => "", show(){}, hide(){} },
    portal: { onTransit(){} }, lobby: lobbyNull,
    openPresence: (onMsg, opt) => openPresence({ url: "ws://x/room", id: "c", WebSocket: F2.WS, retryMs: 0,
      onMsg, ...opt }) });
  r2.ensurePresence(true);
  F2.up(F2.all[0]);
  assert.equal(st2.presence.shop(), true);
  assert.deepEqual(F2.all[0].sent, [{ t: "shop", id: "c" }], "no ident (an old relay): the raw id rides along, no home");
  r2.onSignal({ t: "owned", code: "MAZE-X" });
  assert.deepEqual(F2.all[0].sent.at(-1), { t: "home", id: "c" });
  r2.releaseEcon();
  assert.equal(F2.all[0].readyState, 1);
  state.presence && state.presence.close(); st2.presence.close();
});

// ---- fakes ----
function fakeWS(){
  const F = { all: [] };
  F.WS = class { constructor(url){ this.url = url; this.readyState = 0; this.sent = []; F.all.push(this); }
                 send(d){ this.sent.push(JSON.parse(d)); } close(){ this.readyState = 3; if (this.onclose) this.onclose(); } };
  F.up = (ws) => { ws.readyState = 1; ws.onopen && ws.onopen(); };
  F.rx = (ws, m) => ws.onmessage({ data: JSON.stringify(m) });
  return F;
}

// a minimal DOM of the three templates: nodes with attributes, text,
// hidden/disabled, children and click listeners
function node(attrs = {}){
  const n = {
    attrs, hidden: false, disabled: false, textContent: "", children: [], parent: null, on: {},
    getAttribute(k){ return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v){ this.attrs[k] = String(v); },
    addEventListener(type, f){ this.on[type] = f; },
    append(...c){ for (const x of c){ x.parent = this; this.children = this.children.filter((y) => y !== x); this.children.push(x); } },
    replaceChildren(...c){ this.children = []; this.append(...c); },
    closest(sel){
      const a = sel.slice(1, -1);
      for (let x = this; x; x = x.parent) if (x.getAttribute(a) !== null) return x;
      return null;
    },
    click(){ if (this.on.click) this.on.click({ target: this }); },
    querySelectorAll(sel){
      const a = sel.slice(1, -1), out = [];
      const walk = (x) => { for (const c of x.children){ if (c.getAttribute(a) !== null) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    querySelector(sel){ return this.querySelectorAll(sel)[0] || null; },
  };
  return n;
}
function fakeDom(){
  const asked = [];
  let win = null, modal = null;
  const make = {
    "tpl-shop-modal": () => {
      modal = node({ class: "shop-modal" });
      modal.open = false;
      modal.showModal = () => { modal.open = true; };
      modal.close = () => { modal.open = false; };
      return modal;
    },
    "tpl-shop-btn": () => node({ "data-shop-x": "open", "data-t": "shop.title" }),
    "tpl-shop": () => {
      const w = node({ "data-shop": "window" });
      w.bal = node({ "data-shop-bal": "" });
      w.wares = node({ "data-shop-wares": "" });
      w.err = node({ "data-shop-err": "" });
      w.title = node({ "data-t": "shop.title" });
      w.close = node({ "data-shop-x": "close", "data-t": "shop.close" });
      w.append(w.title, w.bal, w.wares, w.err, w.close);
      w.click = (target) => w.on.click({ target });
      win = w;
      return w;
    },
    "tpl-shop-ware": () => {
      const r = node();
      r.name = node({ "data-shop-name": "" });
      r.price = node({ "data-shop-price": "" });
      r.buy = node({ "data-shop-x": "buy", "data-t": "shop.buy" });
      r.append(r.name, r.price, r.buy);
      return r;
    },
  };
  const doc = { body: node(), getElementById(id){
    asked.push(id);
    return { content: { firstElementChild: { cloneNode: () => make[id]() } } };
  } };
  return { doc, asked, slot: () => node(), get win(){ return win; }, get modal(){ return modal; } };
}
