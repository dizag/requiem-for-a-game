// test-b0/hero-back.test.mjs — owner 2026-12-06: after WATCH (the alert
// bar's, EXIT's) there was no way back to the maze my pacman was in; the
// BACK TO MY PACMAN button plays the last pick my hero came in by
import { test } from "node:test";
import assert from "node:assert/strict";
import { HeroBack } from "../src/app/session/hero-back.js";

function fakeButton(){
  const b = { hidden: false, textContent: "", click: null,
              addEventListener(ev, f){ if (ev === "click") b.click = f; } };
  return b;
}
function make(){
  const button = fakeButton(), played = [];
  const hb = new HeroBack({ button, label: "BACK TO MY PACMAN", play: (p) => { played.push(p); hb.note(p); } });
  return { hb, button, played };
}

test("the button starts hidden with its label", () => {
  const { button } = make();
  assert.equal(button.hidden, true);
  assert.equal(button.textContent, "BACK TO MY PACMAN");
});

test("WATCH after a portal entry shows the button; a click plays the same entry and hides it", () => {
  const { hb, button, played } = make();
  const entry = { kind: "join", code: "Q1", via: { how: "attack", from: "H", side: "e" }, map: "m.json" };
  hb.note(entry);
  assert.equal(button.hidden, true);
  hb.note({ kind: "watch", code: "A", mode: "conquest" });
  assert.equal(button.hidden, false);
  button.click();
  assert.deepEqual(played, [entry]);
  assert.equal(button.hidden, true);
});

test("WATCH from my own maze: back is my maze", () => {
  const { hb, button, played } = make();
  hb.note({ kind: "maze" });
  hb.note({ kind: "watch", code: "A" });
  button.click();
  assert.deepEqual(played, [{ kind: "maze" }]);
});

test("a BACK link's seat is not kept: the way back is a fresh entry", () => {
  const { hb, button, played } = make();
  hb.note({ kind: "join", code: "Q1", resumeSeat: 2 });
  hb.note({ kind: "watch", code: "A" });
  button.click();
  assert.deepEqual(played, [{ kind: "join", code: "Q1" }]);
});

test("WATCH with no hero anywhere before (a watch link) keeps the button hidden", () => {
  const { hb, button, played } = make();
  hb.note({ kind: "watch", code: "A" });
  assert.equal(button.hidden, true);
  button.click();
  assert.deepEqual(played, []);
});

test("a solo game forgets the way back", () => {
  const { hb, button } = make();
  hb.note({ kind: "maze" });
  hb.note({ kind: "solo", seed: 1 });
  hb.note({ kind: "watch", code: "A" });
  assert.equal(button.hidden, true);
});
