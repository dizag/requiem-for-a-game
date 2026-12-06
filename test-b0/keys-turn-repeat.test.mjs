// keys-turn-repeat.test.mjs — owner 2026-12-06: "често се завърта без мое
// участие". A held arrow / A / D auto-repeats; each repeat was a turn, and two
// turns the same way within the double-tap window are a U-turn, so a held
// key spun the hero. Only a real press turns; Enter / R still repeat.
import test from "node:test";
import assert from "node:assert/strict";
import { createKeys } from "../src/adapters/input-keys/keys.js";

function fakeWin(){
  const ls = {};
  return { addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); }, removeEventListener(){},
           fire(k, e){ for (const f of ls[k] || []) f(e); } };
}
const ev = (key, repeat) => ({ key, repeat, target: { tagName: "BODY" }, preventDefault(){} });

test("a held turn key turns once: its auto-repeats are ignored", () => {
  for (const key of ["ArrowLeft", "ArrowRight", "a", "d"]) {
    const w = fakeWin(), got = [];
    createKeys(w, {}).onIntent((i) => got.push(i));
    w.fire("keydown", ev(key, false));
    for (let i = 0; i < 10; i++) w.fire("keydown", ev(key, true));
    assert.equal(got.length, 1, key);
    assert.equal(got[0].k, "turn");
  }
});
test("two real presses still give two turns (the double tap stays)", () => {
  const w = fakeWin(), got = [];
  createKeys(w, {}).onIntent((i) => got.push(i));
  w.fire("keydown", ev("ArrowLeft", false)); w.fire("keydown", ev("ArrowLeft", false));
  assert.equal(got.length, 2);
});
