// fee-app.test.mjs — economy Task 14: the owner's transit fee field on the
// page. FeeModel parses what the owner typed (digits only; the relay
// clamps), FeeWiring saves it through the net ({t:"fee", code, fee}) and
// shows the field only where the player owns a square (the lobby profile,
// the world map panel, the owned maze's HUD).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FeeModel } from "../src/app/fee/model.js";
import { FeeWiring } from "../src/app/fee/wiring.js";
import { openPresence } from "../src/adapters/net-relay/relay-net.js";
import { setLang } from "../src/lang/index.js";
import { DEFAULTS } from "../src/config/numbers.js";

test("parse '250' → 250, '' / 'abc' / '-3' → null", () => {
  const m = new FeeModel();
  assert.equal(m.parse("250"), 250);
  assert.equal(m.parse(" 40 "), 40);
  for (const s of ["", "abc", "-3", "2.5", "1e3", "12a", null, undefined]) assert.equal(m.parse(s), null, String(s));
});

function fakeNet(log){
  // owner 2026-12-08: a fee with no value is the slider's read
  log.reads = log.reads || [];
  return { shop: () => true, buy: () => true,
           fee(code, v){ (v === undefined ? log.reads : log).push(v === undefined ? code : [code, v]); return true; } };
}
function stateOf(o){
  return { cur: null, curCode: "", homeCode: "", owned: false, mine: new Set(), ...o };
}

test("save sends {t:fee,fee}", () => {
  setLang("en");
  const log = [], d = fakeDom();
  const state = stateOf({ homeCode: "MAZE-H", owned: true, mine: new Set(["MAZE-H"]) });
  const w = new FeeWiring({ state, doc: d.doc, net: () => fakeNet(log), nums: DEFAULTS });
  const host = d.slot();
  w.mount("lobby", host);
  const el = host.children[0];
  assert.equal(el.hidden, false);
  assert.equal(el.save.textContent, "Transit fee");   // owner 2026-12-08: the name is the button
  el.input.value = "250";
  el.click(el.save);
  assert.deepEqual([...log], [["MAZE-H", 250]]);
  w.onMsg({ t: "fee", code: "MAZE-H", fee: 250 });
  assert.equal(el.note.textContent, "Fee set to 250.");
  w.onMsg({ t: "fee", code: "MAZE-H", fee: 250, refused: "refused.feeOwner" });
  assert.equal(el.note.textContent, "You do not own that maze.");
  // not digits: nothing goes out, the field says why
  el.input.value = "abc";
  el.click(el.save);
  assert.equal(log.length, 1);
  assert.equal(el.note.textContent, "A fee must be a number.");
  // in my own maze the HUD's field is for that maze
  const hud = d.slot();
  w.mount("hud", hud);
  assert.equal(hud.children[0].hidden, true, "no maze open");
  state.cur = { net: fakeNet(log) };
  state.curCode = "MAZE-H";
  w.refresh();
  assert.equal(hud.children[0].hidden, false);
  hud.children[0].input.value = "40";
  hud.children[0].click(hud.children[0].save);
  assert.deepEqual(log.at(-1), ["MAZE-H", 40]);

  // on the wire (the lobby line): {t:"fee", code, fee}
  const F = fakeWS(), got = [];
  const p = openPresence({ url: "ws://x/room", id: "c", WebSocket: F.WS, onMsg: (m) => got.push(m), retryMs: 0 });
  F.up(F.all[0]);
  assert.equal(p.fee("MAZE-H", 250), true);
  assert.deepEqual(F.all[0].sent.at(-1), { t: "fee", code: "MAZE-H", fee: 250 });
  F.rx(F.all[0], { t: "fee", code: "MAZE-H", fee: 250 });
  assert.deepEqual(got.at(-1), { t: "fee", code: "MAZE-H", fee: 250 });
  p.close();
});

test("hidden for a non-owner", () => {
  setLang("en");
  const log = [], d = fakeDom();
  const state = stateOf({ homeCode: "MAZE-H", cur: { net: fakeNet(log) }, curCode: "MAZE-O" });
  const w = new FeeWiring({ state, doc: d.doc, net: () => fakeNet(log), nums: DEFAULTS });
  const slots = ["lobby", "map", "hud"].map((p) => { const h = d.slot(); w.mount(p, h); return h; });
  for (const h of slots) assert.equal(h.children[0].hidden, true);
  // another's maze: the HUD stays hidden, the map and lobby show my own one
  state.mine.add("MAZE-H");
  w.refresh();
  assert.deepEqual(slots.map((h) => h.children[0].hidden), [false, false, true]);
  const src = ["model", "view", "wiring"].map((f) =>
    readFileSync(new URL("../src/app/fee/" + f + ".js", import.meta.url), "utf8")).join("\n")
    .replace(/^\s*\/\/.*$/gm, "");   // the code, not its comments
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|createElement|<[a-z]+[ >]/);
});

test("in my own maze one fee field shows: the HUD's, not the map's above it", () => {
  setLang("en");
  const log = [], d = fakeDom();
  const state = stateOf({ homeCode: "MAZE-H", mine: new Set(["MAZE-H"]), cur: { net: fakeNet(log) }, curCode: "MAZE-H" });
  const w = new FeeWiring({ state, doc: d.doc, net: () => fakeNet(log), nums: DEFAULTS });
  const map = d.slot(), hud = d.slot();
  w.mount("map", map); w.mount("hud", hud);
  assert.deepEqual([map, hud].map((h) => h.children[0].hidden), [true, false]);
  // in another's maze the map's field is the only one: it sets my own maze's fee
  state.curCode = "MAZE-O";
  w.refresh();
  assert.deepEqual([map, hud].map((h) => h.children[0].hidden), [false, true]);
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
function node(attrs = {}){
  return {
    attrs, hidden: false, textContent: "", value: "", children: [], parent: null, on: {},
    getAttribute(k){ return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v){ this.attrs[k] = String(v); },
    addEventListener(type, f){ this.on[type] = f; },
    append(...c){ for (const x of c){ x.parent = this; this.children.push(x); } },
    closest(sel){
      const a = sel.slice(1, -1);
      for (let x = this; x; x = x.parent) if (x.getAttribute(a) !== null) return x;
      return null;
    },
    querySelectorAll(sel){
      const a = sel.slice(1, -1), out = [];
      const walk = (x) => { for (const c of x.children){ if (c.getAttribute(a) !== null) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    querySelector(sel){ return this.querySelectorAll(sel)[0] || null; },
  };
}
function fakeDom(){
  const make = () => {
    const el = node({ "data-fee": "" });
    el.input = node({ "data-fee-input": "" });
    el.val = node({ "data-fee-val": "" });
    el.save = node({ "data-fee-x": "save", "data-t": "fee.label" });
    el.note = node({ "data-fee-note": "" });
    el.append(el.input, el.val, el.save, el.note);
    el.click = (target) => el.on.click({ target });
    return el;
  };
  const doc = { getElementById: (id) => {
    assert.equal(id, "tpl-fee");
    return { content: { firstElementChild: { cloneNode: make } } };
  } };
  return { doc, slot: () => node() };
}

test("owner 2026-12-08: the fee is a slider 50..350, at 100 until the relay says, read once", () => {
  setLang("en");
  const log = [], d = fakeDom();
  const state = stateOf({ homeCode: "MAZE-H", mine: new Set(["MAZE-H"]) });
  const net = fakeNet(log);
  const w = new FeeWiring({ state, doc: d.doc, net: () => net, nums: DEFAULTS });
  const host = d.slot();
  w.mount("lobby", host);
  const el = host.children[0];
  assert.deepEqual([el.input.min, el.input.max, el.input.step, el.input.value, el.val.textContent],
                   ["50", "350", "10", "100", "100"]);
  assert.deepEqual(log.reads, ["MAZE-H"], "the slider asks the relay once");
  w.refresh();
  assert.deepEqual(log.reads, ["MAZE-H"], "only once");
  // the read's answer moves the slider and says nothing
  w.onMsg({ t: "fee", code: "MAZE-H", fee: 40, read: true });
  assert.deepEqual([el.input.value, el.val.textContent, el.note.textContent], ["40", "40", ""]);
  // a save says so; the slider stays where it was set
  w.onMsg({ t: "fee", code: "MAZE-H", fee: 60 });
  assert.deepEqual([el.input.value, el.note.textContent], ["60", "Fee set to 60."]);
  // a refusal keeps the last fee
  w.onMsg({ t: "fee", code: "MAZE-H", fee: null, refused: "refused.feeOwner" });
  assert.equal(el.input.value, "60");
});

test("the read on the wire is {t:fee, code} with no fee", async () => {
  const { ECON_OUT } = await import("../src/adapters/net-relay/relay-protocol.js");
  assert.deepEqual(ECON_OUT.fee("MAZE-H"), { t: "fee", code: "MAZE-H" });
  assert.deepEqual(ECON_OUT.fee("MAZE-H", 30), { t: "fee", code: "MAZE-H", fee: 30 });
  assert.equal(ECON_OUT.fee("MAZE-H", NaN), null);
  assert.equal(ECON_OUT.fee("", 30), null);
});
