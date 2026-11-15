// view.test.mjs — B0 Task 13: the View (src/core/view.js buildView), the
// render port's 2D canvas adapter and the "Pixel night" assets adapter.
// The View is a plain frozen data snapshot (no functions, nothing shared with
// the world); plugin entries come from each plugin's pure viewData hook; the
// canvas adapter never reads the world, the net or globals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("../src/core/index.js");
const { buildView } = await import("../src/core/view.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const towersView = await import("../src/plugins/towers/view.js");
const patrolView = await import("../src/plugins/ghost-patrol/view.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const RENDER_DIR = path.join(ROOT, "src/adapters/render-canvas2d");

function worldAt(id, ticks){
  const sc = scenarios.find(s => s.id === id);
  return runScenario(Core, { ...sc, ticks }).world;
}

// every value reachable from v: no function, no object shared with w, frozen
function walk(v, seen, visit){
  if (v === null || typeof v !== "object"){ visit(v); return; }
  if (seen.has(v)) return;
  seen.add(v); visit(v);
  for (const k of Object.keys(v)) walk(v[k], seen, visit);
}
function worldObjects(w){
  const s = new Set();
  const add = o => { if (o && typeof o === "object" && !s.has(o)){ s.add(o);
    for (const k of Object.keys(o)) add(o[k]); } };
  add(w); add(w.layerState);
  return s;
}

// a 2D context stub that records calls (and property writes) in order
function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      if (k === "createRadialGradient") return () => ({ addColorStop(){} });
      if (k === "measureText") return t => ({ width: String(t).length * 7 });
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
function stubCanvas(log){
  return { width: 460, height: 640, dataset: {}, getContext: () => stubCtx(log) };
}

test("view: plain frozen data — structured-clones, no function, nothing shared with the world", () => {
  for (const id of ["cl-gen-7-n2", "cq-gen-9"]){
    const w = worldAt(id, 300);
    const v = buildView(w, 1 % w.nHeroes, { net: { dead: false, watch: false }, camera: { angle: 0.5 } });
    const clone = structuredClone(v);
    assert.deepEqual(clone, JSON.parse(JSON.stringify(v)), id + ": the view survives a clone and JSON");
    const ws = worldObjects(w);
    walk(v, new Set(), x => {
      assert.notEqual(typeof x, "function", id + ": a function in the view");
      if (x && typeof x === "object"){
        assert.ok(!ws.has(x), id + ": the view shares an object with the world");
        assert.ok(Object.isFrozen(x), id + ": not frozen");
        const proto = Object.getPrototypeOf(x);
        assert.ok(proto === Object.prototype || proto === Array.prototype,
                  id + ": not a plain object/array");
      }
    });
  }
});

test("view: holds what pac-render.js read from world, NET and HERO, plus heading and camera", () => {
  const w = worldAt("cl-gen-7-n2", 300);
  const me = 1;
  const v = buildView(w, me, { net: { dead: true, watch: false, lobby: false }, camera: { angle: 1.25 } });
  assert.equal(v.me, me);
  assert.equal(v.cols, w.COLS); assert.equal(v.rows, w.ROWS);
  assert.deepEqual(v.maze, Array.from(w.maze));
  assert.deepEqual(v.dots, [...w.dots]);
  assert.equal(v.dots0, w.dots0);
  assert.deepEqual(v.energ, [...w.energ]);
  assert.equal(v.state, w.state); assert.equal(v.msg, w.msg);
  assert.equal(v.simMs, w.simMs); assert.equal(v.tick, w.tick);
  assert.equal(v.nHeroes, w.nHeroes); assert.equal(v.mode, "classic");
  assert.equal(v.heroes.length, w.heroes.length);
  assert.equal(v.heroes[me].x, w.heroes[me].x / 1000, "positions in cells");
  assert.equal(v.heroes[me].camTarget, w.heroes[me].camTarget);
  assert.equal(v.heading, w.heroes[me].h, "heading = my hero's direction");
  assert.equal(v.ghosts.length, w.ghosts.length);
  assert.deepEqual(v.ghosts.map(g => g.ci), w.ghosts.map(g => g.ci));
  assert.deepEqual(v.net, { dead: true, watch: false, lobby: false });
  assert.deepEqual(v.camera, { angle: 1.25 });
  assert.equal(v.conquest, null, "classic has no conquest block");
  assert.equal(v.plugins.towers, undefined, "classic: no towers entry");
  // defaults when extras is left out
  const d = buildView(w, 0);
  assert.equal(d.net, null, "no extras.net = solo, no net (the old typeof NET test)");
  assert.deepEqual(d.camera, { angle: w.heroes[0].camTarget });
  assert.equal(d.plugins["ghost-patrol"].show, false);
});

test("view: cq-gen-9 at tick 300 has the 4 towers in plugins.towers", () => {
  const w = worldAt("cq-gen-9", 300);
  const v = buildView(w, 0, {});
  const t = v.plugins.towers;
  assert.ok(t, "towers entry");
  assert.equal(t.towers.length, 4);
  const list = w.layerState.towers.list;
  assert.deepEqual(t.towers, list.map(q => ({ x: (q.key / 1000) | 0, y: q.key % 1000, taken: q.taken })));
  assert.equal(t.simMs, w.simMs);
  // the plugin draws its own towers: their cells leave the base energizers
  for (const q of list) assert.ok(v.energ.indexOf(q.key) < 0, "tower cell in view.energ");
  assert.ok(v.conquest && v.conquest.attempt === w.cq.attempt);
  assert.deepEqual(Object.keys(v.plugins), ["towers", "ghost-patrol"], "plugin order");
});

test("view: ghost-patrol entry carries the templated ghosts; show follows extras.panelOpen", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  const region = [0, 0, w.COLS - 1, w.ROWS - 1];
  const r = w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", region,
                            onDetect: "passive", range: 3 });
  assert.ok(r.ok, JSON.stringify(r));
  const shut = buildView(w, 0, {}).plugins["ghost-patrol"];
  assert.equal(shut.show, false);
  assert.deepEqual(shut.ghosts, [{ ghost: 0, ci: w.ghosts[0].ci, region }]);
  const open = buildView(w, 0, { panelOpen: true }).plugins["ghost-patrol"];
  assert.equal(open.show, true);
});

test("render-canvas2d: no NET or world. anywhere; imports nothing from src/core", () => {
  for (const f of fs.readdirSync(RENDER_DIR)){
    const src = fs.readFileSync(path.join(RENDER_DIR, f), "utf8");
    const lines = src.split("\n");
    lines.forEach((l, i) => assert.ok(!/NET|world\./.test(l), f + ":" + (i + 1) + ": " + l));
    assert.ok(!/^\s*import\b/m.test(src), f + ": no runtime import (core typedefs via JSDoc only)");
  }
});

test("render-canvas2d: frame draws base layers, then plugins in plugin order, then actors", () => {
  const w = worldAt("cq-gen-9", 300);
  const log = [];
  const spy = id => ({ draw2d(ctx, view, theme){
    log.push(["plugin:" + id, view, theme]);
  } });
  const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT),
                             views: { "ghost-patrol": spy("ghost-patrol"), towers: spy("towers") } });
  r.mount(stubCanvas(log));
  const v = buildView(w, 0, {});
  r.frame(v, 0);
  const at = pred => log.findIndex(pred);
  const wall = at(e => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.wall.body);
  const dot = at(e => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.dot.fill);
  const pt = at(e => e[0] === "plugin:towers");
  const pg = at(e => e[0] === "plugin:ghost-patrol");
  const hero = at(e => e[0] === "=shadowColor" && e[1] === PIXEL_NIGHT.hero.glow);   // my hero
  assert.ok(wall >= 0 && dot >= 0 && pt >= 0 && pg >= 0 && hero >= 0, JSON.stringify([wall, dot, pt, pg, hero]));
  assert.ok(wall < pt && dot < pt, "plugins after the base layers");
  assert.ok(pt < pg, "plugins in plugin order (towers, then ghost-patrol)");
  assert.ok(pg < hero, "actors on top of the plugin layer");
  assert.equal(log[pt][1], v.plugins.towers, "a plugin gets its own entry");
  assert.equal(log[pt][2].cell, 34);
  assert.equal(log[pt][2].core, PIXEL_NIGHT.tower.core);
  r.dispose();
  const n = log.length;
  r.frame(v, 0);
  assert.equal(log.length, n, "a disposed renderer draws nothing");
});

test("render-canvas2d: real plugin views — towers drawn, patrol outline only while the panel is open", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", region: [0, 0, w.COLS - 1, w.ROWS - 1],
                  onDetect: "passive", range: 3 });
  const draws = panelOpen => {
    const log = [];
    const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT),
                               views: { towers: towersView, "ghost-patrol": patrolView } });
    r.mount(stubCanvas(log));
    r.frame(buildView(w, 0, { panelOpen }), 0);
    return log;
  };
  const shut = draws(false), open = draws(true);
  const outline = e => e[0] === "strokeRect" && e[1] === -17 && e[2] === -17;
  assert.ok(!shut.some(outline), "no outline while shut");
  const ghostCol = PIXEL_NIGHT.palette.ghost[w.ghosts[0].ci % 6];
  const i = open.findIndex(e => e[0] === "=strokeStyle" && e[1] === ghostCol);
  assert.ok(i >= 0, "outline in the ghost's colour");
  assert.ok(open.slice(i).some(outline),
            "outline along the region's outer cell edges");
});

test("assets-pixelnight: every named asset and the palette; unknown names throw", () => {
  const a = loadAssets(PIXEL_NIGHT);
  for (const n of ["wall", "dot", "energizer", "hero", "ghost", "tower", "bg", "palette"])
    assert.ok(a.get(n), n);
  assert.throws(() => a.get("nope"), /assets: unknown asset nope/);
  // the "Pixel night" values from pac-render.js / sim.js
  assert.equal(a.get("wall").body, "#2d5476");
  assert.equal(a.get("bg").fill, "#0b1826");
  assert.equal(a.get("dot").fill, "#ffd94a");
  assert.deepEqual([...a.get("palette").player], ["#ffd94a", "#4ad9ff", "#ff5ad9", "#7dff5a", "#ffd9c0", "#5affc8"]);
  assert.deepEqual([...a.get("palette").ghost], ["#ff3b30", "#2f6bff", "#bf4d84", "#00b3c8", "#ff9d2e", "#d0d8e8"]);
  assert.ok(Object.isFrozen(a.get("wall")));
  // a manifest is data: another one swaps the look
  const b = loadAssets({ ...PIXEL_NIGHT, wall: { ...PIXEL_NIGHT.wall, body: "#123456" } });
  assert.equal(b.get("wall").body, "#123456");
});

test("core view.js stays pure: no DOM, no Date, no Math.random", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/core/view.js"), "utf8")
    .replace(/\/\/.*$/gm, "");
  assert.ok(!/\bdocument\b|\bwindow\b|\bDate\b|Math\.random/.test(src));
});
