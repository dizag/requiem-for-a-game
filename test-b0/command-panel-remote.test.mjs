// command-panel-remote.test.mjs — remote-command Task 5: the COMMAND
// panel's faces (moved out of command-panel.test.mjs, 300-line rule):
// reset, openWhenOwned, onClose. Owner 2026-12-09: no COMMAND button and no
// CLOSE (always open). A DOM just big enough for createCommandPanel, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCommandPanel } from "../src/adapters/hud-dom/command-panel.js";

// a DOM just big enough for createCommandPanel: the panel with one ghost button, the plan canvas (no layout: 0 px wide)
function fakeEl(extra = {}){
  const on = {};
  return {
    dataset: {}, style: {}, hidden: false, className: "", textContent: "",
    classList: { toggle(){} },
    addEventListener(t, f){ (on[t] ||= []).push(f); }, removeEventListener(){},
    fire(t, e = {}){ for (const f of on[t] || []) f(e); },
    querySelectorAll: () => [], querySelector: () => null, remove(){},
    ...extra,
  };
}
function fakePanelDom(){
  const dot = fakeEl(), gn = fakeEl();
  const ghost = fakeEl({ querySelector: (s) => (s === ".cmdp-dot" ? dot : gn) });
  ghost.dataset.ghost = "0";
  ghost.closest = () => ghost;
  const plan = fakeEl({ getContext: () => ({}), parentNode: fakeEl({ clientWidth: 0, clientHeight: 0 }) });
  const QA = { "button": [ghost], "button[data-ghost]": [ghost] };
  const panel = fakeEl({ querySelectorAll: (s) => QA[s] || [], querySelector: (s) => (s === ".cmdp-items" || s === ".cmdp-msg" ? null : plan), contains: () => true });
  const TPL = { cmdPanelTpl: panel };
  const doc = { getElementById: (id) => ({ content: { firstElementChild: { cloneNode: () => TPL[id] } } }),
                defaultView: { devicePixelRatio: 1, getComputedStyle: () => ({ color: "" }) } };
  const root = { ownerDocument: doc, append(){} };
  return { root, panel, ghost };
}
const COL = { ghost: () => "#fff", hero: () => "#fff", ours: "#0f0", foreign: "#f00", wall: "#00f", ink: "#000" };
const ownedView = () => ({ mode: "owned", me: 0, conquest: { ownerSeat: 0 }, ghosts: [{ ci: 0 }], plugins: {}, tick: 1 });
const foreignView = () => ({ mode: "conquest", state: "play", me: 1, conquest: { ownerSeat: 0, conquered: false },
                             ghosts: [{ ci: 0 }], plugins: {}, tick: 1 });
const CMD = { cmd: true };

const openOn = (p, v = ownedView()) => { p.openWhenOwned(); p.update(v, CMD); };

test("no button: the panel is the only thing in the root", () => {
  const d = fakePanelDom(), put = [];
  d.root.append = (...k) => put.push(...k);
  createCommandPanel({ root: d.root, col: COL, sz: {} });
  assert.deepEqual(put, [d.panel]);
});
test("reset() closes the panel and forgets the group (a fresh one is every living ghost)", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  openOn(p);
  assert.equal(p.isOpen(), true);
  assert.equal(d.panel.dataset.sel, "0", "the group is all living ghosts on open");
  d.panel.fire("click", { target: d.ghost });
  assert.equal(d.panel.dataset.sel, "", "pressing a ghost takes it out");
  p.reset();
  assert.equal(p.isOpen(), false);
  assert.equal(d.panel.hidden, true);
  openOn(p);
  assert.equal(p.isOpen(), true);
  assert.equal(d.panel.dataset.sel, "0", "the group before reset is gone: all living again");
});
test("openWhenOwned(): opens on the first owned frame, not before", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  p.reset(); p.openWhenOwned();
  assert.equal(p.isOpen(), false);
  p.update(foreignView(), CMD);
  assert.equal(p.isOpen(), false);
  p.update(ownedView(), CMD);
  assert.equal(p.isOpen(), true);
  assert.equal(d.panel.hidden, false);
});
test("an open panel that a not-owned frame shuts says onClose(false); reset does not", () => {
  const d = fakePanelDom();
  let closed = 0;
  let by = null;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, onClose: (u) => { closed++; by = u; } });
  p.update(foreignView(), CMD);
  assert.equal(closed, 0, "closed already: nothing to say");
  openOn(p);
  assert.equal(p.isOpen(), true);
  p.update(foreignView(), CMD);
  assert.equal(p.isOpen(), false);
  assert.equal(closed, 1);
  assert.equal(by, false, "a frame's close");
  p.reset();
  assert.equal(closed, 1, "reset is no close to report");
});
test("every open starts a fresh group: all living ghosts again", () => {
  const d = fakePanelDom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  openOn(p);
  d.panel.fire("click", { target: d.ghost });
  assert.equal(d.panel.dataset.sel, "", "ghost taken out");
  p.update(foreignView(), CMD);
  assert.equal(p.isOpen(), false);
  openOn(p);
  assert.equal(p.isOpen(), true);
  assert.equal(d.panel.dataset.sel, "0", "all living selected again");
});
