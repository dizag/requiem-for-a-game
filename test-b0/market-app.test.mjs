// market-app.test.mjs — Market T8: the market page. The model (the relay's
// {t:"market"} state -> the panel: kit, points, wares with quote()'s cost,
// the exits N/E/S/W, home), the commands (swap once per answer, an exit is
// a join with the market's via, a refusal goes home with its reason), the
// replies router (a pending marketIn ask takes its answer, any other
// {t:"market"} goes to the page; a timed-out ask is cleared), the view
// (index.html's tpl-market* templates, cloned; no HTML in JS) and the wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MarketModel } from "../src/app/market/model.js";
import { MarketCommands } from "../src/app/market/commands.js";
import { MarketReplies } from "../src/app/market/replies.js";
import { createMarketView } from "../src/app/market/view.js";
import { MarketWiring } from "../src/app/market/wiring.js";
import { PortalWiring } from "../src/app/portal/wiring.js";
import { quote } from "../src/plugins/market/price.js";
import { setLang, t } from "../src/lang/index.js";
import WORLD from "../src/config/world.json" with { type: "json" };

const KIT = { pack: [{ type: "bombs", count: 3, left: null, hp: null }, { type: "dash", count: 1, left: null, hp: null }],
              hp: 5, rescue: 0 };
const FOREIGN = { code: "EEE", map: "m2", x: 3, y: 0, whose: "foreign", label: "Ann", fee: 30 };
const STATE = { t: "market", code: "MKT", points: 100, feePct: 10, kit: KIT,
  prices: { bombs: 50, shield: 80, speed: 60, dash: 40, jump: 40, life: 70 },
  counts: { bombs: 3, shield: 1, speed: 1, dash: 1, jump: 1, life: 1 },
  exits: { N: null, E: FOREIGN, S: { code: "SSS", map: "m1", whose: "mine", label: "me" },
           W: { code: "WWW", map: "m3", whose: "empty", label: "" } } };
const NUMS = (pct) => ({ MARKET_FEE_PCT: pct, MARKET_FEE_STEP_PCT: 0, MARKET_FEE_MIN_PCT: 0 });

const opened = (m = STATE) => { const md = new MarketModel(); md.onState(m); return md; };
const exitOf = (p, side) => p.exits.find((e) => e.side === side);

// ---------------------------------------------------------------- model --

test("model: {t:market, code} opens the page, {t:market, code:null} closes it", () => {
  const m = new MarketModel();
  assert.equal(m.panel().open, false, "closed before any state");
  m.onState(STATE);
  assert.equal(m.panel().open, true, "a state with a code opens it (the reload case)");
  assert.equal(m.code, "MKT");
  m.onState({ t: "market", code: null });
  assert.equal(m.panel().open, false, "code null: not at the market");
  m.onState({ t: "shop", code: "X" });
  assert.equal(m.panel().open, false, "another message type changes nothing");
});

test("model: a reply without a code keeps the page and shows its refusal", () => {
  const m = opened();
  m.onState({ t: "market", refused: "refused.marketIn" });
  const p = m.panel();
  assert.equal(p.open, true);
  assert.equal(p.refused, "refused.marketIn");
  m.onState(STATE);
  assert.equal(m.panel().refused, "", "a state without refused clears the line");
});

test("model: points, fee and the kit as lang keys", () => {
  const p = opened().panel();
  assert.deepEqual(p.points, { key: "market.points", args: { points: 100 } });
  assert.deepEqual(p.fee, { key: "market.fee", args: { pct: 10 } });
  assert.deepEqual(p.kit.map((r) => [r.type, r.name.key, r.count, r.given]),
                   [["bombs", "art.bombs", 3, true], ["dash", "art.dash", 1, false]]);
  assert.deepEqual(p.home, { key: "market.home" });
});

test("model: a ware's cost is price.js quote() for the give/take pair", () => {
  const m = opened();
  const p = m.panel();
  assert.deepEqual(p.wares.map((w) => w.take), ["shield", "speed", "dash", "jump", "life"], "not the given type");
  for (const w of p.wares) {
    const q = quote(KIT, "bombs", w.take, 0, NUMS(10));
    assert.deepEqual(w.cost, { key: "market.cost", args: { cost: q.cost } }, w.take);
    assert.equal(w.name.key, "art." + w.take);
    assert.equal(w.can, q.cost <= 100, w.take);
  }
  m.selectGive("dash");
  const p2 = m.panel();
  assert.deepEqual(p2.wares.map((w) => w.take), ["bombs", "shield", "speed", "jump", "life"]);
  const q = quote(KIT, "dash", "life", 0, NUMS(10));
  assert.equal(p2.wares.find((w) => w.take === "life").cost.args.cost, q.cost);
});

test("model: a ware the points do not pay is disabled with its reason", () => {
  const m = opened({ ...STATE, points: 5 });
  const w = m.panel().wares.find((x) => x.take === "shield");
  assert.equal(w.can, false);
  assert.equal(w.why, "refused.marketFunds");
});

test("model: an empty pack gives nothing to give, every ware is disabled", () => {
  const m = opened({ ...STATE, kit: { pack: [], hp: 5, rescue: 0 } });
  const p = m.panel();
  assert.equal(p.kit.length, 0);
  assert.ok(p.wares.every((w) => !w.can), "nothing to give");
  assert.ok(p.wares.every((w) => w.why === "refused.marketGive"));
});

test("model: the given type resets when its slot is gone", () => {
  const m = opened();
  m.selectGive("dash");
  m.onState({ ...STATE, kit: { pack: [{ type: "bombs", count: 3 }], hp: 5, rescue: 0 } });
  assert.equal(m.give, "bombs");
  m.selectGive("gun");
  assert.equal(m.give, "bombs", "a type not in the pack is not taken");
});

test("model: exits — foreign: attack + transit; mine/empty: go; null: closed", () => {
  const p = opened().panel();
  assert.deepEqual(p.exits.map((e) => e.side), ["N", "E", "S", "W"]);
  const n = exitOf(p, "N");
  assert.equal(n.closed, true);
  assert.deepEqual(n.buttons, []);
  assert.deepEqual(n.sideName, { key: "market.side.N" });
  const e = exitOf(p, "E");
  assert.equal(e.closed, false);
  assert.deepEqual(e.buttons.map((b) => [b.how, b.key, b.can]),
                   [["attack", "portal.attack", true], ["transit", "portal.transit", true]]);
  assert.deepEqual(e.label, { key: "portal.whose", args: { name: "Ann" } });
  assert.deepEqual(exitOf(p, "S").buttons.map((b) => [b.how, b.key, b.can]), [["own", "market.exit.go", true]]);
  assert.deepEqual(exitOf(p, "W").buttons.map((b) => [b.how, b.key, b.can]), [["enter", "market.exit.go", true]]);
});

test("model: transit is disabled below the fee, with the fee as its reason", () => {
  const e = exitOf(opened({ ...STATE, points: 29 }).panel(), "E");
  const tr = e.buttons.find((b) => b.how === "transit");
  assert.equal(tr.can, false);
  assert.deepEqual(tr.why, { key: "portal.fee", args: { fee: 30, you: 29 } });
  assert.equal(e.buttons.find((b) => b.how === "attack").can, true, "attack has no fee");
  assert.ok(opened({ ...STATE, points: 30 }).panel().exits[1].buttons[1].can, "exactly the fee pays");
});

test("model: there is always a home, even with every exit closed", () => {
  const p = opened({ ...STATE, exits: { N: null, E: null, S: null, W: null } }).panel();
  assert.ok(p.exits.every((e) => e.closed));
  assert.deepEqual(p.home, { key: "market.home" });
});

// ------------------------------------------------------------- commands --

function rig(o = {}){
  const log = [];
  const waits = new Map();
  const wait = { start(k, d){ waits.set(k, d); }, end(k){ waits.delete(k); }, endIf(f){ for (const [k, d] of [...waits]) if (f(d, k)) waits.delete(k); },
                 has: (k) => waits.has(k), list: () => [...waits].map(([key, data]) => ({ key, data })) };
  const net = { swap(g, tk, c){ log.push(["swap", g, tk, c]); return true; } };
  const app = {
    async join(to, via){ log.push(["join", to.code, via]); return o.join || { refused: "" }; },
    async market(to, via){ log.push(["market", to.code, via]); return { refused: "" }; },
    async home(){ log.push(["home"]); },
  };
  const model = new MarketModel();
  let renders = 0;
  const c = new MarketCommands({ model, net: () => net, wait, app, world: WORLD,
    say: (k, a) => log.push(["say", k, a]), render: () => { renders++; } });
  return { c, model, log, waits, renders: () => renders };
}

test("commands: a second swap while one waits sends nothing", () => {
  const r = rig();
  r.c.open(STATE);
  const cost = quote(KIT, "bombs", "dash", 0, NUMS(10)).cost;
  assert.equal(r.c.swap("dash"), true);
  assert.equal(r.c.swap("dash"), false, "the first still waits");
  assert.equal(r.c.swap("jump"), false, "any swap waits for the answer");
  assert.deepEqual(r.log, [["swap", "bombs", "dash", cost]]);
  assert.deepEqual(r.c.busy(), ["dash"]);
  r.c.onMsg({ ...STATE, points: 100 - cost });
  assert.deepEqual(r.c.busy(), [], "the answer ends the wait");
  assert.equal(r.c.swap("jump"), true, "then a new swap goes");
  assert.equal(r.log.length, 2);
});

test("commands: a swap the model refuses is not sent", () => {
  const r = rig();
  r.c.open({ ...STATE, points: 0 });
  assert.equal(r.c.swap("shield"), false);
  assert.equal(r.c.swap("bombs"), false, "the same type");
  assert.deepEqual(r.log, []);
});

test("commands: exit E transit joins with the market's via and its fee", async () => {
  const r = rig();
  r.c.open(STATE);
  await r.c.exit("E", "transit");
  assert.deepEqual(r.log, [["join", "EEE", { from: "MKT", side: "W", how: "transit", fee: 30 }]]);
  assert.equal(r.model.panel().open, false, "the page closes as it leaves");
});

test("commands: exit S on my own maze joins with how own, no fee", async () => {
  const r = rig();
  r.c.open(STATE);
  await r.c.exit("S", "own");
  assert.deepEqual(r.log, [["join", "SSS", { from: "MKT", side: "N", how: "own" }]]);
});

test("commands: a refused exit goes home and says why", async () => {
  const r = rig({ join: { refused: "refused.fee", args: { fee: 30 } } });
  r.c.open(STATE);
  await r.c.exit("E", "transit");
  assert.deepEqual(r.log.slice(1), [["home"], ["say", "refused.fee", { fee: 30 }]]);
});

test("commands: a closed side or a button the model does not offer does nothing", async () => {
  const r = rig();
  r.c.open(STATE);
  await r.c.exit("N", "enter");
  await r.c.exit("E", "own");
  await r.c.exit("X", "attack");
  assert.deepEqual(r.log, []);
  assert.equal(r.model.panel().open, true);
});

test("commands: home closes the page and opens my maze", async () => {
  const r = rig();
  r.c.open(STATE);
  await r.c.home();
  assert.deepEqual(r.log, [["home"]]);
  assert.equal(r.model.panel().open, false);
});

test("commands: a late state after leaving does not reopen the page; a new open does", async () => {
  const r = rig();
  r.c.open(STATE);
  await r.c.home();
  r.c.onMsg(STATE);
  assert.equal(r.model.panel().open, false, "the late swap answer");
  r.c.open(STATE);
  assert.equal(r.model.panel().open, true, "the portal opened it again");
  r.c.onMsg({ t: "market", code: null });
  assert.equal(r.model.panel().open, false);
});

// -------------------------------------------------------------- replies --

function replies(){
  const page = [], timers = [];
  const rp = new MarketReplies({ ms: 500, after: (ms, f) => timers.push(f), page: (m) => page.push(m) });
  return { rp, page, timers };
}

test("replies: a pending ask takes its answer (the state of its code, or a refusal)", async () => {
  const { rp, page } = replies();
  const sent = [];
  const a = rp.ask({ code: "MKT", from: "AAA", side: "E" }, () => sent.push(1));
  assert.deepEqual(sent, [1]);
  rp.onMsg(STATE);
  assert.equal(await a, STATE);
  assert.deepEqual(page, []);
  const b = rp.ask({ code: "MKT", from: "AAA", side: "E" }, () => {});
  rp.onMsg({ t: "market", refused: "refused.marketIn" });
  assert.deepEqual(await b, { t: "market", refused: "refused.marketIn" });
});

test("replies: a reply no ask waits for goes to the page", () => {
  const { rp, page } = replies();
  rp.onMsg(STATE);
  rp.onMsg({ t: "market", code: null });
  assert.equal(page.length, 2, "the reload answer and a swap answer");
  rp.ask({ code: "MKT" }, () => {});
  const other = { ...STATE, code: "OTHER" };
  rp.onMsg(other);
  assert.deepEqual(page[2], other, "another market's state is not the ask's answer");
});

test("replies: a timed-out ask is cleared, its late reply goes to the page", async () => {
  const { rp, page, timers } = replies();
  const a = rp.ask({ code: "MKT" }, () => {});
  timers[0]();
  assert.deepEqual(await a, { refused: "refused.marketIn" });
  rp.onMsg(STATE);
  assert.deepEqual(page, [STATE], "not taken as the answer of an ask");
  const b = rp.ask({ code: "MKT" }, () => {});
  timers[0]();   // the old timer must not settle the new ask
  rp.onMsg(STATE);
  assert.equal(await b, STATE);
});

test("replies: a second ask settles the first as refused", async () => {
  const { rp } = replies();
  const a = rp.ask({ code: "MKT" }, () => {});
  const b = rp.ask({ code: "MKT" }, () => {});
  assert.deepEqual(await a, { refused: "refused.marketIn" });
  rp.onMsg(STATE);
  assert.equal(await b, STATE);
});

// ----------------------------------------------------------------- view --

// a tiny DOM over index.html's real templates: enough for the view
class El {
  constructor(tag, attrs = {}, doc = null){ this.tagName = tag.toUpperCase(); this.a = { ...attrs }; this.children = []; this.parent = null;
    this.doc = doc; this.on = {}; this._text = ""; this.checked = "checked" in attrs; }
  getAttribute(k){ return Object.hasOwn(this.a, k) ? this.a[k] : null; }
  setAttribute(k, v){ this.a[k] = String(v); }
  removeAttribute(k){ delete this.a[k]; }
  hasAttribute(k){ return Object.hasOwn(this.a, k); }
  get hidden(){ return this.hasAttribute("hidden"); }
  set hidden(v){ if (v) this.a.hidden = ""; else delete this.a.hidden; }
  get disabled(){ return this.hasAttribute("disabled"); }
  set disabled(v){ if (v) this.a.disabled = ""; else delete this.a.disabled; }
  get id(){ return this.getAttribute("id") || ""; }
  set id(v){ this.a.id = v; }
  get textContent(){ return this._text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v){ this._text = String(v); for (const c of this.children) c.parent = null; this.children = []; }
  append(...cs){ for (const c of cs){ if (c.parent) c.parent.children = c.parent.children.filter((x) => x !== c); c.parent = this; this.children.push(c); } }
  replaceChildren(...cs){ for (const c of this.children) c.parent = null; this.children = []; this.append(...cs); }
  addEventListener(k, f){ (this.on[k] = this.on[k] || []).push(f); }
  focus(){ if (this.doc) this.doc.activeElement = this; }
  contains(n){ for (let x = n; x; x = x.parent) if (x === this) return true; return false; }
  closest(sel){ for (let x = this; x; x = x.parent) if (match(x, sel)) return x; return null; }
  all(){ return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel){ return this.all().filter((x) => match(x, sel)); }
  querySelector(sel){ return this.querySelectorAll(sel)[0] || null; }
  cloneNode(){ const c = new El(this.tagName.toLowerCase(), this.a, this.doc); c._text = this._text; c.checked = this.checked;
    c.append(...this.children.map((k) => k.cloneNode(true))); return c; }
  fire(k, target = this){ for (let x = this; x; x = x.parent) for (const f of x.on[k] || []) f({ target }); }
}
function match(el, sel){
  const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
  if (!m) throw new Error("fake DOM: selector " + sel);
  return el.hasAttribute(m[1]) && (m[2] === undefined || el.getAttribute(m[1]) === m[2]);
}
const VOID = new Set(["input", "br", "img", "hr", "source", "wbr", "col"]);
function parse(html, doc){
  return parseAll(html, doc)[0];
}
function parseAll(html, doc){
  const root = new El("root", {}, doc);
  let cur = root;
  for (const tok of html.match(/<\/?[a-z0-9]+[^>]*>|[^<]+/g) || []){
    const close = /^<\/([a-z0-9]+)>$/.exec(tok);
    if (close){ cur = cur.parent; continue; }
    const open = /^<([a-z0-9]+)([^>]*)>$/.exec(tok);
    if (!open){ cur._text += tok.trim() ? tok : ""; continue; }
    const attrs = {};
    for (const a of open[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] === undefined ? "" : a[2];
    const el = new El(open[1], attrs, doc);
    cur.append(el);
    if (!VOID.has(open[1]) && !open[2].endsWith("/")) cur = el;
  }
  return root.children;
}
const PAGE = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const tplOf = (id) => {
  const m = new RegExp('<template id="' + id + '">([\\s\\S]*?)</template>').exec(PAGE);
  assert.ok(m, id + " is in index.html");
  return m[1];
};
// the real <body> of index.html (no comments, no scripts): its top layers
const BODY = /<body>([\s\S]*?)<\/body>/.exec(PAGE)[1]
  .replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
function fakeDoc(){
  const doc = { activeElement: null };
  doc.body = new El("body", {}, doc);
  doc.body.append(...parseAll(BODY, doc));
  const host = doc.body.children.find((e) => e.id === "market");
  doc.getElementById = (id) => (id === "market" ? host
    : { content: { firstElementChild: parse(tplOf(id), doc) } });
  return { doc, host };
}
const layers = (doc) => doc.body.children.filter((e) => e.tagName !== "TEMPLATE");
const part = (el, name) => el.querySelector("[" + name + "]");

test("view: index.html has the market host and its templates", () => {
  assert.match(PAGE, /<div id="market"[^>]*hidden/);
  for (const id of ["tpl-market", "tpl-market-give", "tpl-market-ware", "tpl-market-exit", "tpl-market-go"]) tplOf(id);
});

test("view: renders points, pack, wares and exits from lang keys", () => {
  setLang("en");
  const { doc, host } = fakeDoc();
  const on = { give(){}, swap(){}, exit(){}, home(){} };
  const v = createMarketView(doc, on);
  const m = opened();
  v.render({ ...m.panel(), busy: [] });
  assert.equal(host.hidden, false);
  const win = host.children[0];
  assert.equal(part(win, "data-market-points").textContent, t("market.points", { points: 100 }));
  const gives = win.querySelectorAll('[data-market-x="give"]');
  assert.deepEqual(gives.map((g) => [g.getAttribute("value"), g.checked]), [["bombs", true], ["dash", false]]);
  const wares = win.querySelectorAll('[data-market-x="swap"]');
  assert.equal(wares.length, 5);
  const shield = wares.find((b) => b.getAttribute("data-take") === "shield");
  assert.ok(shield.textContent.includes(t("art.shield")), "the button names its ware for a screen reader");
  const exits = win.querySelectorAll('[data-market-x="exit"]');
  assert.deepEqual(exits.map((b) => [b.getAttribute("data-side"), b.getAttribute("data-how"), part(b, "data-market-go-t").textContent]),
                   [["E", "attack", "ATTACK"], ["E", "transit", "TRANSIT"], ["S", "own", t("market.exit.go")], ["W", "enter", t("market.exit.go")]]);
  assert.ok(exits[0].textContent.includes(t("market.side.E")), "an exit button names its side for a screen reader");
  assert.ok(win.textContent.includes(t("market.exit.closed")), "the closed north row");
  v.render({ ...new MarketModel().panel(), busy: [] });
  assert.equal(host.hidden, true);
});

test("view: a disabled button carries its reason (aria-describedby)", () => {
  setLang("en");
  const { doc, host } = fakeDoc();
  const v = createMarketView(doc, { give(){}, swap(){}, exit(){}, home(){} });
  v.render({ ...opened({ ...STATE, points: 29 }).panel(), busy: [] });
  const win = host.children[0];
  const tr = win.querySelector('[data-how="transit"]');
  assert.equal(tr.disabled, true);
  const why = win.querySelectorAll("[id]").find((e) => e.id === tr.getAttribute("aria-describedby"));
  assert.ok(why, "the reason's element exists");
  assert.equal(why.textContent, t("portal.fee", { fee: 30, you: 29 }));
  const sh = win.querySelector('[data-take="shield"]');
  assert.equal(sh.disabled, true);
  const shWhy = win.querySelectorAll("[id]").find((e) => e.id === sh.getAttribute("aria-describedby"));
  assert.equal(shWhy.textContent, t("refused.marketFunds"));
});

test("view: clicks and the give choice call the commands; a disabled button does nothing", () => {
  const { doc, host } = fakeDoc();
  const calls = [];
  const v = createMarketView(doc, { give: (x) => calls.push(["give", x]), swap: (x) => calls.push(["swap", x]),
    exit: (s, h) => calls.push(["exit", s, h]), home: () => calls.push(["home"]) });
  v.render({ ...opened({ ...STATE, points: 29 }).panel(), busy: [] });
  const win = host.children[0];
  const btn = (sel) => win.querySelector(sel);
  btn('[data-take="dash"]').fire("click");
  btn('[data-take="shield"]').fire("click");
  btn('[data-how="attack"]').fire("click");
  btn('[data-how="transit"]').fire("click");
  btn('[data-market-x="home"]').fire("click");
  const dash = win.querySelectorAll('[data-market-x="give"]')[1];
  dash.fire("change");
  assert.deepEqual(calls, [["swap", "dash"], ["exit", "E", "attack"], ["home"], ["give", "dash"]]);
});

test("view: a waiting swap shows busy; the refusal fills the alert line", () => {
  setLang("en");
  const { doc, host } = fakeDoc();
  const v = createMarketView(doc, { give(){}, swap(){}, exit(){}, home(){} });
  const m = opened();
  m.onState({ t: "market", refused: "refused.marketPrice" });
  v.render({ ...m.panel(), busy: ["dash"] });
  const win = host.children[0];
  assert.equal(win.querySelector('[data-take="dash"]').ariaBusy, "true");
  const err = part(win, "data-market-err");
  assert.equal(err.hidden, false);
  assert.equal(err.textContent, t("refused.marketPrice"));
});

test("view: focus stays on the same control across a repaint", () => {
  const { doc, host } = fakeDoc();
  const v = createMarketView(doc, { give(){}, swap(){}, exit(){}, home(){} });
  const m = opened();
  v.render({ ...m.panel(), busy: [] });
  host.children[0].querySelector('[data-take="jump"]').focus();
  v.render({ ...m.panel(), busy: ["jump"] });
  assert.equal(doc.activeElement.getAttribute("data-take"), "jump");
  assert.ok(host.contains(doc.activeElement), "the new button, not the old one");
});

test("view: the rest of the page is inert while the market is up, and let go after", () => {
  const { doc, host } = fakeDoc();
  const v = createMarketView(doc, { give(){}, swap(){}, exit(){}, home(){} });
  const others = layers(doc).filter((e) => e !== host);
  for (const id of ["menu", "missionWin", "transitNotes", "toasts"]) assert.ok(others.some((e) => e.id === id), id + " is a top layer");
  // a layer appended by the app (the alert bar), and one already inert by its own code
  const bar = new El("div", { class: "siege-alert" }, doc), own = new El("div", { inert: "" }, doc);
  doc.body.append(bar, own);
  v.render({ ...new MarketModel().panel(), busy: [] });
  assert.ok(layers(doc).every((e) => e === own || !e.hasAttribute("inert")), "closed: nothing inert");
  v.render({ ...opened().panel(), busy: [] });
  assert.equal(host.hasAttribute("inert"), false, "the market itself stays live");
  assert.ok([...others, bar].every((e) => e.hasAttribute("inert")), "every other layer is inert");
  v.render({ ...opened().panel(), busy: [] });   // a repaint while open
  v.render({ ...new MarketModel().panel(), busy: [] });
  assert.ok([...others, bar].every((e) => !e.hasAttribute("inert")), "closed again: let go");
  assert.equal(own.hasAttribute("inert"), true, "a layer inert by its own code stays so");
});

test("wiring: leave() (any play() elsewhere) closes the page and lets the rest go", () => {
  const { doc, host } = fakeDoc();
  const w = new MarketWiring({ doc, net: () => null, app: {}, world: WORLD, say(){} });
  w.open(STATE);
  assert.equal(host.hidden, false);
  w.leave();
  assert.equal(w.isOpen(), false);
  assert.equal(host.hidden, true);
  assert.ok(layers(doc).every((e) => !e.hasAttribute("inert")));
  w.onMsg(STATE);
  assert.equal(w.isOpen(), false, "a late state does not reopen it");
});

test("main.js: play() closes the market page first (the alert bar, the map, an exit)", () => {
  const src = readFileSync(new URL("../src/app/main.js", import.meta.url), "utf8");
  assert.match(src, /const play = \(pick\) => \{ market\.leave\(\);/);
  assert.ok(src.indexOf("const market = new MarketWiring") < src.indexOf("const onEscape"), "built before any key or click can play");
});

test("market sources: no HTML in JS", () => {
  for (const f of ["model", "commands", "view", "wiring", "replies"]) {
    const src = readFileSync(new URL("../src/app/market/" + f + ".js", import.meta.url), "utf8")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|createElement|<[a-z]+[ >]/, f);
  }
});

// --------------------------------------------------------------- wiring --

test("wiring: open shows the page, onMsg routes, isOpen follows it", () => {
  const fake = { last: null, render(p){ this.last = p; } };
  const w = new MarketWiring({ doc: {}, net: () => null, app: {}, world: WORLD, say(){},
    createView: () => fake });
  assert.equal(w.isOpen(), false);
  w.open(STATE);
  assert.equal(w.isOpen(), true);
  assert.equal(fake.last.open, true);
  w.onMsg({ t: "market", code: null });
  assert.equal(w.isOpen(), false);
  w.onMsg(STATE);
  assert.equal(w.isOpen(), true, "the reload answer opens it");
});

test("PortalWiring hands its app (join / market / home) out for the market page", () => {
  const pw = new PortalWiring({ state: {}, roots: {}, world: WORLD, lobby: { close(){} }, leave: async () => {}, play: async () => {},
    createView: () => ({}), createController: () => ({}) });
  for (const k of ["join", "market", "home"]) assert.equal(typeof pw.app[k], "function", k);
});

// ------------------------------------------------- Market final fix M3/M4 --

test("model: a ware says what one press gives and takes (quote's gives / takes)", () => {
  const m = opened();
  const shield = m.panel().wares.find((w) => w.take === "shield");
  const q = quote(KIT, "bombs", "shield", 0, NUMS(10));
  assert.deepEqual(shield.deal, { key: "market.deal", args: { gives: q.gives, takes: q.takes } });
  assert.deepEqual(shield.deal.args, { gives: 3, takes: 1 }, "the whole box of bombs goes");
  m.selectGive("dash");
  const bombs = m.panel().wares.find((w) => w.take === "bombs");
  assert.deepEqual(bombs.deal.args, { gives: 1, takes: 3 }, "bombs come as a box of 3");
  const none = opened({ ...STATE, kit: { pack: [], hp: 5, rescue: 0 } }).panel().wares[0];
  assert.equal(none.deal, null, "nothing to give: no deal line");
});

test("view: the ware row shows its deal line from tpl-market-ware", () => {
  setLang("en");
  assert.match(tplOf("tpl-market-ware"), /data-market-deal/);
  const { doc, host } = fakeDoc();
  const v = createMarketView(doc, { give(){}, swap(){}, exit(){}, home(){} });
  v.render({ ...opened().panel(), busy: [] });
  const row = host.children[0].querySelector('[data-take="shield"]').parent;
  assert.equal(part(row, "data-market-deal").textContent, t("market.deal", { gives: 3, takes: 1 }));
});

test("commands: a swap with the line down (swap false / no net) says no connection", () => {
  for (const net of [{ swap: () => false }, null]){
    const model = new MarketModel();
    const c = new MarketCommands({ model, net: () => net, app: {}, world: WORLD, say(){}, render(){} });
    c.open(STATE);
    assert.equal(c.swap("dash"), false);
    assert.equal(model.panel().refused, "market.noLine");
    assert.deepEqual(c.busy(), []);
    c.onMsg(STATE);
    assert.equal(model.panel().refused, "", "the next state clears it");
  }
});

test("the deal and no-connection keys are in en and bg", async () => {
  const BG = (await import("../src/lang/bg.js")).default;
  for (const k of ["market.deal", "market.noLine"]){
    setLang("en");
    assert.notEqual(t(k, { gives: 1, takes: 1 }), k, "en " + k);
    assert.ok(typeof BG[k] === "string" && BG[k].length > 0, "bg " + k);
  }
});
