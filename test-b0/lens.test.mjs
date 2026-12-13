// lens.test.mjs — owner 2026-12-13: the map's photo lens (dim / blur the
// edges), desktop view only, each on / off in Settings: the config, the
// store (defaults, save / load, a bad save), the layers (CSS variables, the
// body marks), the Settings rows, the panel's extra rows and the page's CSS.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LENS } from "../src/config/lens.js";
import { createLensStore, lensOf } from "../src/app/lens/store.js";
import { mountLensLayers } from "../src/adapters/hud-dom/lens-layers.js";
import { createLensRows } from "../src/adapters/hud-dom/settings-lens.js";

const HTML = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};
const make = (storage = memStore()) => createLensStore({ storage, key: LENS.storageKey, effects: LENS.effects });

test("config: dim and blur, both off by default, every number has its CSS variable", () => {
  assert.deepEqual(Object.keys(LENS.effects), ["dim", "blur"]);
  for (const [name, e] of Object.entries(LENS.effects)) {
    assert.equal(e.on, false, name);
    assert.ok(e.inPct < e.outPct, name);
    for (const k of Object.keys(e).filter((k) => k !== "on")) assert.ok(Object.hasOwn(LENS.vars, k), name + "." + k);
  }
});

test("lensOf: a bad or missing save gives the defaults, a boolean is kept, an unknown name dropped", () => {
  assert.deepEqual(lensOf(null, LENS.effects), { dim: false, blur: false });
  assert.deepEqual(lensOf({ dim: true, blur: "yes", fog: true }, LENS.effects), { dim: true, blur: false });
});

test("store: set saves, a new store loads it, subscribers hear; an unknown name or a broken save does nothing", () => {
  const st = memStore(), s = make(st), heard = [];
  s.subscribe((v) => heard.push(v));
  s.set("blur", true);
  assert.equal(s.on("blur"), true);
  assert.deepEqual(JSON.parse(st.m.get(LENS.storageKey)), { dim: false, blur: true });
  assert.equal(make(st).on("blur"), true);
  s.set("fog", true);
  assert.equal(heard.length, 1);
  assert.equal(make(memStore({ [LENS.storageKey]: "{oops" })).on("dim"), false);
});

test("layers: the numbers become CSS variables, the body is marked while an effect is on", () => {
  const vars = {}, marks = new Set();
  const root = { style: { setProperty: (k, v) => { vars[k] = v; } } };
  const body = { toggleAttribute: (k, on) => (on ? marks.add(k) : marks.delete(k)) };
  const s = make();
  mountLensLayers({ root, body, cfg: LENS, store: s });
  assert.equal(vars["--lens-blur-px"], LENS.effects.blur.px + "px");
  assert.equal(vars["--lens-dim-a"], String(LENS.effects.dim.alpha));
  assert.equal(vars["--lens-dim-in"], LENS.effects.dim.inPct + "%");
  assert.equal(vars["--lens-x"], "50.00%");
  assert.equal(marks.size, 0);
  s.set("dim", true);
  assert.deepEqual([...marks], ["data-lens-dim"]);
  s.set("dim", false);
  assert.equal(marks.size, 0);
});

test("focus: the boat's place becomes --lens-x / --lens-y; null is the middle; a tiny move is not written", () => {
  const vars = {}; let writes = 0;
  const root = { style: { setProperty: (k, v) => { vars[k] = v; writes++; } } };
  const l = mountLensLayers({ root, body: { toggleAttribute() {} }, cfg: LENS, store: make() });
  l.focus([0.25, 0.8]);
  assert.deepEqual([vars["--lens-x"], vars["--lens-y"]], ["25.00%", "80.00%"]);
  const n = writes;
  l.focus([0.25 + LENS.focusStep / 2, 0.8]);
  assert.equal(writes, n);
  l.focus([2, -1]);
  assert.deepEqual([vars["--lens-x"], vars["--lens-y"]], ["100.00%", "0.00%"]);
  l.focus(null);
  assert.equal(vars["--lens-y"], "50.00%");
});

test("rows: one checkbox per effect; a tick writes to the store, paint shows the store", () => {
  const made = [];
  const tpl = { content: { firstElementChild: { cloneNode: () => {
    const box = { checked: false, on: {}, addEventListener(ev, f) { this.on[ev] = f; } }, name = { textContent: "" };
    const row = { box, name, querySelector: (q) => (q === "[data-on]" ? box : name) };
    made.push(row);
    return row;
  } } } };
  const host = { append() {} }, s = make();
  const rows = createLensRows({ host, tpl, t: (k) => k, store: s });
  assert.deepEqual(made.map((r) => r.name.textContent), ["settings.lens.dim", "settings.lens.blur"]);
  made[1].box.checked = true; made[1].box.on.change();
  assert.equal(s.on("blur"), true);
  s.set("dim", true); rows.paint();
  assert.equal(made[0].box.checked, true);
});

test("the page: the two layers over the map, the Settings rows, the 3D map in the desktop view only; the boat is the focus", () => {
  assert.match(HTML, /<canvas id="cv"[^>]*><\/canvas><div class="lens lens-blur" aria-hidden="true"><\/div><div class="lens lens-dim"/);
  assert.match(HTML, /<template id="settingsLensTpl"><label class="settings-lens-row"><input type="checkbox" data-on>/);
  assert.match(HTML, /<section class="settings-lens"><h2 data-t="settings.lens"><\/h2><div data-rows="lens">/);
  assert.match(HTML, /body:not\(\[data-render="city"\]\) \.settings-lens\{display:none\}/);
  assert.match(HTML, /\.lens\{display:none\}/);
  assert.match(HTML, /body\[data-view="desktop"\]\[data-render="city"\]\[data-lens-blur\] \.lens-blur\{display:block;backdrop-filter:blur\(var\(--lens-blur-px\)\)/);
  assert.match(HTML, /body\[data-view="desktop"\]\[data-render="city"\]\[data-lens-dim\] \.lens-dim\{display:block/);
  assert.match(HTML, /at var\(--lens-x\) var\(--lens-y\)/);
  const main = fs.readFileSync(new URL("../src/app/main.js", import.meta.url), "utf8");
  assert.match(main, /extras: \[[\s\S]*?\(dlg\) => createLensRows\(/);
  assert.match(main, /onFocus: lensLayers\.focus/);
  const city = fs.readFileSync(new URL("../src/adapters/render-three-city/render.js", import.meta.url), "utf8");
  assert.match(city, /opts\.onFocus\?\.\(boatFocus\(view\)\)/);
});

test("effectsForLook: the day map's blur is on by default, other looks keep the config", async () => {
  const { effectsForLook } = await import("../src/app/lens/store.js");
  const { LENS } = await import("../src/config/lens.js");
  assert.equal(effectsForLook(LENS.effects, LENS.onByLook, "buildings").blur.on, true);
  assert.equal(effectsForLook(LENS.effects, LENS.onByLook, "buildings").dim.on, LENS.effects.dim.on);
  assert.equal(effectsForLook(LENS.effects, LENS.onByLook, "neon").blur.on, LENS.effects.blur.on);
  assert.equal(effectsForLook(LENS.effects, LENS.onByLook, null).blur.on, LENS.effects.blur.on);
});
