// test-b0/command-commanding.test.mjs — owner 2026-12-08: the COMMAND panel
// has a clear "Commanding: maze N" line; N is the maze's world-map number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { commandingNo } from "../src/app/command/commanding.js";
import { mazeNo } from "../src/app/worldmap/number.js";
import { createCommandPanel } from "../src/adapters/hud-dom/command-panel.js";
import en from "../src/lang/en.js";

const MAP = { t: "map", squares: [
  { x: 0, y: 0, whose: "mine", code: "MAZE-AAAA" },
  { x: 1, y: 0, whose: "mine", code: "MAZE-BBBB" },
  { x: 2, y: 0, whose: "empty" }] };

test("the number is the viewed maze's world-map number", () => {
  assert.equal(commandingNo("MAZE-AAAA", MAP), 1);
  assert.equal(commandingNo("MAZE-BBBB", MAP), mazeNo({ x: 1, y: 0 }));
});

test("no maze, an unknown code, no map: no number", () => {
  for (const [c, m] of [[null, MAP], ["", MAP], ["MAZE-ZZZZ", MAP], ["MAZE-AAAA", null], ["MAZE-AAAA", {}]])
    assert.equal(commandingNo(c, m), null);
});

test("the text is in the language file", () => {
  assert.match(en["cmd.commanding"], /\{n\}/);
});

function fakeEl(extra = {}){
  return { dataset: {}, style: {}, hidden: false, className: "", textContent: "",
    classList: { toggle(){} }, addEventListener(){}, removeEventListener(){},
    toggleAttribute(){}, querySelectorAll: () => [], querySelector: () => null, remove(){}, ...extra };
}
function dom(){
  const title = fakeEl();
  const plan = fakeEl({ getContext: () => ({}), parentNode: fakeEl() });
  const panel = fakeEl({ querySelector: (s) => (s === ".cmdp-title" ? title : plan) });
  const TPL = { cmdBtnTpl: fakeEl(), cmdPanelTpl: panel };
  const doc = { getElementById: (id) => ({ content: { firstElementChild: { cloneNode: () => TPL[id] } } }),
                defaultView: { devicePixelRatio: 1, getComputedStyle: () => ({ color: "" }) } };
  return { root: { ownerDocument: doc, append(){} }, title };
}
const COL = { ghost: () => "#fff", hero: () => "#fff", ours: "#0f0", foreign: "#f00", wall: "#00f", ink: "#000" };

test("panel.title(n) shows the line; no number hides it", () => {
  const d = dom();
  const p = createCommandPanel({ root: d.root, col: COL, sz: {} });
  assert.equal(d.title.hidden, true, "hidden until a number comes");
  p.title(7);
  assert.equal(d.title.hidden, false);
  assert.match(d.title.textContent, /7/);
  p.title(null);
  assert.equal(d.title.hidden, true);
});
