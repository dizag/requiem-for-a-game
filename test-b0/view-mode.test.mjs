// view-mode.test.mjs — desktop mode Task 7: the view switch (model, controller,
// toggle view) and its wiring helpers: the canvas surface, the DPR-scaled desktop
// numbers, the event-log dock, the hotkey calls (C only with a shown COMMAND
// button), the Esc closers' order, Esc's preventDefault, EXIT by view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMapPin } from "../src/app/view-mode/map-pin.js";
import { ViewModel } from "../src/app/view-mode/model.js";
import { isDesktopBrowser } from "../src/app/view-mode/browser-kind.js";
import { createViewMode, byView } from "../src/app/view-mode/controller.js";
import { createViewToggle } from "../src/app/view-mode/view.js";
import { createSurface } from "../src/app/view-mode/surface.js";
import { scaledDesk } from "../src/app/view-mode/desk-scale.js";
import { createDock } from "../src/app/view-mode/dock.js";
import { hotkeyCalls, escClosers } from "../src/app/view-mode/desktop-calls.js";
import { escChain } from "../src/app/view-mode/esc-chain.js";
import { createKeys } from "../src/adapters/input-keys/keys.js";
import { createDesktopKeys } from "../src/adapters/input-keys/keys-desktop.js";

const memStore = (init = {}) => {
  const m = { ...init };
  return { m, getItem: (k) => (Object.hasOwn(m, k) ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
};
function fakeWin(){
  const ls = {};
  return { addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f){ ls[k] = (ls[k] || []).filter((g) => g !== f); },
           fire(k, e){ for (const f of ls[k] || []) f(e); }, count: (k) => (ls[k] || []).length };
}
const ev = (key, extra) => { const e = { key, repeat: false, target: { tagName: "BODY" }, prevented: 0, preventDefault(){ e.prevented++; }, ...extra }; return e; };
const fakeRender = () => ({ modes: [], setCamera(m){ this.modes.push(m); } });

// ---- the model ----
test("a phone browser with a stored desktop -> mobile, no toggle", () => {
  const vm = new ViewModel({ desktopBrowser: false, store: memStore({ "pac.view": "desktop" }) });
  assert.equal(vm.view(), "mobile");
  assert.equal(vm.canToggle(), false);
  assert.equal(vm.toggle(), "mobile");
  assert.equal(vm.view(), "mobile");
});
test("a computer browser and nothing stored -> mobile", () => {
  assert.equal(new ViewModel({ desktopBrowser: true, store: memStore() }).view(), "mobile");
});
test("toggle -> desktop, saved as pac.view", () => {
  const s = memStore();
  const vm = new ViewModel({ desktopBrowser: true, store: s });
  assert.equal(vm.toggle(), "desktop");
  assert.equal(s.m["pac.view"], "desktop");
  assert.equal(vm.toggle(), "mobile");
  assert.equal(s.m["pac.view"], "mobile");
});
test("a computer browser with a stored desktop -> desktop", () => {
  const vm = new ViewModel({ desktopBrowser: true, store: memStore({ "pac.view": "desktop" }) });
  assert.equal(vm.view(), "desktop");
  assert.equal(vm.canToggle(), true);
});
test("a store that throws reads as mobile and toggles in memory", () => {
  const bad = { getItem(){ throw new Error("blocked"); }, setItem(){ throw new Error("blocked"); } };
  const vm = new ViewModel({ desktopBrowser: true, store: bad });
  assert.equal(vm.view(), "mobile");
  assert.equal(vm.toggle(), "desktop");
});

// ---- the controller ----
function rig({ stored = "desktop" } = {}){
  const win = fakeWin(), body = { dataset: {} }, render = fakeRender();
  const disposed = { mobile: 0, desktop: 0 }, built = { mobile: 0, desktop: 0 };
  const track = (name, inputs) => { built[name]++; return inputs.map((i) => ({ ...i, dispose(){ disposed[name]++; i.dispose(); } })); };
  const sets = {
    mobile: () => track("mobile", [createKeys(win, {})]),
    desktop: () => track("desktop", [createDesktopKeys(win, { warn(){} })]),
  };
  const model = new ViewModel({ desktopBrowser: true, store: memStore(stored ? { "pac.view": stored } : {}) });
  const vm = createViewMode({ model, body, sets, render });
  return { win, body, render, disposed, built, vm };
}
test("toggling twice disposes each old set once; one ArrowUp gives one dir", () => {
  const { win, disposed, built, vm } = rig();
  const got = [];
  for (const i of vm.inputs()) i.onIntent((it) => got.push(it));   // the loop subscribes once
  assert.equal(vm.toggle(), "mobile");
  assert.equal(vm.toggle(), "desktop");
  assert.deepEqual(built, { mobile: 1, desktop: 2 });
  assert.deepEqual(disposed, { mobile: 1, desktop: 1 });
  assert.equal(win.count("keydown"), 1);
  win.fire("keydown", ev("ArrowUp"));
  assert.deepEqual(got, [{ k: "dir", d: 0 }]);
});
test("the mobile set gets the loop's handler after a switch too", () => {
  const { win, vm } = rig();
  const got = [];
  for (const i of vm.inputs()) i.onIntent((it) => got.push(it));
  vm.toggle();
  win.fire("keydown", ev("ArrowLeft"));
  assert.deepEqual(got, [{ k: "turn", s: -1 }]);
});
test("body.dataset.view and the camera follow the view", () => {
  const { body, render, vm } = rig();
  assert.equal(body.dataset.view, "desktop");
  assert.equal(render.modes.at(-1), "fixed-north");
  vm.toggle();
  assert.equal(body.dataset.view, "mobile");
  assert.equal(render.modes.at(-1), "follow-rotate");
});
test("the browser decides: userAgentData.mobile first, else the user-agent words", () => {
  assert.equal(isDesktopBrowser({ userAgentData: { mobile: false }, userAgent: "iPhone" }), true);
  assert.equal(isDesktopBrowser({ userAgentData: { mobile: true }, userAgent: "Macintosh" }), false);
  assert.equal(isDesktopBrowser({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15" }), true);
  assert.equal(isDesktopBrowser({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148" }), false);
  assert.equal(isDesktopBrowser({ userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari/537.36" }), false);
  assert.equal(isDesktopBrowser(undefined), false);
});
test("parts switch with the view; the view paints the state", () => {
  const calls = [], paints = [];
  const part = { mobile: () => calls.push("m"), desktop: () => calls.push("d") };
  const model = new ViewModel({ desktopBrowser: true, store: memStore() });
  const vm = createViewMode({ model, body: { dataset: {} }, sets: { mobile: () => [], desktop: () => [] },
    render: fakeRender(), parts: [part], view: { paint: (s) => paints.push(s) } });
  vm.toggle();
  assert.deepEqual(calls, ["m", "d"]);
  assert.deepEqual(paints.at(-1), { view: "desktop", canToggle: true });
});
test("byView picks the row of the current view (EXIT: desktop asks, mobile leaves)", () => {
  const did = [];
  let view = "mobile";
  const exitClick = byView(() => view, { mobile: () => did.push("exitRoom"), desktop: () => did.push("ask") });
  exitClick(); view = "desktop"; exitClick();
  assert.deepEqual(did, ["exitRoom", "ask"]);
});

// ---- the toggle view ----
function fakeEl(attrs = {}){
  return { hidden: false, textContent: "", dataset: {}, attrs, closest(sel){ return sel === "[data-view-toggle]" && "viewToggle" in attrs ? this : null; } };
}
function fakeDoc(els){
  const w = fakeWin();
  return { ...w, getElementById: (id) => els[id] || null,
    querySelectorAll: (sel) => (sel === "[data-view-toggle]" ? Object.values(els).filter((e) => "viewToggle" in e.attrs) : []) };
}
test("the toggle shows the other view's label, hides in a phone's browser; hints become data-hotkey", () => {
  const els = { viewToggle: fakeEl({ viewToggle: "" }), mapBtn: fakeEl() };
  const doc = fakeDoc(els);
  let toggles = 0;
  const t = (k) => "<" + k + ">";
  const jump = fakeEl();
  els.siegeAlert = { ...fakeEl(), querySelector: (sel) => (sel === '[data-x="jump"]' ? jump : null) };
  const v = createViewToggle(doc, { t, onToggle: () => toggles++, hints: [["mapBtn", "hint.map"], ["gone", "hint.log"],
    ["siegeAlert", "hint.jump", '[data-x="jump"]'], ["siegeAlert", "hint.exit", "[nothing]"]] });
  assert.equal(els.mapBtn.dataset.hotkey, "<hint.map>");
  assert.equal(jump.dataset.hotkey, "<hint.jump>");
  assert.equal(els.siegeAlert.dataset.hotkey, undefined);
  v.paint({ view: "mobile", canToggle: true });
  assert.equal(els.viewToggle.textContent, "<view.desktop>");
  assert.equal(els.viewToggle.hidden, false);
  v.paint({ view: "desktop", canToggle: true });
  assert.equal(els.viewToggle.textContent, "<view.mobile>");
  v.paint({ view: "mobile", canToggle: false });
  assert.equal(els.viewToggle.hidden, true);
  doc.fire("click", { target: els.viewToggle });
  doc.fire("click", { target: els.mapBtn });
  assert.equal(toggles, 1);
});

test("the icon switch (data-view-icon) keeps its picture: the label goes to the tooltip", () => {
  const icon = { ...fakeEl({ viewToggle: "" }), dataset: { viewIcon: "" }, textContent: "<svg>", set: {},
                 setAttribute(k, v){ this.set[k] = v; } };
  const v = createViewToggle(fakeDoc({ viewBtn: icon }), { t: (k) => "<" + k + ">", onToggle: () => {} });
  v.paint({ view: "mobile", canToggle: true });
  assert.equal(icon.textContent, "<svg>");
  assert.equal(icon.title, "<view.desktop>");
  assert.equal(icon.set["aria-label"], "<view.desktop>");
  v.paint({ view: "desktop", canToggle: true });
  assert.equal(icon.title, "<view.mobile>");
});

test("desktop view: the world map stays open and its MAP button hides; mobile brings the button back", () => {
  let opens = 0;
  const button = { hidden: false };
  const pin = createMapPin({ map: { open: () => opens++ }, button });
  assert.equal(pin.pinned(), false);
  pin.desktop();
  assert.equal(button.hidden, true);
  assert.equal(opens, 1);
  assert.equal(pin.pinned(), true);
  pin.mobile();
  assert.equal(button.hidden, false);
  assert.equal(pin.pinned(), false);
});

// ---- the canvas surface ----
test("desktop: the backing store is the box x DPR; mobile: back to 460x640", () => {
  const canvas = { width: 460, height: 640 };
  let watched = null, stops = 0;
  const observe = (el, f) => { watched = f; return () => { stops++; watched = null; }; };
  const s = createSurface({ canvas, box: {}, observe, dpr: () => 2 });
  s.desktop();
  watched({ width: 800, height: 600 });
  assert.deepEqual([canvas.width, canvas.height], [1600, 1200]);
  s.mobile();
  assert.deepEqual([canvas.width, canvas.height], [460, 640]);
  assert.equal(stops, 1);
  assert.equal(watched, null);
});

// ---- the DPR scale of the desktop numbers ----
test("cellMin / cellMax scale by the live DPR; edgeCells (squares) does not", () => {
  let dpr = 2;
  const d = scaledDesk({ cellMin: 12, cellMax: 32, edgeCells: 4 }, () => dpr);
  assert.deepEqual([d.cellMin, d.cellMax, d.edgeCells, d.uiScale], [24, 64, 4, 2]);
  dpr = 1.5;
  assert.deepEqual([d.cellMin, d.cellMax, d.edgeCells, d.uiScale], [18, 48, 4, 1.5]);
  dpr = undefined;
  assert.deepEqual([d.cellMin, d.cellMax, d.uiScale], [12, 32, 1]);
});

// ---- the event-log dock ----
function fakeParent(name){
  const kids = [];
  const p = { name, kids,
    insertBefore(n, before){
      if (n.parentNode){ const k = n.parentNode.kids; k.splice(k.indexOf(n), 1); }
      const i = before ? kids.indexOf(before) : -1;
      if (i < 0) kids.push(n); else kids.splice(i, 0, n);
      n.parentNode = p;
    } };
  return p;
}
const sib = (n) => { const k = n.parentNode.kids; return k[k.indexOf(n) + 1] || null; };
test("the log moves into the side column in desktop and back home in mobile", () => {
  const box = fakeParent("box"), wrap = fakeParent("wrap");
  const log = { name: "log" }, btn = { name: "btn" }, after = { name: "btns" }, cmd = { name: "cmd" };
  box.insertBefore(log, null); box.insertBefore(btn, null);
  wrap.insertBefore(cmd, null); wrap.insertBefore(after, null);
  Object.defineProperty(log, "nextSibling", { get: () => sib(log) });
  const dock = createDock(log, { parent: wrap, before: after });
  dock.desktop();
  assert.deepEqual(wrap.kids.map((n) => n.name), ["cmd", "log", "btns"]);
  dock.mobile();
  assert.deepEqual(box.kids.map((n) => n.name), ["log", "btn"]);
  assert.deepEqual(wrap.kids.map((n) => n.name), ["cmd", "btns"]);
});

// ---- the hotkeys' calls ----
test("C clicks COMMAND only while its button is shown (the command right)", () => {
  const clicks = [];
  const el = (id, hidden) => ({ hidden, click: () => clicks.push(id) });
  const els = { mapBtn: el("map", false), cmdBtn: el("cmd", true), eventLogBtn: el("log", false) };
  const calls = hotkeyCalls((id) => els[id] || null, () => clicks.push("esc"));
  calls.onCommand();
  assert.deepEqual(clicks, []);
  els.cmdBtn.hidden = false;
  calls.onCommand(); calls.onMap(); calls.onLog(); calls.onEscape();
  assert.deepEqual(clicks, ["cmd", "map", "log", "esc"]);
  const none = hotkeyCalls(() => null, () => {});
  none.onCommand(); none.onMap(); none.onLog();   // no button: nothing, no throw
});
test("Esc closes in order: exit dialog, shop, portal, mission, COMMAND, world map, then asks", () => {
  const order = ["exit", "shop", "portal", "mission", "command", "map"];
  const parts = {}, closed = [];
  for (const k of order) parts[k] = { open: true, isOpen(){ return this.open; }, close(){ this.open = false; closed.push(k); } };
  let asks = 0;
  const esc = escChain(escClosers(parts), () => asks++);
  for (let i = 0; i < order.length; i++) esc();
  assert.deepEqual(closed, order);
  assert.equal(asks, 0);
  esc();
  assert.equal(asks, 1);
});
test("a handled Esc keydown calls preventDefault (desktop keys)", () => {
  const w = fakeWin();
  let escs = 0;
  const keys = createDesktopKeys(w, { onEscape: () => escs++, warn(){} });
  keys.onIntent(() => {});
  const e = ev("Escape");
  w.fire("keydown", e);
  assert.equal(escs, 1);
  assert.equal(e.prevented, 1);
});
