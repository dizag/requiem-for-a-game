// artifacts-view.test.mjs — artifacts plan Task 11 (ported from
// artifacts-bombs-view, itself from bombs-view): what the player sees of the
// artifacts. view.js viewData(w, heroId) lists my pack (type, icon, count,
// time left of the current piece and its full time, shield points), the
// selected slot, my hp and the most hp, the floor piles by sprite, the
// heroes whose selected slot is a shield (the halo), the recent jumps
// (w.artFx, a view note outside every hash), and the bombs and flames;
// it only reads the world. The Pixel Night table draws every catalog icon
// and sprite (an unknown name: the box). Every type has its en and bg
// text. The HUD's tests are in artifacts-hud.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const plugin = (await import("../src/plugins/artifacts/index.js")).default;
const { artOf, packOf, setPack } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { buildView } = await import("../src/core/view.js");
const view = await import("../src/plugins/artifacts/view.js");
const { DRAW, spriteOf } = await import("../src/adapters/assets-pixelnight/artifacts.js");
const { PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const { INTENT } = await import("../src/core/units.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");
const en = (await import("../src/lang/en.js")).default;
const bg = (await import("../src/lang/bg.js")).default;
const { keyOf: key } = await import("../src/core/machine/util.js");

const USE = INTENT.indexOf("use");

function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  return w;
}

// a canvas 2d context that records every call and set
function recCtx(log = []){
  return new Proxy({ log }, {
    get: (o, k) => (k === "log" ? o.log : (...a) => { log.push([k, ...a]); }),
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
}

test("viewData lists pack with sel and time", () => {
  const w = world({ nHeroes: 2 });
  const s = artOf(w), h = w.heroes[0];
  const p = packOf(w, h);
  addTo(p, CATALOG, "bombs", 2);
  addTo(p, CATALOG, "shield", 1);
  addTo(p, CATALOG, "speed", 2);
  p[1].hp = 3;
  p[1].on = true;                                     // turned on: a halo
  p[2].left = 7;
  s.sel[h.id] = 1;
  s.floor.length = 0;                                 // the start's own pile
  s.floor.push({ key: key(3, 4), type: "jump", count: 1, left: null, hp: null });
  s.bombs.push({ id: 0, key: key(5, 6), fuse: 7, by: 0 });
  s.flames.push({ id: 0, key: key(6, 6), left: 2, by: 0 });
  h.hp = 4;
  const sums = JSON.stringify(w.layerSums()), hash = w.tickHash();
  const d = view.viewData(w, 0);
  assert.equal(JSON.stringify(w.layerSums()), sums, "viewData does not touch the layers");
  assert.equal(w.tickHash(), hash, "nor the tick hash");
  const T = CATALOG.types;
  assert.deepEqual(d.pack, [
    { type: "bombs", icon: "bomb", count: 2, left: null, full: null, hp: null, on: false },
    { type: "shield", icon: "shield", count: 1, left: T.shield.durTicks, full: T.shield.durTicks, hp: 3,
      on: true },
    { type: "speed", icon: "boots", count: 2, left: 7, full: T.speed.durTicks, hp: null, on: false },
  ]);
  assert.equal(d.sel, 1);
  assert.equal(d.hp, 4);
  assert.equal(d.hpMax, w.numbers.HERO_HP_MAX);
  assert.deepEqual(d.floor, [{ x: 3, y: 4, sprite: "spring" }]);
  assert.deepEqual(d.bombs, [{ x: 5, y: 6, fuse: 7 }]);
  assert.deepEqual(d.flames, [{ x: 6, y: 6 }]);
  assert.deepEqual(d.shielded, [0], "the selected shield: a halo");
  assert.deepEqual(d.jumps, []);
  assert.equal(view.viewData(w, 1).pack.length, 0, "the other hero's pack is its own");
  assert.equal(s.pack[1], undefined, "no entry made for a hero with none");
  s.sel[h.id] = 9;
  assert.equal(view.viewData(w, 0).sel, 2, "sel past the end is clamped");
  assert.deepEqual(view.viewData(w, 0).shielded, [], "speed selected: no halo");
  assert.deepEqual(view.viewData(w, 0).fast, [], "speed selected but off: not fast");
  s.pack[h.id][2].on = true;
  assert.deepEqual(view.viewData(w, 0).fast, [0], "speed on: fast (the 3D trail)");
  s.pack[h.id][2].on = false;
  assert.deepEqual(buildView(w, 0, {}).plugins.artifacts, view.viewData(w, 0), "the View carries my entry");
  assert.deepEqual(buildView(w, 1, {}).plugins.artifacts.pack, [], "seat 1 sees its own pack");
  assert.equal(plugin.viewData({ layerState: {} }), null, "no layer: null");
});

test("a jump is a last-tick note outside every hash", () => {
  const w = world({ plugins: STD_PLUGINS });
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const h = w.heroes[0];
  setPack(w, h, [{ type: "jump", count: 2, left: null, hp: null }]);
  h.x = 9000; h.y = 27000; h.h = 0; h.want = 0;       // (9,27) north, a wall at (9,26)
  w.stepTick([USE]);
  const d = view.viewData(w, 0);
  assert.equal(d.jumps.length, 1);
  assert.deepEqual({ ...d.jumps[0], tick: 0 }, { id: 0, x0: 9, y0: 27, x1: 9, y1: 25, tick: 0 });
  assert.equal(d.jumps[0].tick, w.tick - 1);
  const ser = JSON.stringify(w.serialize());
  assert.ok(!ser.includes("artFx"), "not serialized");
  const hash = w.tickHash(), sums = JSON.stringify(w.layerSums());
  w.artFx = null;
  assert.equal(w.tickHash(), hash, "not in tickHash");
  assert.equal(JSON.stringify(w.layerSums()), sums, "not in the layer sums");
  const keep = CATALOG.view.jumpKeepTicks;
  w.artFx = { jumps: [{ id: 0, x0: 1, y0: 1, x1: 1, y1: 3, tick: w.tick - keep - 1 }] };
  assert.deepEqual(view.viewData(w, 0).jumps, [], "a note older than the window is gone");
  w.artFx.jumps[0].tick = w.tick - keep;
  assert.equal(view.viewData(w, 0).jumps.length, 1, "a note inside the window stays");
});

test("draw2d draws bombs and flames on a recording context", () => {
  const ctx = recCtx();
  const v = { bombs: [{ x: 1, y: 2, fuse: 5 }], flames: [{ x: 3, y: 3 }], floor: [{ x: 4, y: 4, sprite: "bolt" }] };
  view.draw2d(ctx, v, { cell: 20 });
  const calls = k => ctx.log.filter(e => e[0] === k);
  assert.equal(calls("arc").length, 3, "one bomb: the ball, its rim, the fuse's spark");
  assert.equal(calls("stroke").length, 2, "the rim and the fuse");
  assert.equal(calls("fillRect").length, 2, "two flame bars (the piles are the renderer's)");
  assert.doesNotThrow(() => view.draw2d(ctx, null, { cell: 20 }));
});

test("every catalog icon and sprite has a drawing or falls back", () => {
  for (const name of CATALOG.names){
    const row = CATALOG.types[name];
    for (const n of [row.icon, row.sprite]){
      assert.equal(typeof DRAW[n], "function", name + ": " + n);
      assert.equal(spriteOf(n), DRAW[n]);
      const ctx = recCtx();
      DRAW[n](ctx, 10, 10, 20, PIXEL_NIGHT.art);
      assert.ok(ctx.log.length > 0, n + " draws");
    }
  }
  for (const n of ["bomb", "bombBox", "shield", "boots", "bolt", "spring", "heart", "box"])
    assert.equal(typeof DRAW[n], "function", n);
  assert.equal(spriteOf("nope"), DRAW.box, "an unknown name: the box");
  assert.ok(Object.isFrozen(DRAW));
});

test("every type has en and bg text", () => {
  for (const name of CATALOG.names){
    assert.ok(en["art." + name], "en art." + name);
    assert.ok(bg["art." + name], "bg art." + name);
  }
  for (const k of ["hud.hp", "hud.pack", "shop.bomb"]){
    assert.ok(en[k], "en " + k); assert.ok(bg[k], "bg " + k);
  }
  // the admin page is English only (bg has no admin.* keys)
  assert.match(en["admin.maps.key.bombs"], /artifact/);
  assert.ok(!("hud.bombs" in en) && !("hud.bombs" in bg), "the bombs line is gone");
});

test("the renderer draws piles by sprite, halos and a 6-frame jump arc", async () => {
  const D = await import("../src/adapters/render-canvas2d/draw.js");
  const T = { art: PIXEL_NIGHT.art };
  const art = { floor: [{ x: 1, y: 1, sprite: "spring" }, { x: 2, y: 2, sprite: "nope" }],
                shielded: [0, 1], jumps: [{ id: 0, x0: 9, y0: 27, x1: 9, y1: 25, tick: 4 }] };
  const seen = [];
  const sprites = { spring: () => seen.push("spring"), box: () => seen.push("box") };
  D.drawPiles(recCtx(), T, art, sprites, () => true);
  assert.deepEqual(seen, ["spring", "box"], "an unknown sprite is the box");
  D.drawPiles(recCtx(), T, art, undefined, () => true);          // no skin: no piles
  const hl = recCtx();
  D.drawHalos(hl, T, art, (i) => (i === 0 ? [0, 0] : null));
  assert.equal(hl.log.filter((c) => c[0] === "stroke").length, 1, "one ring, the dead hero none");
  const arcs = D.createArcs(T), curves = [];
  for (let f = 0; f < 9; f++){
    const c = recCtx();
    arcs(c, f < 3 ? art : { jumps: [] });                         // the note seen 3 frames
    curves.push(c.log.filter((x) => x[0] === "quadraticCurveTo").length);
  }
  assert.deepEqual(curves, [1, 1, 1, 1, 1, 1, 0, 0, 0], "arcFrames frames, once");
});
