// event-log-view.test.mjs — src/app/eventlog/view.js with a fake element.
// Owner 2026-12-09: the log is as tall as its lines (CSS max-height caps it);
// past the cap it scrolls, and every draw shows the newest line (the bottom).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEventLogView } from "../src/app/eventlog/view.js";

function fakeEl(){
  const el = { dataset: {}, textContent: "", children: [], classList: { toggle(){} },
    querySelector: () => fakeEl(), cloneNode: () => fakeEl() };
  return el;
}
function fakeHost(){
  const tpl = { content: { firstElementChild: fakeEl() } };
  const host = { hidden: false, scrollTop: 0, children: [],
    style: { setProperty(){} },
    ownerDocument: { getElementById: () => tpl },
    get scrollHeight(){ return this.children.length * 15; },
    replaceChildren(...els){ this.children = els; } };
  return host;
}

test("the log view: each draw scrolls to the newest line; hidden when empty", () => {
  const host = fakeHost();
  const v = createEventLogView(host, { text: (k) => k });
  assert.equal(host.hidden, true);
  const L = (id) => ({ id, key: "k" + id, args: null, at: 0, fading: false });
  v.render([L(1), L(2), L(3), L(4), L(5), L(6), L(7)]);
  assert.equal(host.hidden, false);
  assert.equal(host.scrollTop, host.scrollHeight);
  v.render([]);
  assert.equal(host.hidden, true);
});
