// the start screen never stays for ever (owner 2026-12-12: on a phone it did): PLAY NOW, then it lets go
import test from "node:test";
import assert from "node:assert/strict";
import { createPreloader } from "../src/app/preloader.js";

function fakeRoot(){
  const classes = new Set(), attrs = {}, clicks = [];
  const skip = { hidden: true, addEventListener: (_, f) => clicks.push(f), click: () => clicks.forEach((f) => f()) };
  const root = { ownerDocument: {}, classList: { add: (c) => classes.add(c) }, setAttribute: (k, v) => { attrs[k] = v; },
    querySelector: (s) => (s === ".preload-skip" ? skip : null), querySelectorAll: () => [] };
  return { root, skip, classes };
}
function fakeTimer(){
  const due = []; let n = 0;
  return { set: (f, ms) => { due.push({ id: ++n, f, ms }); return n; }, clear: (id) => { const i = due.findIndex((d) => d.id === id); if (i >= 0) due.splice(i, 1); },
    run: (ms) => due.filter((d) => d.ms <= ms).forEach((d) => d.f()) };
}

test("PLAY NOW shows after skipAfterMs and lets go when tapped", () => {
  const { root, skip } = fakeRoot(), timer = fakeTimer();
  const p = createPreloader(root, (k) => k, { skipAfterMs: 8000, giveUpMs: 60000, timer });
  let heard = 0; p.onRelease(() => heard++);
  timer.run(7999); assert.equal(skip.hidden, true);
  timer.run(8000); assert.equal(skip.hidden, false);
  assert.equal(p.released(), false);
  skip.click(); skip.click();
  assert.equal(p.released(), true); assert.equal(heard, 1);
});

test("after giveUpMs it lets go by itself", () => {
  const { root } = fakeRoot(), timer = fakeTimer();
  const p = createPreloader(root, (k) => k, { skipAfterMs: 8000, giveUpMs: 60000, timer });
  timer.run(60000);
  assert.equal(p.released(), true);
  let heard = 0; p.onRelease(() => heard++); assert.equal(heard, 1);
});

test("hidden in time: no button, no timers left", () => {
  const { root, skip, classes } = fakeRoot(), timer = fakeTimer();
  const p = createPreloader(root, (k) => k, { skipAfterMs: 8000, giveUpMs: 60000, timer });
  p.hide(); timer.run(60000);
  assert.equal(skip.hidden, true); assert.equal(p.released(), false); assert.ok(classes.has("gone"));
});
