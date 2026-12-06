// keys-alert.test.mjs — remote-command Task 6: the F key (src/config/keys.js
// alertJump) calls opts.onAlertJump directly; no intent reaches the loop.
import test from "node:test";
import assert from "node:assert/strict";
import { createKeys } from "../src/adapters/input-keys/keys.js";
import { KEYS as CFG } from "../src/config/keys.js";

function fakeWin(){
  const ls = {};
  return { addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f){ ls[k] = (ls[k] || []).filter((x) => x !== f); },
           fire(k, e){ for (const f of ls[k] || []) f(e); } };
}
const ev = (key, extra = {}) => ({ key, repeat: false, target: { tagName: "BODY" }, preventDefault(){}, ...extra });

test("config: alertJump defaults to f", () => assert.equal(CFG.alertJump, "f"));
test("F calls onAlertJump once and sends no intent; F and f both", () => {
  const w = fakeWin(), intents = []; let n = 0;
  const k = createKeys(w, { onAlertJump: () => { n++; } });
  k.onIntent((i) => intents.push(i));
  w.fire("keydown", ev("f")); w.fire("keydown", ev("F"));
  assert.equal(n, 2); assert.deepEqual(intents, []);
});
test("F in a text field, held down, or while disabled: nothing", () => {
  const w = fakeWin(); let n = 0, on = true;
  const k = createKeys(w, { onAlertJump: () => { n++; }, enabled: () => on });
  k.onIntent(() => {});
  w.fire("keydown", ev("f", { target: { tagName: "INPUT" } }));
  w.fire("keydown", ev("f", { target: { tagName: "TEXTAREA" } }));
  w.fire("keydown", ev("f", { target: { tagName: "DIV", isContentEditable: true } }));
  w.fire("keydown", ev("f", { repeat: true }));
  on = false; w.fire("keydown", ev("f"));
  assert.equal(n, 0);
});
test("no onAlertJump given: F does nothing and does not throw", () => {
  const w = fakeWin(); createKeys(w, {}).onIntent(() => {});
  w.fire("keydown", ev("f"));
});
