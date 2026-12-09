import { test } from "node:test";
import assert from "node:assert/strict";
import { createLogToggle } from "../src/app/eventlog/toggle.js";

function fakeEl(){
  const cls = new Set(), attrs = {}, on = {};
  return {
    cls, attrs, title: "",
    classList: { toggle(c, f){ if (f) cls.add(c); else cls.delete(c); } },
    setAttribute(k, v){ attrs[k] = v; },
    addEventListener(t, f){ on[t] = f; },
    click(){ on.click(); },
  };
}

test("the log is shown at start; a click hides it, another shows it", () => {
  const btn = fakeEl(), host = fakeEl();
  const tg = createLogToggle(btn, host, { label: "Log" });
  assert.equal(tg.shown(), true);
  assert.equal(host.cls.has("off"), false);
  assert.equal(btn.attrs["aria-pressed"], "true");
  btn.click();
  assert.equal(tg.shown(), false);
  assert.equal(host.cls.has("off"), true);
  assert.equal(btn.attrs["aria-pressed"], "false");
  btn.click();
  assert.equal(tg.shown(), true);
  assert.equal(host.cls.has("off"), false);
});

test("the icon carries its label", () => {
  const btn = fakeEl();
  createLogToggle(btn, fakeEl(), { label: "Show or hide the log" });
  assert.equal(btn.title, "Show or hide the log");
  assert.equal(btn.attrs["aria-label"], "Show or hide the log");
});

test("turning the log on calls onShow (the last lines come back); turning it off does not", () => {
  const btn = fakeEl(); let shows = 0;
  createLogToggle(btn, fakeEl(), { onShow: () => { shows++; } });
  btn.click();
  assert.equal(shows, 0);
  btn.click();
  assert.equal(shows, 1);
});
