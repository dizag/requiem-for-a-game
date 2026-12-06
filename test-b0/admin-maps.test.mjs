// admin-maps.test.mjs — admin page Task 6: the maps section's model
// (src/app/admin/maps.js). mapFacts counts what the world built from a map
// holds; the counts must equal the map text read by the legend of
// src/config/maps.json (maps are data). loadMaps fetches every map the
// config names. No DOM, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mapFacts, mapMarks, cardWorld, loadMaps } from "../src/app/admin/maps.js";
import { SIEGE_SEATS } from "../src/plugins/siege/index.js";

const MAPS = JSON.parse(fs.readFileSync(new URL("../src/config/maps.json", import.meta.url), "utf8"));
const text = (name) => fs.readFileSync(new URL("../mazes/" + name + ".txt", import.meta.url), "utf8");

// the map's cells by legend kind, read straight from the text: kind -> [[x, y]]
function cellsByKind(t){
  const rows = t.split("\n").map(r => r.replace(/\r$/, "")).filter(r => r.trim() !== "" && r[0] !== ";");
  const out = {};
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    const k = MAPS.legend[c];
    (out[k] = out[k] || []).push([x, y]);
  }));
  return { cols: Math.max(...rows.map(r => r.length)), rows: rows.length, of: (k) => out[k] || [] };
}

for (const [name, cols, rows] of [["pacman-28x31", 28, 31], ["weave-50x70", 50, 70]]){
  test("mapFacts " + name + ": size and counts equal the map text read by the legend", () => {
    const m = cellsByKind(text(name));
    const f = mapFacts(cardWorld(text(name)));
    assert.equal(f.cols, cols);
    assert.equal(f.rows, rows);
    assert.equal(f.cols, m.cols);
    assert.equal(f.rows, m.rows);
    assert.equal(f.towers, m.of("tower").length);
    assert.ok(f.towers > 0, "the map has towers");
    assert.equal(f.portals, m.of("portal").length);
    assert.equal(f.dots, m.of("dot").length);
    // a tower cell holds an energizer too (src/core/sim.js LAYOUT_KIND)
    assert.equal(f.energizerCells, m.of("energizer").length + m.of("tower").length);
    assert.equal(f.heroSeats, SIEGE_SEATS);
  });

  test("mapMarks " + name + ": the nest, the hero start and the towers are the map's own cells", () => {
    const m = cellsByKind(text(name));
    const k = mapMarks(cardWorld(text(name)));
    const sorted = (a) => a.map(String).sort();
    assert.deepEqual(sorted(k.house), sorted(m.of("ghostStart")));
    assert.deepEqual(sorted(k.towers), sorted(m.of("tower")));
    assert.deepEqual(sorted(k.energ), sorted([...m.of("energizer"), ...m.of("tower")]));
    assert.equal(k.starts.length, SIEGE_SEATS);
    assert.deepEqual(k.starts[0], m.of("heroStart")[0], "seat 1 starts on the P cell");
  });
}

const okFetch = (files) => async (url) => {
  const f = url.replace(/^mazes\//, "");
  return Object.hasOwn(files, f)
    ? { ok: true, status: 200, text: async () => files[f] }
    : { ok: false, status: 404, text: async () => "" };
};

test("loadMaps: every map of maps.json, with its file, aliases and text; exactly one default", async () => {
  const files = { "pacman-28x31.txt": "﻿" + text("pacman-28x31"), "weave-50x70.txt": text("weave-50x70") };
  const asked = [];
  const list = await loadMaps(async (url, o) => { asked.push(url); return okFetch(files)(url, o); });
  assert.deepEqual(list.map(m => m.name).sort(), ["pacman-28x31", "pacman-28x31-portals", "weave-50x70", "weave-50x70-portals"]);
  assert.deepEqual(asked.sort(), ["mazes/pacman-28x31-portals.txt", "mazes/pacman-28x31.txt",
                                  "mazes/weave-50x70-portals.txt", "mazes/weave-50x70.txt"]);
  assert.equal(list.filter(m => m.isDefault).length, 1);
  assert.equal(list.find(m => m.isDefault).name, MAPS.default);
  const pac = list.find(m => m.name === "pacman-28x31");
  assert.equal(pac.file, "pacman-28x31.txt");
  assert.deepEqual(pac.aliases, ["pacman"]);
  assert.equal(pac.layout, text("pacman-28x31"), "the BOM is dropped");
  assert.deepEqual(list.find(m => m.name === "weave-50x70").aliases, ["weave"]);
});

test("loadMaps: a map that does not load has layout null (the others still load)", async () => {
  const list = await loadMaps(okFetch({ "weave-50x70.txt": text("weave-50x70") }));
  assert.equal(list.length, 4);
  assert.equal(list.find(m => m.name === "pacman-28x31").layout, null);
  assert.equal(typeof list.find(m => m.name === "weave-50x70").layout, "string");
  const thrown = await loadMaps(async () => { throw new Error("offline"); });
  assert.deepEqual(thrown.map(m => m.layout), [null, null, null, null]);
});

test("loadMaps: every world-square form (src/config/world.json) is there, so the admin can watch a square's room (owner 2026-12-06)", async () => {
  const WORLD = JSON.parse(fs.readFileSync(new URL("../src/config/world.json", import.meta.url), "utf8"));
  const list = await loadMaps(okFetch({}));
  for (const f of WORLD.forms){
    const m = list.find(x => x.name === f.map);
    assert.ok(m, f.map);
    assert.equal(m.file, f.map + ".txt");
    assert.equal(m.isDefault, false);
  }
});

// ---- the whole-map renderer (src/adapters/render-canvas2d/whole.js) ----

const { createWholeMap } = await import("../src/adapters/render-canvas2d/whole.js");
const { loadAssets } = await import("../src/adapters/assets-pixelnight/theme.js");
const { buildView } = await import("../src/core/view.js");

function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
const stubCanvas = (log, width, height) => ({ width, height, dataset: {}, getContext: () => stubCtx(log) });

test("createWholeMap: the render port plus setNames / setMarks; the maze fits the surface", () => {
  const w = cardWorld(text("weave-50x70"));
  const v = buildView(w, 0, { commander: true });
  const log = [];
  const r = createWholeMap({ canvas: stubCanvas(log, 280, 392), assets: loadAssets(), t: (k, a) => k + ":" + a.n });
  for (const f of ["mount", "frame", "dispose", "toScreen", "setNames", "setMarks"])
    assert.equal(typeof r[f], "function", f);
  // cell = floor(min(280/50, 392/70)) = 5; the maze is centred: ox = 15, oy = 21
  assert.deepEqual(r.toScreen(v, 0, 0), [17.5, 23.5]);
  assert.deepEqual(r.toScreen(v, 49, 69), [262.5, 368.5]);
  r.setMarks(mapMarks(w));
  r.setNames(["ANA"]);
  r.frame(v, 0);
  const texts = log.filter(e => e[0] === "fillText").map(e => e[1]);
  assert.deepEqual(texts, ["ANA", ...Array.from({ length: SIEGE_SEATS - 1 }, (_, i) => "admin.maps.seat:" + (i + 2))]);
  assert.ok(log.some(e => e[0] === "scale" && e[1] === 5 / 34), "world space scaled to the fitted cell");
  r.dispose();
  const n = log.length;
  r.frame(v, 0);
  assert.equal(log.length, n, "no surface: nothing drawn");
});

test("createWholeMap: every ghost of the View is drawn (one eye pair each)", () => {
  const w = cardWorld(text("pacman-28x31"));
  const v = buildView(w, 0, { commander: true });
  const log = [];
  const r = createWholeMap({ canvas: stubCanvas(log, 280, 310), assets: loadAssets() });
  r.frame(v, 0);
  const eyes = log.filter((e, i) => e[0] === "=fillStyle" && e[1] === loadAssets().get("ghost").eye).length;
  assert.ok(v.ghosts.length > 0);
  assert.equal(eyes, v.ghosts.length);
});

test("factRows: the size first, then every count, each with an admin.maps.fact.* label", async () => {
  const { factRows } = await import("../src/app/admin/maps.js");
  const { KEYS } = await import("../src/lang/index.js");
  const f = mapFacts(cardWorld(text("pacman-28x31")));
  const rows = factRows(f);
  assert.deepEqual(rows[0], { key: "admin.maps.fact.size", value: "28 × 31" });
  assert.deepEqual(rows.slice(1).map(r => r.value), [f.towers, f.portals, f.dots, f.energizerCells, f.heroSeats]);
  for (const r of rows) assert.ok(KEYS.includes(r.key), r.key);
});

// ---- fix round 1 ----

const { PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const { CELL: TERRAIN } = await import("../src/core/layers/terrain.js");

test("createWholeMap: a portal cell (the core's terrain value) is filled in the theme's portal colour", () => {
  const w = cardWorld(text("pacman-28x31"));
  const v0 = buildView(w, 0, { commander: true });
  const maze = v0.maze.slice();
  const open = [];
  for (let i = 0; i < maze.length && open.length < 3; i++) if (maze[i] === TERRAIN.OPEN) open.push(i);
  for (const i of open) maze[i] = TERRAIN.PORTAL;
  const v = { ...v0, maze };
  const log = [];
  const r = createWholeMap({ canvas: stubCanvas(log, 280, 310), assets: loadAssets(), portal: TERRAIN.PORTAL });
  r.frame(v, 0);
  let fill = null, n = 0;
  for (const e of log){
    if (e[0] === "=fillStyle") fill = e[1];
    if (e[0] === "fillRect" && fill === PIXEL_NIGHT.mark.portal) n++;
  }
  assert.equal(n, open.length, "one portal fill per portal cell");
  const none = [];
  createWholeMap({ canvas: stubCanvas(none, 280, 310), assets: loadAssets(), portal: TERRAIN.PORTAL }).frame(v0, 0);
  assert.ok(!none.some(e => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.mark.portal), "no portal, no portal colour");
});

test("createWholeMap: the hero label's font scales with the cell, floored, by the theme's numbers", () => {
  const L = PIXEL_NIGHT.label;
  const fontOf = (name, W, H) => {
    const w = cardWorld(text(name));
    const log = [];
    createWholeMap({ canvas: stubCanvas(log, W, H), assets: loadAssets() }).frame(buildView(w, 0, { commander: true }), 0);
    return log.filter(e => e[0] === "=font").map(e => e[1]).pop();
  };
  const px = (cell) => Math.max(L.minPx, Math.min(L.maxPx, Math.round(cell * L.perCell)));
  assert.ok(fontOf("weave-50x70", 280, 392).includes(" " + px(5) + "px "), "cell 5");
  assert.ok(fontOf("pacman-28x31", 300, 420).includes(" " + px(10) + "px "), "cell 10");
  assert.equal(px(1), L.minPx, "a floor");
  assert.ok(px(5) < px(10), "it scales");
});
