// event-log-toggle.test.mjs — the log's icon (src/app/eventlog/toggle.js),
// owner 2026-12-09: it opens and closes the log; it starts closed and its
// look (aria-pressed: the CSS picks the open or the closed icon) follows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLogToggle } from "../src/app/eventlog/toggle.js";

function fakeEl(){
  const attrs = {}, on = {};
  return {
    attrs, title: "",
    setAttribute(k, v){ attrs[k] = v; },
    addEventListener(t, f){ on[t] = f; },
    click(){ on.click(); },
  };
}

test("closed at start; a click opens the log, another closes it; the icon follows", () => {
  const btn = fakeEl(), seen = [];
  const tg = createLogToggle(btn, { onChange: (on) => seen.push(on) });
  assert.equal(tg.open(), false);
  assert.equal(btn.attrs["aria-pressed"], "false");
  btn.click();
  assert.equal(tg.open(), true);
  assert.equal(btn.attrs["aria-pressed"], "true");
  btn.click();
  assert.equal(tg.open(), false);
  assert.equal(btn.attrs["aria-pressed"], "false");
  assert.deepEqual(seen, [true, false]);
});

test("the icon carries its label", () => {
  const btn = fakeEl();
  createLogToggle(btn, { label: "Show or hide the log" });
  assert.equal(btn.title, "Show or hide the log");
  assert.equal(btn.attrs["aria-label"], "Show or hide the log");
});
