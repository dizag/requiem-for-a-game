// keys-alert.test.mjs — remote-command Task 6: the F key (src/config/keys.js
// alertJump) calls opts.onAlertJump directly; no intent reaches the loop.
import test from "node:test";
import assert from "node:assert/strict";
import { createKeys } from "../src/adapters/input-keys/keys.js";
import { KEYS as CFG, resolveAlertKey, DESKTOP_TAKEN } from "../src/config/keys.js";
import { DESKTOP, DEFAULTS } from "../src/config/numbers.js";
import { checkDesktop } from "../src/config/desktop.js";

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

test("Ctrl/Cmd/Alt + F: no jump, no preventDefault (browser Find stays)", () => {
  const w = fakeWin(); let n = 0, pd = 0;
  createKeys(w, { onAlertJump: () => { n++; } }).onIntent(() => {});
  for (const m of ["ctrlKey", "metaKey", "altKey"])
    w.fire("keydown", ev("f", { [m]: true, preventDefault(){ pd++; } }));
  assert.equal(n, 0); assert.equal(pd, 0);
});
test("resolveAlertKey: a taken key falls back to f with one warn naming it", () => {
  const warns = [];
  assert.equal(resolveAlertKey("A", ["a", "d"], (m) => warns.push(m)), "f");
  assert.equal(warns.length, 1); assert.match(warns[0], /a/);
  assert.equal(resolveAlertKey("g", ["a"], () => assert.fail("no warn")), "g");
});
test("configured key 'a' (taken): the jump is on f and a still steers", () => {
  const w = fakeWin(), got = []; let n = 0;
  const k = createKeys(w, { alertKey: "a", onAlertJump: () => { n++; }, warn(){} });
  k.onIntent((i) => got.push(i));
  w.fire("keydown", ev("a")); w.fire("keydown", ev("f"));
  assert.deepEqual(got, [{ k: "turn", s: -1 }]); assert.equal(n, 1);
});
test("desktop hotkeys: defaults m / c / l", () => {
  assert.equal(CFG.map, "m"); assert.equal(CFG.command, "c"); assert.equal(CFG.log, "l");
});
test("resolveAlertKey with DESKTOP_TAKEN: m falls back to f with a warn; f stays", () => {
  const w = [];
  assert.equal(resolveAlertKey("m", DESKTOP_TAKEN, (m) => w.push(m)), "f");
  assert.equal(w.length, 1);
  assert.equal(resolveAlertKey("f", DESKTOP_TAKEN), "f");
  assert.ok(Object.isFrozen(DESKTOP_TAKEN));
});
test("DESKTOP numbers from config", () => {
  assert.deepEqual({ ...DESKTOP }, { cellMin: 12, cellMax: 32, edgeCells: 4 });
});
test("desktop numbers stay out of DEFAULTS (the rules id hashes them)", () => {
  assert.deepEqual(Object.keys(DEFAULTS).filter((k) => /DESKTOP/i.test(k)), []);
});
test("checkDesktop: cellMin <= cellMax, integers in range, no extras", () => {
  const ok = { cellMin: 12, cellMax: 32, edgeCells: 4 };
  assert.equal(checkDesktop(ok), null);
  assert.match(checkDesktop({ ...ok, cellMin: 40 }), /cellMin must be at most/);
  assert.match(checkDesktop({ ...ok, edgeCells: 1.5 }), /edgeCells/);
  assert.match(checkDesktop({ ...ok, cellMax: 999 }), /cellMax/);
  assert.match(checkDesktop({ ...ok, x: 1 }), /unknown desktop.x/);
  assert.match(checkDesktop(null), /object/);
});
