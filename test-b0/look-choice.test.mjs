// look-choice.test.mjs — owner 2026-12-14: the day city is the default look,
// the others (the night city, the neon, the classic 2D) are one button away in
// Settings; the address (?render=city&look=… or ?render=classic) still wins.
// The config, the pure choice, the pick (save + a clean address), the Settings
// buttons, the page and the wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LOOK_CHOICE } from "../src/config/look-choice.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { chooseLook } from "../src/app/look/choice.js";
import { createLookPick, addressWithout } from "../src/app/look/pick.js";
import { createLookRows } from "../src/adapters/hud-dom/settings-look.js";
import EN from "../src/lang/en/settings.js";

const HTML = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const MAIN = fs.readFileSync(new URL("../src/app/main.js", import.meta.url), "utf8");
const ports = { query: CITY_3D.query, looks: CITY_LOOKS, choice: LOOK_CHOICE };
const from = (search) => { const p = new URLSearchParams(search); return (k) => p.get(k); };
const choose = (search, saved = null) => chooseLook(from(search), saved, ports);

test("config: the day city is the default; every button is a city look or the classic one", () => {
  assert.equal(CITY_LOOKS.fallback, "buildings");
  assert.equal(LOOK_CHOICE.order[0], CITY_LOOKS.fallback);
  assert.ok(LOOK_CHOICE.order.includes(LOOK_CHOICE.classic));
  assert.ok(!Object.hasOwn(CITY_LOOKS.list, LOOK_CHOICE.classic));
  for (const n of LOOK_CHOICE.order)
    assert.ok(n === LOOK_CHOICE.classic || Object.hasOwn(CITY_LOOKS.list, n), n);
  for (const n of LOOK_CHOICE.order) assert.equal(typeof EN["settings.look." + n], "string", n);
});

test("choose: nothing asked and nothing saved is the day city; a saved choice is kept, a bad one is not", () => {
  assert.equal(choose(""), "buildings");
  assert.equal(choose("", "neon"), "neon");
  assert.equal(choose("", "classic"), "classic");
  assert.equal(choose("", "pink"), "buildings");
  assert.equal(choose("", "__proto__"), "buildings");
});

test("choose: the address wins over the saved choice", () => {
  assert.equal(choose("?render=city&look=neon-city", "classic"), "neon-city");
  assert.equal(choose("?render=city", "neon"), "buildings");
  assert.equal(choose("?render=city&look=pink", "neon"), "buildings");
  assert.equal(choose("?look=neon", "classic"), "neon");
  assert.equal(choose("?render=classic", "neon"), "classic");
  assert.equal(choose("?render=2d&look=neon"), "classic");
});

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test("addressWithout: the look's words leave the address, the rest stays", () => {
  assert.equal(addressWithout("http://h/index.html?maze=weave&render=city&look=neon#x", ["render", "look"]),
    "http://h/index.html?maze=weave#x");
  assert.equal(addressWithout("http://h/?render=city", ["render", "look"]), "http://h/");
});

test("pick: saves the choice and goes to the address without the look's words; a blocked storage still goes", () => {
  const st = memStore(), went = [];
  const p = createLookPick({ storage: st, key: LOOK_CHOICE.storageKey, href: () => "http://h/?maze=a&look=neon",
    go: (u) => went.push(u), drop: ["render", "look"] });
  assert.equal(p.saved(), null);
  p.pick("classic");
  assert.equal(st.m.get(LOOK_CHOICE.storageKey), "classic");
  assert.equal(p.saved(), "classic");
  assert.deepEqual(went, ["http://h/?maze=a"]);
  const broken = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
  const q = createLookPick({ storage: broken, key: "k", href: () => "http://h/", go: (u) => went.push(u), drop: [] });
  assert.equal(q.saved(), null);
  q.pick("neon");
  assert.equal(went.length, 2);
});

test("rows: one button per look with its text; a click on another look picks it, paint marks the current one", () => {
  const made = [], picked = [];
  const tpl = { content: { firstElementChild: { cloneNode: () => {
    const b = { textContent: "", attrs: {}, on: {}, addEventListener(ev, f) { this.on[ev] = f; }, setAttribute(k, v) { this.attrs[k] = v; } };
    made.push(b);
    return b;
  } } } };
  const rows = createLookRows({ host: { append() {} }, tpl, t: (k) => k, names: ["buildings", "neon", "classic"],
    current: "neon", pick: (n) => picked.push(n) });
  assert.deepEqual(made.map((b) => b.textContent), ["settings.look.buildings", "settings.look.neon", "settings.look.classic"]);
  made[1].on.click(); made[2].on.click();
  assert.deepEqual(picked, ["classic"]);
  rows.paint();
  assert.deepEqual(made.map((b) => b.attrs["aria-pressed"]), ["false", "true", "false"]);
});

test("the page and the wiring: the Settings section and its button template, the choice decides the renderer", () => {
  assert.match(HTML, /<section class="settings-look"><h2 data-t="settings.look"><\/h2><div class="settings-looks" data-rows="look">/);
  assert.match(HTML, /<template id="settingsLookTpl"><button type="button" class="settings-look-btn" aria-pressed="false"><\/button><\/template>/);
  assert.match(HTML, /\.settings \.settings-look-btn\[aria-pressed="true"\]\{/);
  assert.match(MAIN, /chooseLook\(/);
  assert.match(MAIN, /createLookRows\(/);
  assert.match(MAIN, /const cityWanted = chosen !== LOOK_CHOICE\.classic;/);
});
