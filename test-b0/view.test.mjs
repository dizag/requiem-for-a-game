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
const Core = await import("./fixtures/core.mjs");
const { buildView } = await import("../src/core/view.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const towersView = await import("../src/plugins/towers/view.js");
const patrolView = await import("../src/plugins/ghost-patrol/view.js");
const { areaCells } = await import("../src/plugins/ghost-patrol/index.js");
const { keyXY } = await import("../src/core/machine/util.js");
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
  for (const id of ["cl-pac-7-n2", "cq-weave-9"]){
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
  const w = worldAt("cl-pac-7-n2", 300);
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

test("view: cq-weave-9 at tick 300 has the 4 towers in plugins.towers", () => {
  const w = worldAt("cq-weave-9", 300);
  const v = buildView(w, 0, {});
  const t = v.plugins.towers;
  assert.ok(t, "towers entry");
  assert.equal(t.towers.length, 4);
  const list = w.layerState.towers.list;
  assert.deepEqual(t.towers, list.map(q => ({ x: (q.key / 1000) | 0, y: q.key % 1000, taken: q.taken, holder: q.holder, ready: w.energ.has(q.key) })));
  assert.equal(t.simMs, w.simMs);
  // the plugin draws its own towers: their cells leave the base energizers
  for (const q of list) assert.ok(v.energ.indexOf(q.key) < 0, "tower cell in view.energ");
  assert.ok(v.conquest && v.conquest.attempt === w.cq.attempt);
  // bombs spec Task 7 (intended spec change): the bombs plugin, last in
  // STD_PLUGINS (Ruling 2), now has a View entry in every STD world
  // artifacts T7: the bombs view moved to the artifacts plugin
  // maze tempo (spec 2026-12-06): the tempo plugin, last, has a View entry
  // in every conquest world
  assert.deepEqual(Object.keys(v.plugins), ["towers", "ghost-patrol", "ghost-position", "artifacts", "tempo"], "plugin order");   // owner 2026-12-08: POSITION
  assert.deepEqual(v.plugins.tempo, { pct: 100, next: null });
});

test("view: ghost-patrol entry carries the templated ghosts; show follows extras.panelOpen", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  const c0 = [...w.reach][0], center = [c0 % w.COLS, Math.floor(c0 / w.COLS)];   // owner 2026-12-08: round patrol
  assert.equal(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", center,
                               onDetect: "passive", range: 3 }), true);
  const shut = buildView(w, 0, {}).plugins["ghost-patrol"];
  assert.equal(shut.show, false);
  assert.deepEqual(shut.ghosts, [{ ghost: 0, ci: w.ghosts[0].ci, center, area: areaCells(w, center).map(k => keyXY(k)) }]);
  const open = buildView(w, 0, { panelOpen: true }).plugins["ghost-patrol"];
  assert.equal(open.show, true);
});

test("render-canvas2d: no NET or world. anywhere; imports nothing from src/core", () => {
  for (const f of fs.readdirSync(RENDER_DIR)){
    const src = fs.readFileSync(path.join(RENDER_DIR, f), "utf8");
    const lines = src.split("\n");
    lines.forEach((l, i) => assert.ok(!/NET|world\./.test(l), f + ":" + (i + 1) + ": " + l));
    // admin page Task 6: the adapter's own shared helpers (./draw.js) are
    // the only runtime import; the core stays typedefs via JSDoc only
    const specs = [...src.matchAll(/^\s*import\b[^"']*["']([^"']+)["']/gm)].map(m => m[1]);
    for (const sp of specs)
      assert.match(sp, /^\.\/[\w-]+\.js$/, f + ": imports " + sp + " (only the adapter's own files)");
  }
});

test("render-canvas2d: frame draws base layers, then plugins in plugin order, then actors", () => {
  // tick 200, not 300: the ghosts hunt since owner 2026-12-06 and catch the
  // scripted hero near tick 250 — a caught hero is not drawn
  const w = worldAt("cq-weave-9", 200);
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

test("render-canvas2d: real plugin views — towers drawn, patrol outline never on the maze (owner 2026-12-08)", () => {
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true });
  w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol", center: [[...w.reach][0] % w.COLS, Math.floor([...w.reach][0] / w.COLS)],   // owner 2026-12-08: round patrol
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
  assert.ok(!open.some(outline), "no outline with the panel open either: the plan shows it");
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

// ---- siege Task 20 (spec §7.3 "Рисуване"): towers in the holder's colour,
// the tower energizer only when it is there, heroes in distinct seat
// colours, a shielded hero blinks, fright only for a powered attacker

function ownedSeats(){
  const G = Core.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: 8, ghosts: G });
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}

test("view: siege towers expose holder (flags) and ready (towerBack -1); shield end ticks", () => {
  const w = ownedSeats();
  const s = w.layerState.siege, list = w.layerState.towers.list;
  s.flags[1] = -1; s.flags[2] = 5;
  s.towerBack[2] = w.tick + 600;
  s.shield[3] = w.tick + 60;
  const v = buildView(w, 0, {});
  assert.ok(v.siege, "owned: a siege entry");
  assert.deepEqual(v.siege.towers, list.map((q, i) => ({
    x: (q.key / 1000) | 0, y: q.key % 1000, holder: s.flags[i], ready: s.towerBack[i] === -1 })));
  assert.equal(v.siege.towers[1].holder, -1);
  assert.equal(v.siege.towers[2].holder, 5);
  assert.equal(v.siege.towers[2].ready, false);
  assert.equal(v.siege.towers[0].ready, true);
  assert.deepEqual(v.siege.shield, s.shield);
  assert.ok(Object.isFrozen(v.siege.towers[0]));
  assert.notEqual(v.siege.shield, s.shield, "a copy, not the layer's array");
  assert.deepEqual(v.heroes.map(h => h.ci), [0, 1, 2, 3, 4, 5, 6, 7], "colour index = seat");
  // outside owned: no siege entry (the conquest world carries the layer too)
  assert.equal(buildView(Core.createWorld({ seed: 9, mode: "conquest" }), 0, {}).siege, null);
  assert.equal(buildView(worldAt("cq-weave-9", 10), 0, {}).siege, null);
});

test("view: buildView is a pure read of an owned world (tickHash unchanged)", () => {
  const w = ownedSeats();
  const h0 = w.tickHash(), sums = JSON.stringify(w.layerSums());
  buildView(w, 0, {}); buildView(w, 3, { panelOpen: true });
  assert.equal(w.tickHash(), h0);
  assert.equal(JSON.stringify(w.layerSums()), sums);
});

test("assets-pixelnight: 8 distinct seat colours (the first 6 = player), a neutral tower grey", () => {
  const a = loadAssets(PIXEL_NIGHT);
  const seat = [...a.get("palette").seat];
  assert.equal(seat.length, 8);
  assert.equal(new Set(seat).size, 8, "distinct");
  assert.deepEqual(seat.slice(0, 6), [...a.get("palette").player]);
  const neutral = a.get("tower").neutral;
  assert.ok(neutral && !seat.includes(neutral));
  // the gates' cyan window (theme.js): no new colour may fall in it
  for (const c of [...seat.slice(6), neutral]){
    const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    assert.ok(!(r >= 50 && r <= 100 && g > 190 && b > 235), c);
  }
});

test("render-canvas2d: siege towers in the holder's colour, energizer only when ready", () => {
  const w = ownedSeats();
  const s = w.layerState.siege;
  s.flags[0] = -1; s.flags[1] = 6; s.flags[2] = 0;
  s.towerBack[1] = w.tick + 600;                      // tower 1: energizer gone
  // maps are data: the map's own energizers share the tower core's colour;
  // none near the towers here, so only tower cores are counted
  w.energ.clear();
  const tw = w.layerState.towers.list;
  const log = [];
  const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT), views: { towers: towersView } });
  // a canvas big enough that the anchor sees the whole maze
  r.mount({ width: 4000, height: 4000, dataset: {}, getContext: () => stubCtx(log) });
  // the renderer draws the towers within R cells of my hero: stand on tower 0
  const h = w.heroes[0];
  h.x = ((tw[0].key / 1000) | 0) * w.SCALE; h.y = (tw[0].key % 1000) * w.SCALE;
  const v = buildView(w, 0, {});
  r.frame(v, 0);
  const P = PIXEL_NIGHT;
  const fills = log.filter(e => e[0] === "=strokeStyle" || e[0] === "=fillStyle").map(e => e[1]);
  assert.ok(fills.includes(P.tower.neutral), "a neutral tower in grey");
  // tower 0 (neutral, ready) is drawn with its energizer core
  const cores = log.filter(e => e[0] === "=fillStyle" && e[1] === P.tower.core).length;
  assert.ok(cores >= 1, "the ready tower's energizer");
  // with every tower energizer gone, no tower core is drawn
  for (let i = 0; i < 4; i++) s.towerBack[i] = w.tick + 600;
  const log2 = [];
  r.mount({ width: 4000, height: 4000, dataset: {}, getContext: () => stubCtx(log2) });
  r.frame(buildView(w, 0, {}), 0);
  assert.equal(log2.filter(e => e[0] === "=fillStyle" && e[1] === P.tower.core).length, 0,
               "no tower energizer while towerBack is set");
  assert.ok(!log2.some(e => e[0] === "=strokeStyle" && e[1] === P.palette.seat[6]));
  // tower 0 taken by seat 6: its ring and pennant in seat 6's colour, no grey
  s.flags[0] = 6;
  const log3 = [];
  r.mount({ width: 4000, height: 4000, dataset: {}, getContext: () => stubCtx(log3) });
  r.frame(buildView(w, 0, {}), 0);
  assert.ok(log3.some(e => e[0] === "=strokeStyle" && e[1] === P.palette.seat[6]), "ring");
  assert.ok(log3.some(e => e[0] === "=fillStyle" && e[1] === P.palette.seat[6]), "pennant");
  assert.ok(!log3.some(e => e[0] === "=strokeStyle" && e[1] === P.tower.neutral), "no grey");
});

test("render-canvas2d: owned heroes in seat colours; a shielded hero blinks", () => {
  const w = ownedSeats();
  const me = w.heroes[0];
  // seat 7 stands next to me, alive, unpowered
  const o = w.heroes[7];
  o.x = me.x + w.SCALE; o.y = me.y; o.alive = true; o.pow = 0;
  for (let i = 1; i < 7; i++) w.heroes[i].alive = false;
  const run = (shieldEnd, simMs) => {
    w.layerState.siege.shield[7] = shieldEnd;
    const log = [];
    const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT) });
    r.mount(stubCanvas(log));
    r.frame({ ...buildView(w, 0, {}), simMs }, 0);
    return log;
  };
  const seat7 = PIXEL_NIGHT.palette.seat[7];
  const plain = run(0, 0);
  assert.ok(plain.some(e => e[0] === "=fillStyle" && e[1] === seat7), "seat 7 in its own colour");
  assert.ok(!plain.some(e => e[0] === "=globalAlpha" && e[1] < 1), "no blink without a shield");
  // shielded: always see-through, and the see-through level blinks between two phases
  const t = w.tick + 60;
  const alphas = [0, 64, 128, 192].map(ms => Math.min(...run(t, ms).filter(e => e[0] === "=globalAlpha").map(e => e[1])));
  assert.ok(alphas.every(a => a < 1), JSON.stringify(alphas));
  assert.equal(new Set(alphas).size, 2, JSON.stringify(alphas));
});

test("render-canvas2d: owned — the owner's power never paints the ghosts frightened", () => {
  const w = ownedSeats();
  for (let i = 1; i < 8; i++) w.heroes[i].alive = false;
  w.heroes[0].pow = 5000;                              // the owner at its own tower
  const frightened = me => {
    const log = [];
    const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT) });
    r.mount({ width: 4000, height: 4000, dataset: {}, getContext: () => stubCtx(log) });
    r.frame(buildView(w, me, {}), 0);
    return log.some(e => e[0] === "=fillStyle" &&
      (e[1] === PIXEL_NIGHT.ghost.frightA || e[1] === PIXEL_NIGHT.ghost.frightB));
  };
  assert.equal(frightened(0), false, "the owner's view");
  w.heroes[2].alive = true; w.heroes[2].pow = 5000;
  assert.equal(frightened(2), true, "a powered attacker's view");
});
