// keys-desktop.test.mjs — the desktop keyboard map: arrows / WASD steer by compass
// direction (turn while I only watch), Space / E / Enter / R as on mobile,
// M / C / L / F / Escape call their callbacks; text fields and Ctrl/Meta/Alt combos are left alone.
import test from "node:test";
import assert from "node:assert/strict";
import { createDesktopKeys } from "../src/adapters/input-keys/keys-desktop.js";
import { resolveHotkeys, HOTKEY_TAKEN } from "../src/config/keys.js";

function fakeWin(){
  const ls = {};
  return { addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f){ ls[k] = (ls[k] || []).filter((g) => g !== f); },
           fire(k, e){ for (const f of ls[k] || []) f(e); } };
}
const ev = (key, extra) => { const e = { key, repeat: false, target: { tagName: "BODY" }, prevented: 0, preventDefault(){ e.prevented++; }, ...extra }; return e; };
function setup(opts){
  const w = fakeWin(), got = [], calls = [];
  const names = ["onAlertJump", "onMap", "onCommand", "onLog", "onEscape"];
  const o = { watching: () => false, warn(){}, ...opts };
  for (const n of names) o[n] = () => calls.push(n);
  const keys = createDesktopKeys(w, o);
  keys.onIntent((i) => got.push(i));
  return { w, got, calls, keys };
}

test("the 8 direction keys emit compass dir intents", () => {
  const rows = { ArrowUp: 0, w: 0, ArrowRight: 1, d: 1, ArrowDown: 2, s: 2, ArrowLeft: 3, a: 3 };
  for (const [key, d] of Object.entries(rows)){
    const { w, got } = setup();
    w.fire("keydown", ev(key));
    assert.deepEqual(got, [{ k: "dir", d }], key);
  }
});
test("a held arrow gives one intent", () => {
  const { w, got } = setup();
  w.fire("keydown", ev("ArrowUp"));
  for (let i = 0; i < 10; i++) w.fire("keydown", ev("ArrowUp", { repeat: true }));
  assert.equal(got.length, 1);
});
test("while watching: left / right turn, up / down emit nothing", () => {
  const { w, got } = setup({ watching: () => true });
  for (const key of ["ArrowLeft", "a"]) w.fire("keydown", ev(key));
  for (const key of ["ArrowRight", "d"]) w.fire("keydown", ev(key));
  for (const key of ["ArrowUp", "ArrowDown", "w", "s"]) w.fire("keydown", ev(key));
  assert.deepEqual(got, [{ k: "turn", s: -1 }, { k: "turn", s: -1 }, { k: "turn", s: 1 }, { k: "turn", s: 1 }]);
});
test("Space / E / Enter / R emit use / next / start; only Enter and R repeat", () => {
  const { w, got } = setup();
  for (const key of [" ", "e", "Enter", "r"]) w.fire("keydown", ev(key));
  assert.deepEqual(got.map((i) => i.k), ["use", "next", "start", "start"]);
  w.fire("keydown", ev(" ", { repeat: true })); w.fire("keydown", ev("e", { repeat: true }));
  assert.equal(got.length, 4);
  w.fire("keydown", ev("Enter", { repeat: true })); w.fire("keydown", ev("r", { repeat: true }));
  assert.equal(got.length, 6);
});
test("m / c / l / f / Escape each call their callback once (repeats ignored)", () => {
  const { w, calls, got } = setup();
  for (const key of ["m", "c", "l", "f", "Escape"]) w.fire("keydown", ev(key));
  assert.deepEqual(calls, ["onMap", "onCommand", "onLog", "onAlertJump", "onEscape"]);
  w.fire("keydown", ev("m", { repeat: true }));
  assert.equal(calls.length, 5);
  assert.deepEqual(got, []);
});
test("opts.keys and opts.alertKey rebind the hotkeys; a taken alert key falls back to f", () => {
  const { w, calls } = setup({ keys: { map: "x", command: "c", log: "l" }, alertKey: "g" });
  w.fire("keydown", ev("x")); w.fire("keydown", ev("g")); w.fire("keydown", ev("m"));
  assert.deepEqual(calls, ["onMap", "onAlertJump"]);
  const t = setup({ alertKey: "w" });
  t.w.fire("keydown", ev("f"));
  assert.deepEqual(t.calls, ["onAlertJump"]);
});
test("in a text field nothing happens, Escape included", () => {
  const { w, got, calls } = setup();
  for (const key of ["Escape", "ArrowUp", "m"]){
    for (const t of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }]){
      const e = ev(key, { target: t });
      w.fire("keydown", e);
      assert.equal(e.prevented, 0);
    }
  }
  assert.deepEqual(got, []); assert.deepEqual(calls, []);
});
test("Ctrl / Meta / Alt combos are ignored and not prevented", () => {
  const { w, got, calls } = setup();
  for (const mod of ["ctrlKey", "metaKey", "altKey"]){
    for (const key of ["l", "ArrowUp", "Escape"]){
      const e = ev(key, { [mod]: true });
      w.fire("keydown", e);
      assert.equal(e.prevented, 0, mod + key);
    }
  }
  assert.deepEqual(got, []); assert.deepEqual(calls, []);
});
test("enabled() false and dispose() stop all output", () => {
  let on = false;
  const a = setup({ enabled: () => on });
  a.w.fire("keydown", ev("ArrowUp")); a.w.fire("keydown", ev("m"));
  assert.equal(a.got.length + a.calls.length, 0);
  on = true;
  a.w.fire("keydown", ev("ArrowUp"));
  assert.equal(a.got.length, 1);
  a.keys.dispose();
  a.w.fire("keydown", ev("ArrowUp")); a.w.fire("keydown", ev("Escape"));
  assert.equal(a.got.length, 1); assert.equal(a.calls.length, 0);
});
test("a hotkey on a fixed key or on another hotkey: all three stay m / c / l, with one warn", () => {
  for (const keys of [{ map: "e" }, { command: "W" }, { log: "f" }, { map: "x", log: "x" }]){
    const warns = [];
    const { w, got, calls } = setup({ keys, warn: (m) => warns.push(m) });
    for (const key of ["m", "c", "l"]) w.fire("keydown", ev(key));
    assert.deepEqual(calls, ["onMap", "onCommand", "onLog"], JSON.stringify(keys));
    assert.equal(warns.length, 1, JSON.stringify(keys));
    if (keys.map === "e"){ w.fire("keydown", ev("e")); assert.deepEqual(got, [{ k: "next" }]); }
  }
});
test("resolveHotkeys: distinct free keys are kept, lower case", () => {
  assert.deepEqual(resolveHotkeys({ map: "G", command: "h", log: "j" }, HOTKEY_TAKEN, () => assert.fail("no warn")),
    { map: "g", command: "h", log: "j" });
  assert.deepEqual(resolveHotkeys({}, HOTKEY_TAKEN, () => assert.fail("no warn")), { map: "m", command: "c", log: "l" });
});

// owner 2026-12-12: on a Bulgarian (or any non-Latin) layout W types "в"; the key's place still steers
test("keys-desktop: a non-Latin letter steers by the key's place (KeyW -> up)", async () => {
  const { createDesktopKeys } = await import("../src/adapters/input-keys/keys-desktop.js");
  const { DEFAULT_BINDINGS } = await import("../src/config/keys.js");
  const handlers = {};
  const target = { addEventListener: (t, f) => { handlers[t] = f; }, removeEventListener() {} };
  const got = [];
  const k = createDesktopKeys(target, { bindings: () => DEFAULT_BINDINGS });
  k.onIntent((it) => got.push(it));
  const press = (key, code) => handlers.keydown({ key, code, target: null, preventDefault() {} });
  press("в", "KeyW"); press("д", "KeyD"); press("ж", "KeyV");
  assert.deepEqual(got, [{ k: "dir", d: 0 }, { k: "dir", d: 1 }]);
});

test("key-capture: a non-Latin letter binds the key's place; Space and Latin keys stay", async () => {
  const { captureOf } = await import("../src/adapters/hud-dom/key-capture.js");
  assert.deepEqual(captureOf({ key: "в", code: "KeyW" }), { act: "bind", key: "w" });
  assert.deepEqual(captureOf({ key: "q", code: "KeyQ" }), { act: "bind", key: "q" });
  assert.deepEqual(captureOf({ key: " ", code: "Space" }), { act: "bind", key: " " });
});
