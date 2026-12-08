// esc-chain.test.mjs — desktop mode Task 6: Esc closes the topmost open panel,
// else asks to leave; the exit dialog (fake <dialog>) closes once and stays closed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { escChain } from "../src/app/view-mode/esc-chain.js";
import { createExitConfirm } from "../src/app/view-mode/exit-confirm.js";

const closer = (open) => ({ open, closes: 0, isOpen() { return this.open; }, close() { this.closes++; this.open = false; } });

test("escChain: the open closer closes, ask is not called", () => {
  const a = closer(false), b = closer(true); let asks = 0;
  escChain([a, b], () => asks++)();
  assert.equal(a.closes, 0); assert.equal(b.closes, 1); assert.equal(asks, 0);
});
test("escChain: none open asks once", () => {
  let asks = 0;
  escChain([closer(false), closer(false)], () => asks++)();
  assert.equal(asks, 1);
});
test("escChain: both open closes only the first", () => {
  const a = closer(true), b = closer(true); let asks = 0;
  escChain([a, b], () => asks++)();
  assert.equal(a.closes, 1); assert.equal(b.closes, 0); assert.equal(asks, 0);
});

// a fake <dialog> and document: showModal/close flip .open; close fires "close" like the real one
function fakeDoc(){
  const handlers = {};
  const btn = (act) => ({ act, handlers: {}, getAttribute: () => act });
  const yes = btn("yes"), no = btn("no");
  const text = { textContent: "", getAttribute: () => "exit.ask" };
  const dlg = {
    open: false, returnValue: "", appended: 0,
    showModal() { this.open = true; },
    close() { if (!this.open) return; this.open = false; (handlers.close || (() => {}))(); },
    addEventListener(n, f) { handlers[n] = f; },
    querySelectorAll: () => [text],
    click(act) { (handlers.click || (() => {}))({ target: { closest: () => ({ getAttribute: () => act }) } }); },
  };
  const doc = {
    getElementById: () => ({ content: { firstElementChild: { cloneNode: () => dlg } } }),
    body: { append() { dlg.appended++; } },
  };
  return { doc, dlg, text };
}

test("exit confirm: ask opens once, Esc chain closes it and does not re-ask", () => {
  const { doc, dlg, text } = fakeDoc(); let yes = 0;
  const ec = createExitConfirm({ doc, tpl: "exitConfirmTpl", t: (k) => k, onYes: () => yes++ });
  const chain = escChain([ec], () => ec.ask());
  ec.ask(); ec.ask();
  assert.equal(ec.isOpen(), true); assert.equal(dlg.appended, 1); assert.equal(text.textContent, "exit.ask");
  chain();                                   // keydown: closes
  assert.equal(ec.isOpen(), false);
  dlg.close();                               // the native Esc close that follows: no-op
  ec.close();                                // idempotent
  assert.equal(ec.isOpen(), false); assert.equal(yes, 0);
});
test("exit confirm: yes calls onYes and closes, no only closes", () => {
  const { doc, dlg } = fakeDoc(); let yes = 0;
  const ec = createExitConfirm({ doc, tpl: "exitConfirmTpl", t: (k) => k, onYes: () => yes++ });
  ec.ask(); dlg.click("no"); assert.equal(yes, 0); assert.equal(ec.isOpen(), false);
  ec.ask(); dlg.click("yes"); assert.equal(yes, 1); assert.equal(ec.isOpen(), false);
});
