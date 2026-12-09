// src/app/wait/busy.js — owner 2026-12-09: a button whose press waits for
// an answer shows a spinner (index.html: [aria-busy="true"]::before), and
// screen readers hear it is busy.
export function setBusy(el, on){
  if (!el) return;
  el.ariaBusy = on ? "true" : "false";   // reflects to the aria-busy attribute
}
