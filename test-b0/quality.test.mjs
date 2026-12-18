// quality.test.mjs — the 3D city's automatic quality (owner 2026-12-18: the
// render engine is heavy on older machines): the level -> settings mapping
// (src/app/quality/levels.js), the monitor's steps on synthetic frame times
// (monitor.js), the kept / forced level (store.js), the wiring that feeds it
// from the renderer's frames (wiring.js) and the surface's refit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { QUALITY } from "../src/config/quality.js";
import { settingsOf, clampLevel, parseLevel, gpuOf } from "../src/app/quality/levels.js";
import { createQualityMonitor } from "../src/app/quality/monitor.js";
import { createQualityStore } from "../src/app/quality/store.js";
import { wireQuality } from "../src/app/quality/wiring.js";
import { createSurface } from "../src/app/view-mode/surface.js";
import { mountLensLayers } from "../src/adapters/hud-dom/lens-layers.js";

const L = QUALITY.levels, M = QUALITY.monitor;

test("levels: 0 is today, each level lays its keys over the one before", () => {
  assert.deepEqual({ ...settingsOf(L, 0) }, { dprCap: Infinity, shadows: true, shadowPx: null, shadowSoft: true, antialias: null, lensBlur: true, detailM: null });
  assert.deepEqual({ ...settingsOf(L, 1) }, { dprCap: 1.5, shadows: true, shadowPx: 2048, shadowSoft: false, antialias: null, lensBlur: true, detailM: 0.5 });
  assert.deepEqual({ ...settingsOf(L, 2) }, { dprCap: 1.25, shadows: true, shadowPx: 2048, shadowSoft: false, antialias: false, lensBlur: false, detailM: 0.8 });
  assert.deepEqual({ ...settingsOf(L, 3) }, { dprCap: 1, shadows: false, shadowPx: 2048, shadowSoft: false, antialias: false, lensBlur: false, detailM: 1 });
  assert.equal(settingsOf(L, 9).dprCap, 1, "past the top: the top");
  assert.equal(settingsOf(L, "x").dprCap, Infinity, "nonsense: today");
});

test("levels: parse a ?quality= value, clamp a kept one, the gpu's antialias", () => {
  assert.equal(parseLevel(L, "2"), 2); assert.equal(parseLevel(L, "0"), 0);
  for (const s of ["4", "-1", "1.5", "", "x", null]) assert.equal(parseLevel(L, s), null, String(s));
  assert.equal(clampLevel(L, "3"), 3); assert.equal(clampLevel(L, 7), 3); assert.equal(clampLevel(L, -2), 0);
  const gpu = { antialias: true, maxDpr: 3 };
  assert.equal(gpuOf(gpu, settingsOf(L, 1)), gpu, "level 1 keeps the look's own");
  assert.deepEqual(gpuOf(gpu, settingsOf(L, 2)), { antialias: false, maxDpr: 3 });
});

// frames of `ms` each for `s` seconds; returns the levels it stepped to
const feed = (m, ms, s) => { const out = []; for (let t = 0; t < s * 1000; t += ms){ const r = m.frame(ms); if (r !== null) out.push(r); } return out; };
const mon = (level = 0) => createQualityMonitor({ cfg: M, levels: L.length, level });

test("monitor: smooth frames stay at today's level", () => {
  const m = mon();
  assert.deepEqual(feed(m, 16, 120), []);
  assert.deepEqual(feed(m, 8.3, 60), [], "120 Hz too");
  assert.equal(m.level(), 0);
});

test("monitor: slow frames step down one level per downAfter windows, to the bottom and no further", () => {
  const m = mon();
  const win = M.windowMs / 1000;
  assert.deepEqual(feed(m, 40, win * M.downAfter), [1], "two slow windows: one step");
  assert.deepEqual(feed(m, 40, win * M.downAfter * 5), [2, 3]);
  assert.equal(m.level(), 3);
});

test("monitor: one slow window (a hitch) does not step", () => {
  const m = mon();
  feed(m, 16, 10); feed(m, 60, M.windowMs / 1000); feed(m, 16, 10);
  assert.equal(m.level(), 0);
});

test("monitor: hysteresis: frames between fastMs and slowMs hold the level", () => {
  const m = mon(2);
  assert.deepEqual(feed(m, (M.fastMs + M.slowMs) / 2, 300), []);
  assert.equal(m.level(), 2);
});

test("monitor: back up slowly: upAfter fast windows a step", () => {
  const m = mon(2);
  const up = M.upAfter * M.windowMs / 1000;
  assert.deepEqual(feed(m, 16, up - 2 * M.windowMs / 1000), [], "not before upAfter windows");
  assert.deepEqual(feed(m, 16, 4 * M.windowMs / 1000), [1]);
  assert.deepEqual(feed(m, 16, up), [0]);
});

test("monitor: a step up that turns slow again backs off: the next try waits longer", () => {
  const m = mon(1);
  const w = M.windowMs / 1000, up = M.upAfter * w;
  assert.deepEqual(feed(m, 16, up), [0]);
  assert.deepEqual(feed(m, 40, M.downAfter * w), [1], "too much: down again");
  assert.deepEqual(feed(m, 16, up + w), [], "the old wait is not enough now");
  assert.deepEqual(feed(m, 16, (M.backoff - 1) * up), [0], "backoff x longer");
});

test("monitor: gaps too long to be frames (a hidden tab, the lobby) count for nothing", () => {
  const m = mon();
  for (let i = 0; i < 200; i++) m.frame(1000);
  assert.equal(m.level(), 0);
  for (let i = 0; i < 100; i++){ m.frame(40); m.frame(300); }   // each long gap starts a new window
  assert.equal(m.level(), 0);
});

const mem = (init = {}) => { const d = { ...init }; return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; }, d }; };

test("store: kept per browser, ?quality= forces and is not saved over", () => {
  const s0 = mem();
  const a = createQualityStore({ storage: s0, key: "q", levels: L, asked: null });
  assert.equal(a.level, 0); assert.equal(a.forced, false);
  a.save(2);
  assert.equal(createQualityStore({ storage: s0, key: "q", levels: L, asked: null }).level, 2);
  const f = createQualityStore({ storage: s0, key: "q", levels: L, asked: "3" });
  assert.equal(f.level, 3); assert.equal(f.forced, true);
  f.save(0);
  assert.equal(s0.d.q, "2", "a forced level keeps the saved one");
  assert.equal(createQualityStore({ storage: mem({ q: "junk" }), key: "q", levels: L, asked: "9" }).level, 0);
  const broken = { getItem(){ throw new Error("blocked"); }, setItem(){ throw new Error("blocked"); } };
  const b = createQualityStore({ storage: broken, key: "q", levels: L, asked: null });
  assert.equal(b.level, 0); b.save(1);
});

test("wiring: the renderer's frames feed the monitor; a step is kept and applied; frame() is passed on as is", () => {
  let t = 0; const drawn = [], applied = [];
  const render = { frame: (...a) => drawn.push(a), mount(){}, other: 1 };
  const store = createQualityStore({ storage: mem(), key: "q", levels: L, asked: null });
  const q = wireQuality({ render, levels: L, store, now: () => t, monitor: mon(), apply: (s, n) => applied.push([s.dprCap, n]) });
  assert.equal(q.render.other, 1);
  const view = { v: 1 };
  for (let i = 0; i < 200; i++){ t += 40; q.render.frame(view, 0.5, { at: t }); }
  assert.deepEqual(drawn[0], [view, 0.5, { at: 40 }]);
  assert.deepEqual(applied[0], [1.5, 1]);
  assert.equal(q.level(), applied[applied.length - 1][1]);
  assert.equal(createQualityStore({ storage: mem(), key: "q", levels: L, asked: null }).level, 0, "another browser: its own");
  assert.deepEqual({ ...q.settings() }, { ...settingsOf(L, q.level()) });
});

test("wiring: a forced level (no monitor) never steps", () => {
  let t = 0; const applied = [];
  const store = createQualityStore({ storage: mem(), key: "q", levels: L, asked: "1" });
  const q = wireQuality({ render: { frame(){} }, levels: L, store, now: () => t, monitor: null, apply: () => applied.push(1) });
  for (let i = 0; i < 500; i++){ t += 80; q.render.frame({}, 0); }
  assert.deepEqual(applied, []); assert.equal(q.level(), 1);
});

test("surface: refit sizes the canvas again by the last box with the new dpr", () => {
  let d = 2, watched = null;
  const canvas = { width: 460, height: 640 };
  const s = createSurface({ canvas, box: {}, observe: (el, f) => { watched = f; return () => {}; }, dpr: () => d });
  s.refit();
  assert.equal(canvas.width, 460, "nothing seen yet: as it is");
  s.desktop(); watched({ width: 500, height: 300 });
  assert.equal(canvas.width, 1000);
  d = 1.25; s.refit();
  assert.deepEqual([canvas.width, canvas.height], [625, 375]);
});

test("lens: the quality's allow hides the blur without changing the player's switch", () => {
  const attrs = new Set();
  const body = { toggleAttribute: (n, on) => (on ? attrs.add(n) : attrs.delete(n)) };
  const root = { style: { setProperty(){} } };
  let blurOk = true;
  const store = { names: ["dim", "blur"], on: () => true, subscribe(){} };
  const l = mountLensLayers({ root, body, cfg: { effects: {}, vars: {}, middle: [0.5, 0.5], focusStep: 0.01 }, store, allow: (n) => n !== "blur" || blurOk });
  assert.ok(attrs.has("data-lens-blur"));
  blurOk = false; l.paint();
  assert.ok(!attrs.has("data-lens-blur")); assert.ok(attrs.has("data-lens-dim"));
});

test("the city's shadows by level: never sharper than the look's own map", async () => {
  const { shadowOf } = await import("../src/adapters/render-three-city/shadow-quality.js");
  assert.deepEqual(shadowOf(settingsOf(L, 0), 4096), { on: true, px: 4096, soft: true });
  assert.deepEqual(shadowOf(settingsOf(L, 1), 4096), { on: true, px: 2048, soft: false });
  assert.deepEqual(shadowOf(settingsOf(L, 1), 1024), { on: true, px: 1024, soft: false }, "a phone's 1024 stays");
  assert.equal(shadowOf(settingsOf(L, 3), 4096).on, false);
});

test("monitor: a 60 Hz screen that misses one frame in three steps down; a steady 50 Hz one holds", () => {
  const a = createQualityMonitor({ cfg: M, levels: L.length, level: 0 }), b = createQualityMonitor({ cfg: M, levels: L.length, level: 0 });
  const downs = [], holds = [];
  for (let i = 0; i < 900; i++) {   // mean gap 22.2 ms
    const got = a.frame(i % 3 === 0 ? 100 / 3 : 50 / 3); if (got !== null) downs.push(got);
    const held = b.frame(20); if (held !== null) holds.push(held);
  }
  assert.equal(downs[0], 1); assert.deepEqual(holds, []);
});
