// bombs-view.test.mjs — bombs spec (2026-11-18) Task 7: what the player sees
// of the bombs. viewData lists bombs, flames and boxes as cells and the
// stock by hero id (missing = 0); view.js draw2d draws them on a canvas
// context; the HUD's line 1 shows "BOMBS n" for my seat. viewData only
// reads the world: the sim hash does not move.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const bombs = (await import("../src/plugins/bombs/index.js")).default;
const { bombsOf } = await import("../src/plugins/bombs/index.js");
const { buildView } = await import("../src/core/view.js");
const view = await import("../src/plugins/bombs/view.js");
const { createHud } = await import("../src/adapters/hud-dom/hud.js");
const { t } = await import("../src/lang/index.js");
const en = (await import("../src/lang/en.js")).default;
const bg = (await import("../src/lang/bg.js")).default;

// the core's own cell keys (final review: no copy of the key formula here)
const { keyOf: key, keyXY } = await import("../src/core/machine/util.js");

function world(){
  const w = Core.createWorld({ seed: 3 });
  w.start(); w.stepTick();
  return w;
}

test("viewData lists bombs, flames, boxes as cells and stock by hero id", () => {
  const w = world();
  const s = bombsOf(w);
  s.bombs.push({ key: key(3, 4), fuse: 7, by: 0 });
  s.flames.push({ key: key(5, 6), left: 2, by: 0 });
  s.stock[0] = 2;
  const sum = JSON.stringify(w.layerSums());
  const d = bombs.viewData(w);
  assert.equal(JSON.stringify(w.layerSums()), sum, "viewData does not touch the world");
  assert.deepEqual(d.bombs, [{ x: 3, y: 4, fuse: 7 }]);
  assert.deepEqual(d.flames, [{ x: 5, y: 6 }]);
  assert.deepEqual(d.boxes, [...w.bombBox].sort((a, b) => a - b).map(k => {
    const [x, y] = keyXY(k); return { x, y };
  }));
  assert.equal(d.boxes.length, 1);
  assert.equal(d.stock[0], 2);
  assert.deepEqual(buildView(w, 0, {}).plugins.bombs, d, "the View carries the entry");
});

test("viewData stock is 0 for a hero with no entry", () => {
  const w = Core.createWorld({ seed: 3, nHeroes: 2 });
  bombsOf(w).stock[1] = 3;
  const d = bombs.viewData(w);
  assert.deepEqual(d.stock, [0, 3]);
});

test("viewData is null when the layer is absent", () => {
  assert.equal(bombs.viewData({ layerState: {} }), null);
});

test("draw2d draws without throwing on a recording 2d context stub", () => {
  const log = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (...a) => { log.push([k, ...a]); },
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
  const v = { bombs: [{ x: 1, y: 2, fuse: 5 }], flames: [{ x: 3, y: 3 }],
              boxes: [{ x: 4, y: 4 }], stock: [1] };
  view.draw2d(ctx, v, { cell: 20 });
  const calls = k => log.filter(e => e[0] === k);
  assert.equal(calls("arc").length, 1, "one bomb: one circle");
  assert.equal(calls("fillRect").length, 3, "one box square + two flame bars");
  assert.doesNotThrow(() => view.draw2d(ctx, null, { cell: 20 }));
});

// a tiny DOM: enough for createHud (createElement, append, textContent)
function fakeDoc(){
  const el = () => ({ children: [], textContent: "", hidden: false,
    append(...c){ this.children.push(...c); }, appendChild(c){ this.children.push(c); },
    remove(){} });
  const doc = { createElement: el };
  const root = el(); root.ownerDocument = doc;
  return root;
}
const baseView = (plugins) => ({ heroes: [{ score: 0 }, { score: 0 }], me: 1, dots: [], dots0: 0,
                                 state: "play", plugins });

test("hud line 1 shows BOMBS n for my seat", () => {
  assert.equal(t("hud.bombs", { n: 2 }), "BOMBS 2");
  assert.ok(bg["hud.bombs"], "bg has the key too");
  assert.equal(en["hud.bombs"], "BOMBS {n}");
  const root = fakeDoc();
  const hud = createHud(root);
  const line1 = root.children[0].children[1];
  hud.update(baseView({ bombs: { stock: [0, 2] } }), {});
  assert.equal(line1.textContent, t("hud.score", { score: 0, pct: 0 }) + " · BOMBS 2");
  hud.update(baseView({ bombs: { stock: [3] } }), {});
  assert.equal(line1.textContent, t("hud.score", { score: 0, pct: 0 }) + " · BOMBS 0",
               "a seat with no entry shows 0");
  hud.update(baseView({}), {});
  assert.equal(line1.textContent, t("hud.score", { score: 0, pct: 0 }), "no layer: no bombs text");
});
