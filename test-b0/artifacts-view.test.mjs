// artifacts-view.test.mjs — artifacts plan Task 11 (ported from
// artifacts-bombs-view, itself from bombs-view): what the player sees of the
// artifacts. view.js viewData(w, heroId) lists my pack (type, icon, count,
// time left of the current piece and its full time, shield points), the
// selected slot, my hp and the most hp, the floor piles by sprite, the
// heroes whose selected slot is a shield (the halo), the recent jumps
// (w.artFx, a view note outside every hash), and the bombs and flames;
// it only reads the world. The Pixel Night table draws every catalog icon
// and sprite (an unknown name: the box). Every type has its en and bg
// text. The HUD builds the #pack strip from its <template>, marks the
// selected slot `sel`, shows the hearts in #hp, and a tap on #pack is
// {k:"next"}.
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
const { createHud } = await import("../src/adapters/hud-dom/hud.js");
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
  assert.equal(calls("arc").length, 1, "one bomb: one circle");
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

// a tiny DOM: elements with classes, children, templates, getElementById
class El {
  constructor(tag, cls = ""){
    this.tag = tag; this.className = cls; this.children = []; this.textContent = "";
    this.hidden = false; this.style = {}; this.title = ""; this.on = {};
    this.width = 0; this.height = 0; this.ctx = null;
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(" ").includes(c),
      toggle: (c, on) => {
        const l = self.className.split(" ").filter((x) => x && x !== c);
        if (on) l.push(c);
        self.className = l.join(" ");
      },
    };
  }
  append(...c){ this.children.push(...c); }
  appendChild(c){ this.children.push(c); }
  replaceChildren(...c){ this.children = [...c]; }
  remove(){}
  addEventListener(k, f){ this.on[k] = f; }
  getContext(){ return (this.ctx = this.ctx || recCtx()); }
  get firstElementChild(){ return this.children[0] || null; }
  querySelector(sel){
    const c = sel.slice(1);
    for (const ch of this.children){
      if (ch.classList.contains(c)) return ch;
      const f = ch.querySelector(sel);
      if (f) return f;
    }
    return null;
  }
  cloneNode(){
    const n = new El(this.tag, this.className);
    n.width = this.width; n.height = this.height;
    n.children = this.children.map((c) => c.cloneNode(true));
    return n;
  }
}
// the page's markup (index.html): #hp and #pack, the slot and heart templates
function fakePage(){
  const ids = {};
  const tpl = (id, root) => { ids[id] = { content: { firstElementChild: root } }; };
  const slot = new El("div", "pack-slot");
  const icon = new El("canvas", "pack-icon"); icon.width = icon.height = 24;
  const time = new El("div", "pack-time"); time.append(new El("div", "pack-bar"));
  slot.append(icon, new El("span", "pack-count"), new El("span", "pack-hp"), new El("span", "pack-run"), time);
  tpl("tpl-pack-slot", slot);
  const heart = new El("canvas", "heart"); heart.width = heart.height = 12;
  tpl("tpl-heart", heart);
  const hp = new El("div", "hud-hp"), pack = new El("div", "hud-pack");
  hp.append(new El("span", "hud-label")); pack.append(new El("span", "hud-label"));
  ids.hp = hp; ids.pack = pack;
  const doc = { createElement: (tag) => new El(tag), getElementById: (id) => ids[id] ?? null };
  const root = new El("div"); root.ownerDocument = doc;
  return { root, hp, pack };
}
const viewOf = (art) => ({ heroes: [{ score: 0 }, { score: 0 }], me: 1, dots: [], dots0: 0,
                           state: "play", plugins: art ? { artifacts: art } : {} });
const ART = {
  pack: [{ type: "bombs", icon: "bomb", count: 3, left: null, full: null, hp: null },
         { type: "shield", icon: "shield", count: 1, left: 150, full: 600, hp: 4 }],
  sel: 1, hp: 3, hpMax: 5, floor: [], shielded: [], jumps: [], bombs: [], flames: [],
};

test("hud renders pack from template", () => {
  const { root, hp, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  hud.update(viewOf(ART), {});
  const slots = pack.children.filter((c) => c.classList.contains("pack-slot"));
  assert.equal(slots.length, 2);
  assert.ok(!slots[0].classList.contains("sel") && slots[1].classList.contains("sel"), "slot 1 is sel");
  assert.equal(slots[0].querySelector(".pack-count").textContent, "3");
  assert.equal(slots[0].querySelector(".pack-time").hidden, true, "bombs: no time bar");
  assert.equal(slots[0].querySelector(".pack-hp").hidden, true, "bombs: no points");
  assert.equal(slots[1].querySelector(".pack-bar").style.width, "25%");
  assert.equal(slots[1].querySelector(".pack-hp").textContent, "4");
  assert.equal(slots[1].title, en["art.shield"]);
  assert.ok(slots[0].querySelector(".pack-icon").ctx.log.length > 0, "the icon is drawn");
  assert.equal(pack.hidden, false);
  assert.equal(pack.children[0].textContent, en["hud.pack"]);
  const hearts = hp.children.filter((c) => c.classList.contains("heart"));
  assert.equal(hearts.length, 5, "hpMax hearts");
  assert.deepEqual(hearts.map((c) => c.classList.contains("on")), [true, true, true, false, false]);
  // the selection moves without a rebuild; a spent slot rebuilds
  hud.update(viewOf({ ...ART, sel: 0 }), {});
  assert.ok(slots[0].classList.contains("sel") && !slots[1].classList.contains("sel"));
  hud.update(viewOf({ ...ART, pack: ART.pack.slice(1), sel: 0 }), {});
  assert.equal(pack.children.filter((c) => c.classList.contains("pack-slot")).length, 1);
  // a tap on the strip: next
  const got = [];
  hud.onIntent((it) => got.push(it));
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(got, [{ k: "next" }]);
  // no artifacts layer: hidden
  hud.update(viewOf(null), {});
  assert.equal(pack.hidden, true);
  assert.equal(hp.hidden, true);
});

test("hud onIntent keeps one handler: a later call replaces it", () => {
  const { root, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  const first = [], second = [];
  hud.onIntent((it) => first.push(it));
  hud.onIntent((it) => second.push(it));
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(first, [], "the old loop's handler is gone");
  assert.deepEqual(second, [{ k: "next" }]);
  hud.dispose();
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(second, [{ k: "next" }], "after dispose nothing fires");
});

test("hud without the page's strip still updates (admin page)", () => {
  const root = new El("div");
  root.ownerDocument = { createElement: (tag) => new El(tag), getElementById: () => null };
  const hud = createHud(root);
  assert.doesNotThrow(() => hud.update(viewOf(ART), {}));
  assert.doesNotThrow(() => hud.onIntent(() => {}));
});

// follow-up 2026-11-22: the selected timed slot shows whether it runs
test("hud marks the selected timed slot on or off", () => {
  const { root, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  const slotsOf = () => pack.children.filter((c) => c.classList.contains("pack-slot"));
  hud.update(viewOf(ART), {});
  let [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").hidden, false);
  assert.equal(shield.querySelector(".pack-run").textContent, en["hud.packOff"]);
  assert.equal(shield.classList.contains("run"), false);
  assert.equal(bombs.querySelector(".pack-run").hidden, true, "not timed: no marker");
  const on = { ...ART, pack: [ART.pack[0], { ...ART.pack[1], on: true }] };
  hud.update(viewOf(on), {});
  [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").textContent, en["hud.packOn"]);
  assert.equal(shield.classList.contains("run"), true);
  hud.update(viewOf({ ...on, sel: 0 }), {});
  [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").hidden, true, "not selected: no marker");
  assert.equal(shield.classList.contains("run"), false);
});
