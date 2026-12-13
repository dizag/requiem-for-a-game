// test-b0/clans-modal.test.mjs — the clans window over the game (owner 2026-12-13):
// the frame loads only on the first open, Esc inside the frame and CLOSE shut it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClansModal } from "../src/app/view-mode/clans-modal.js";

function fakeWorld(){
  const on = {}, frameOn = {}, winOn = {};
  const attrs = {};
  const frame = {
    getAttribute: (k) => attrs[k] || null,
    set src(v){ attrs.src = v; this.loads++; }, loads: 0,
    focus(){}, addEventListener: (ev, f) => { frameOn[ev] = f; },
    contentWindow: { addEventListener: (ev, f) => { winOn[ev] = f; } },
  };
  const title = { getAttribute: () => "hud.clansTitle", textContent: "" };
  const dlg = {
    open: false, showModal(){ this.open = true; }, close(){ this.open = false; },
    querySelectorAll: (q) => ({ "[data-t]": [title], "[data-t-title]": [] })[q],
    querySelector: () => frame, addEventListener: (ev, f) => { on[ev] = f; },
  };
  const doc = { body: { append(){} },
    getElementById: () => ({ content: { firstElementChild: { cloneNode: () => dlg } } }) };
  return { doc, dlg, frame, on, frameOn, winOn, title };
}

test("the frame loads on the first open only and keeps its page", () => {
  const w = fakeWorld();
  const m = createClansModal({ doc: w.doc, tpl: "x", t: (k) => "<" + k + ">", src: "clans.html" });
  assert.equal(w.title.textContent, "<hud.clansTitle>");
  assert.equal(w.frame.loads, 0);
  m.open(); assert.equal(m.isOpen(), true); assert.equal(w.frame.loads, 1);
  m.close(); assert.equal(m.isOpen(), false);
  m.open(); assert.equal(w.frame.loads, 1, "no reload on the second open");
});

test("CLOSE and Esc inside the frame shut the window", () => {
  const w = fakeWorld();
  const m = createClansModal({ doc: w.doc, tpl: "x", t: (k) => k, src: "clans.html" });
  m.open();
  w.on.click({ target: { closest: () => ({ getAttribute: () => "close" }) } });
  assert.equal(m.isOpen(), false);
  m.open(); w.frameOn.load();
  let stopped = false;
  w.winOn.keydown({ key: "a", preventDefault(){ stopped = true; } });
  assert.equal(m.isOpen(), true); assert.equal(stopped, false);
  w.winOn.keydown({ key: "Escape", preventDefault(){ stopped = true; } });
  assert.equal(m.isOpen(), false); assert.equal(stopped, true);
});
