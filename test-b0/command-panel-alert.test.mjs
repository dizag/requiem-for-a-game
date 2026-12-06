// command-panel-alert.test.mjs — remote-command Task 6: the ALERT button at
// the top of the COMMAND panel: [data-x="jump"] calls o.onJump(); data-off
// while o.hasAlert() is false; refresh() repaints it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCommandPanel } from "../src/adapters/hud-dom/command-panel.js";

function fakeEl(extra = {}){
  const on = {}, attrs = new Set();
  return { dataset: {}, style: {}, hidden: false, className: "", textContent: "",
    classList: { toggle(){} },
    addEventListener(t, f){ (on[t] ||= []).push(f); }, removeEventListener(){},
    fire(t, e = {}){ for (const f of on[t] || []) f(e); },
    toggleAttribute(n, f){ if (f) attrs.add(n); else attrs.delete(n); return !!f; },
    hasAttribute: (n) => attrs.has(n),
    querySelectorAll: () => [], querySelector: () => null, remove(){}, ...extra };
}
function dom(){
  const jump = fakeEl(); jump.dataset.x = "jump"; jump.closest = () => jump;
  const plan = fakeEl({ getContext: () => ({}), parentNode: fakeEl({ clientWidth: 0, clientHeight: 0 }) });
  const panel = fakeEl({ querySelectorAll: (s) => (s === "button" ? [jump] : []), querySelector: () => plan, contains: () => true });
  const btn = fakeEl(); btn.dataset.t = "cmd.button";
  const TPL = { cmdBtnTpl: btn, cmdPanelTpl: panel };
  const doc = { getElementById: (id) => ({ content: { firstElementChild: { cloneNode: () => TPL[id] } } }),
                defaultView: { devicePixelRatio: 1, getComputedStyle: () => ({ color: "" }) } };
  return { root: { ownerDocument: doc, append(){} }, panel, jump };
}
const COL = { ghost: () => "#fff", hero: () => "#fff", ours: "#0f0", foreign: "#f00", wall: "#00f", ink: "#000" };

test("jump: click calls onJump and sends no order", () => {
  const d = dom(); let n = 0;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, onJump: () => { n++; }, hasAlert: () => true });
  const sent = []; p.onIntent((i) => sent.push(i));
  d.panel.fire("click", { target: d.jump });
  assert.equal(n, 1); assert.deepEqual(sent, []);
});
test("jump: data-off follows hasAlert(), on build and on refresh()", () => {
  const d = dom(); let has = false;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, onJump(){}, hasAlert: () => has });
  assert.equal(d.jump.hasAttribute("data-off"), true);
  has = true; p.refresh();
  assert.equal(d.jump.hasAttribute("data-off"), false);
});
