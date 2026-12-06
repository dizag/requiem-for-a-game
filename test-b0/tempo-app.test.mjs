// tempo-app.test.mjs — maze tempo Task 8: the owner's tempo slider on the
// page. ECON_OUT.tempo builds the read and the set; TempoModel keeps the
// relay's answers ({t:"tempo", code, v, pct, wait, refused?, n?}) and gives
// each place (lobby, map, hud) its panel; TempoWiring asks the relay once
// per owned maze, sends a SET and unlocks the slider when the wait is over.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TempoModel } from "../src/app/tempo/model.js";
import { TempoWiring } from "../src/app/tempo/wiring.js";
import { ECON_OUT, ECON_T } from "../src/adapters/net-relay/relay-protocol.js";
import { openPresence } from "../src/adapters/net-relay/relay-net.js";
import { SignalRouter } from "../src/app/signals.js";
import { DEFAULTS } from "../src/config/numbers.js";
import { setLang, t } from "../src/lang/index.js";

const stateOf = (o) => ({ cur: null, curCode: "", homeCode: "", owned: false, mine: new Set(), ...o });
const mineH = () => stateOf({ homeCode: "h", mine: new Set(["h"]) });
const fakeNet = (log) => ({ tempo(code, v){ log.push([code, v]); return true; } });

test("ECON_OUT.tempo: read, set, bad", () => {
  assert.deepEqual(ECON_OUT.tempo("c"), { t: "tempo", code: "c" });
  assert.deepEqual(ECON_OUT.tempo("c", 120), { t: "tempo", code: "c", v: 120 });
  for (const a of [["", 120], ["c", NaN], ["c", "120"], [5, 120], ["c", null], ["c", Infinity], [undefined]])
    assert.equal(ECON_OUT.tempo(...a), null, JSON.stringify(a));
  assert.equal(ECON_T.has("tempo"), true);
});

test("the panel shows only where I own a square, with the config's bounds", () => {
  const m = new TempoModel();
  assert.equal(m.panel("hud", stateOf({}), DEFAULTS).show, false);
  assert.equal(m.panel("nowhere", mineH(), DEFAULTS).show, false);
  const p = m.panel("lobby", mineH(), DEFAULTS);
  assert.deepEqual([p.show, p.code, p.v, p.min, p.max, p.step, p.locked, p.note],
                   [true, "h", 100, 80, 150, 5, false, null]);
  // the same places as the fee field: in my own maze the HUD's, not the map's
  const inMine = stateOf({ homeCode: "h", mine: new Set(["h"]), cur: {}, curCode: "h" });
  assert.deepEqual(["lobby", "map", "hud"].map((pl) => m.panel(pl, inMine, DEFAULTS).show), [true, false, true]);
});

test("an answer sets the slider, the lock and the note", () => {
  const m = new TempoModel(), s = mineH();
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 20 });
  let p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [120, true, { key: "tempo.saved", args: { pct: 120 } }]);
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 5, refused: "refused.tempoWait", n: 5 });
  p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [120, true, { key: "refused.tempoWait", args: { n: 5 } }]);
  // the same value read again while it waits: the wait line; then free
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 3 });
  p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [120, true, { key: "tempo.wait", args: { n: 3 } }]);
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 0 });
  p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [120, false, null]);
});

test("a plain read of a maze at rest leaves no note; junk answers change nothing", () => {
  const m = new TempoModel(), s = mineH();
  m.apply({ t: "tempo", code: "h", v: 90, pct: 90, wait: 0 });
  let p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [90, false, null]);
  for (const bad of [null, { t: "fee", code: "h", v: 150 }, { t: "tempo", v: 150 }, { t: "tempo", code: 7, v: 150 }]) m.apply(bad);
  // a refusal with no square (v null) keeps the slider where it was
  m.apply({ t: "tempo", code: "h", v: null, pct: null, wait: 0, refused: "refused.tempoOwner" });
  p = m.panel("lobby", s, DEFAULTS);
  assert.deepEqual([p.v, p.locked, p.note], [90, false, { key: "refused.tempoOwner", args: { n: 0 } }]);
});

test("refresh asks the relay once per owned maze; save sends the value", () => {
  setLang("en");
  const log = [], d = fakeDom(), state = mineH();
  const w = new TempoWiring({ state, doc: d.doc, net: () => fakeNet(log), nums: DEFAULTS });
  const host = d.slot();
  w.mount("lobby", host); w.refresh(); w.refresh();
  assert.deepEqual(log, [["h", undefined]]);
  const el = host.children[0];
  assert.equal(el.hidden, false);
  assert.equal(el.label.textContent, "Maze tempo");
  assert.deepEqual([el.input.min, el.input.max, el.input.step, el.input.value, el.input.disabled],
                   ["80", "150", "5", "100", false]);
  assert.equal(el.val.textContent, "100%");
  assert.equal(w.save("lobby", 130), true);
  assert.deepEqual(log.at(-1), ["h", 130]);
  // dragging shows the value before SET; SET sends what the slider holds
  el.input.value = "145"; el.on.input({ target: el.input });
  assert.equal(el.val.textContent, "145%");
  el.click(el.save);
  assert.deepEqual(log.at(-1), ["h", 145]);
  w.onMsg({ t: "tempo", code: "h", v: 145, pct: 145, wait: 20 });
  assert.deepEqual([el.input.value, el.input.disabled, el.save.disabled], ["145", true, true]);
  assert.equal(el.val.textContent, "145%");
  assert.equal(el.note.textContent, "Tempo will be 145%.");
  w.onMsg({ t: "tempo", code: "h", v: 145, pct: 145, wait: 7, refused: "refused.tempoWait", n: 7 });
  assert.equal(el.note.textContent, "Try again in 7 s.");
});

test("the slider unlocks by itself: one read when the wait is over", () => {
  const log = [], timers = [], d = fakeDom(), state = mineH();
  const w = new TempoWiring({ state, doc: d.doc, net: () => fakeNet(log), nums: DEFAULTS,
                              after: (ms, f) => { timers.push([ms, f]); } });
  const host = d.slot();
  w.mount("lobby", host);
  w.onMsg({ t: "tempo", code: "h", v: 120, pct: 120, wait: 20 });
  assert.deepEqual(timers.map((x) => x[0]), [20000]);
  log.length = 0;
  timers[0][1]();
  assert.deepEqual(log, [["h", undefined]]);
  w.onMsg({ t: "tempo", code: "h", v: 120, pct: 120, wait: 0 });
  assert.equal(timers.length, 1, "no wait: no timer");
  assert.equal(host.children[0].input.disabled, false);
});

test("nowhere to save and no net: false, nothing sent; a lost maze is asked again when it is mine again", () => {
  const log = [], d = fakeDom(), state = stateOf({});
  let net = null;
  const w = new TempoWiring({ state, doc: d.doc, net: () => net, nums: DEFAULTS });
  const host = d.slot();
  w.mount("lobby", host);
  assert.equal(host.children[0].hidden, true);
  assert.equal(w.save("lobby", 120), false);
  state.homeCode = "h"; state.mine.add("h");
  w.refresh();
  assert.equal(w.save("lobby", 120), false, "no net");
  net = fakeNet(log);
  w.refresh();
  assert.deepEqual(log, [["h", undefined]], "asked once the net is there");
  state.mine.delete("h"); w.refresh();
  state.mine.add("h"); w.refresh();
  assert.deepEqual(log, [["h", undefined], ["h", undefined]]);
});

test("the lobby line and the signal router carry tempo", () => {
  const F = fakeWS(), got = [];
  const p = openPresence({ url: "ws://x/room", id: "c", WebSocket: F.WS, onMsg: (m) => got.push(m), retryMs: 0 });
  F.up(F.all[0]);
  assert.equal(p.tempo("h", 120), true);
  assert.deepEqual(F.all[0].sent.at(-1), { t: "tempo", code: "h", v: 120 });
  assert.equal(p.tempo("h"), true);
  assert.deepEqual(F.all[0].sent.at(-1), { t: "tempo", code: "h" });
  F.rx(F.all[0], { t: "tempo", code: "h", v: 120, pct: 120, wait: 20 });
  assert.deepEqual(got.at(-1), { t: "tempo", code: "h", v: 120, pct: 120, wait: 20 });
  p.close();
  const seen = [];
  const r = new SignalRouter({ state: mineH(), alertBar: {}, portal: {}, lobby: null, openPresence(){},
                               econ: { tempo: (m) => seen.push(m.v) } });
  r.onSignal({ t: "tempo", code: "h", v: 120 });
  assert.deepEqual(seen, [120]);
  new SignalRouter({ state: mineH(), alertBar: {}, portal: {}, lobby: null, openPresence(){} })
    .onSignal({ t: "tempo", code: "h", v: 120 });   // no econ: nothing thrown
});

test("every tempo key exists in en and bg", () => {
  const KEYS = ["tempo.label", "tempo.save", "tempo.saved", "tempo.wait", "refused.tempoOwner",
                "refused.tempoWait", "refused.tempoValue"];
  for (const lang of ["en", "bg"]) {
    setLang(lang);
    for (const k of KEYS) assert.notEqual(t(k, { pct: 1, n: 1 }), k, lang + " " + k);
  }
  setLang("en");
  assert.equal(t("tempo.saved", { pct: 120 }), "Tempo will be 120%.");
  assert.equal(t("tempo.wait", { n: 9 }), "Next change in 9 s.");
});

test("index.html has tpl-tempo and the three slots; no markup in src/app/tempo", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<template id="tpl-tempo">/); assert.equal(html.split('data-slot="tempo"').length - 1, 2);
  assert.match(html, /id="hudTempo"/);
  assert.match(html, /type="range"[^>]*data-tempo-input/);
  for (const f of ["model", "view", "wiring"]) {
    const src = readFileSync(new URL("../src/app/tempo/" + f + ".js", import.meta.url), "utf8")
      .replace(/^\s*\/\/.*$/gm, "");   // the code, not its comments
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|createElement|<\w+[ >]/, f);
  }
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
    attrs, hidden: false, disabled: false, textContent: "", value: "", children: [], parent: null, on: {},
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
    const el = node({ "data-tempo": "" });
    el.label = node({ "data-t": "tempo.label" });
    el.input = node({ "data-tempo-input": "" });
    el.val = node({ "data-tempo-val": "" });
    el.save = node({ "data-tempo-x": "save", "data-t": "tempo.save" });
    el.note = node({ "data-tempo-note": "" });
    el.append(el.label, el.input, el.val, el.save, el.note);
    el.click = (target) => el.on.click({ target });
    return el;
  };
  const doc = { getElementById: (id) => {
    assert.equal(id, "tpl-tempo");
    return { content: { firstElementChild: { cloneNode: make } } };
  } };
  return { doc, slot: () => node() };
}
