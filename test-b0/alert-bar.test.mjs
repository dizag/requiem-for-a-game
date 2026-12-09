// alert-bar.test.mjs — remote-command Task 6: the alert bar's buttons
// (MAP, ALERT, WATCH; no DEFEND). A fake document just big enough for
// createAlertBar: the bar is cloned from <template id="alertBarTpl">.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertBar } from "../src/adapters/hud-dom/hud.js";

function fakeBtn(x){
  const on = {}, attrs = new Set();
  return {
    dataset: { x, t: "siege." + x }, textContent: "",
    addEventListener(t, f){ (on[t] ||= []).push(f); },
    click(){ for (const f of on.click || []) f({}); },
    toggleAttribute(n, force){ if (force) attrs.add(n); else attrs.delete(n); return !!force; },
    hasAttribute: (n) => attrs.has(n),
  };
}
function fakeDoc(){
  const btns = ["map", "jump", "watch"].map(fakeBtn);
  const text = { textContent: "" };
  const bar = {
    hidden: true, dataset: {}, remove(){},
    querySelector: (s) => (s === "[data-alert-text]" ? text : null),
    querySelectorAll: (s) => (s === "[data-t]" ? btns : s === "button[data-x]" ? btns : []),
  };
  const win = { addEventListener(){}, removeEventListener(){} };
  const doc = { defaultView: win, body: { appendChild(){} },
    getElementById: () => ({ content: { firstElementChild: { cloneNode: () => bar } } }) };
  return { doc, bar, text, by: Object.fromEntries(btns.map((b) => [b.dataset.x, b])) };
}

test("the bar has MAP, ALERT (jump) and WATCH, and no DEFEND", () => {
  const d = fakeDoc();
  createAlertBar(d.doc, { onMap(){}, onWatch(){}, onJump(){}, hasAlert: () => true });
  assert.deepEqual(Object.keys(d.by).sort(), ["jump", "map", "watch"]);
  assert.equal(d.by.defend, undefined);
  assert.equal(d.by.map.textContent, "MAP");
  assert.equal(d.by.jump.textContent, "ALERT (F)");
});
test("MAP calls onMap(code); the alert stays shown", () => {
  const d = fakeDoc(), got = [];
  const b = createAlertBar(d.doc, { onMap: (c) => got.push(c), onWatch(){}, onJump(){}, hasAlert: () => true });
  b.show("MAZE-AAAA", 2);
  d.by.map.click();
  assert.deepEqual(got, ["MAZE-AAAA"]);
  assert.equal(b.isShown(), true);
});
test("WATCH calls onWatch(code) and hides the bar; ALERT calls onJump()", () => {
  const d = fakeDoc(), got = [];
  const b = createAlertBar(d.doc, { onMap(){}, onWatch: (c) => got.push("w" + c), onJump: () => got.push("j"), hasAlert: () => true });
  b.show("MAZE-AAAA", 1);
  d.by.jump.click();
  d.by.watch.click();
  assert.deepEqual(got, ["j", "wMAZE-AAAA"]);
  assert.equal(b.isShown(), false);
});
test("ALERT has data-off while hasAlert() is false; refresh() follows it", () => {
  const d = fakeDoc();
  let has = false;
  const b = createAlertBar(d.doc, { onMap(){}, onWatch(){}, onJump(){}, hasAlert: () => has });
  assert.equal(d.by.jump.hasAttribute("data-off"), true);
  has = true; b.refresh();
  assert.equal(d.by.jump.hasAttribute("data-off"), false);
  has = false; b.show("MAZE-AAAA", 0);
  assert.equal(d.by.jump.hasAttribute("data-off"), true);
});

test("a new alert beeps once through onBeep (the sound port), the same one again does not", () => {
  const d = fakeDoc(), got = [];
  const b = createAlertBar(d.doc, { onMap(){}, onWatch(){}, onJump(){}, hasAlert: () => true, onBeep: () => got.push(1) });
  b.show("MAZE-AAAA", 1);
  b.show("MAZE-AAAA", 2);
  assert.equal(got.length, 1);
  b.show("MAZE-BBBB", 1);
  assert.equal(got.length, 2);
  createAlertBar(fakeDoc().doc, { onMap(){}, onWatch(){}, onJump(){}, hasAlert: () => true }).show("MAZE-AAAA", 1);   // no onBeep: silent
});
