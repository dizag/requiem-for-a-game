// visibility.test.mjs — ghost modifiers Task 3: who sees a ghost where.
//  1. the table (src/config/decisions/visibility.json through
//     src/core/visibility.js seeGhost): the owner sees everything; a foreign
//     viewer does not see a "stealth" ghost on the minimap; all else is seen;
//  2. the loader knows the hook ghostTags (the old ghostHidden is gone);
//  3. the View: each ghost carries see {maze, minimap} for this viewer (the
//     owner = its own seat or extras.commander);
//  4. the canvas renderer draws a STEALTH ghost in the maze for a foreign
//     viewer but leaves it off the minimap.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { buildView } = await import("../src/core/view.js");
const { HOOKS } = await import("../src/core/plugins.js");
const { seeGhost } = await import("../src/core/visibility.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");

const ALL = { maze: true, minimap: true };

// an owned world (STD plugins); ghost 0 HUNT, with the modifier `mod` if given
function ownedWorld(mod){
  const w = Core.createWorld({ seed: 5, mode: "conquest", owned: true, nHeroes: 2,
                               plugins: Core.STD_PLUGINS });
  assert.equal(w.mode, "owned");
  if (mod === undefined) return w;
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod }), true);
  return w;
}
const foreignOf = w => (w.ownerSeat === 0 ? 1 : 0);

test("table", () => {
  assert.equal(seeGhost({ owner: true, place: "minimap", tags: ["stealth"] }), true);
  assert.equal(seeGhost({ owner: false, place: "minimap", tags: ["stealth"] }), false);
  assert.equal(seeGhost({ owner: false, place: "maze", tags: ["stealth"] }), true);
  assert.equal(seeGhost({ owner: false, place: "minimap", tags: [] }), true);
});

test("the loader knows ghostTags, not ghostHidden", () => {
  assert.ok(HOOKS.includes("ghostTags"));
  assert.ok(!HOOKS.includes("ghostHidden"));
});

test("stealth ghost is drawn in the maze for a foreign viewer", () => {
  const w = ownedWorld("stealth");
  assert.deepEqual(w.ghostTags(w.ghosts[0]), ["stealth"]);
  assert.deepEqual(buildView(w, foreignOf(w)).ghosts[0].see, { maze: true, minimap: false });
  assert.deepEqual(buildView(w, w.ownerSeat).ghosts[0].see, ALL);
  // an eaten STEALTH ghost: still in the maze, still off the foreign minimap
  w.ghosts[0].eaten = true;
  assert.deepEqual(buildView(w, foreignOf(w)).ghosts[0].see, { maze: true, minimap: false });
});

test("commander sees stealth on the minimap", () => {
  const w = ownedWorld("stealth");
  assert.equal(buildView(w, foreignOf(w), { commander: true }).ghosts[0].see.minimap, true);
});

test("no stealth, all seen", () => {
  for (const w of [ownedWorld(), ownedWorld("rush")]){
    assert.ok(w.ghosts.length >= 2);
    for (let seat = 0; seat < w.heroes.length; seat++)
      for (const g of buildView(w, seat).ghosts) assert.deepEqual(g.see, ALL, "seat " + seat);
  }
});

// the real canvas renderer on a stub 2D context (as ghost-hooks.test.mjs)
const GRAD = { addColorStop(){} };
function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      if (k === "createRadialGradient") return () => GRAD;
      if (k === "measureText") return t => ({ width: String(t).length * 7 });
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
const ASSETS = loadAssets(PIXEL_NIGHT);
function draw(v){
  const log = [];
  const cv = { width: 460, height: 640, dataset: {}, getContext: () => stubCtx(log) };
  const r = createCanvas2D({ assets: ASSETS });
  r.mount(cv);
  r.frame(v, 0);
  return { log, drawn: (cv.dataset.ghosts || "").split(",").filter(Boolean) };
}
// the minimap's ghost marks: the fillRects under the ghost mini colour
function miniMarks(log){
  const at = log.findIndex(e => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.ghost.mini);
  assert.ok(at >= 0, "the minimap ghost colour is set");
  const end = log.findIndex((e, i) => i > at && e[0] === "=fillStyle");
  return log.slice(at + 1, end < 0 ? undefined : end).filter(e => e[0] === "fillRect");
}

test("renderer", () => {
  const w = ownedWorld("stealth");
  const v = JSON.parse(JSON.stringify(buildView(w, foreignOf(w))));
  const h = v.heroes[v.me];
  v.ghosts[0].x = h.x + 1; v.ghosts[0].y = h.y;          // on screen, in the minimap window
  assert.deepEqual(v.ghosts[0].see, { maze: true, minimap: false });
  const seen = JSON.parse(JSON.stringify(v));
  seen.ghosts[0].see = { ...ALL };
  const f = draw(v), s = draw(seen);
  assert.ok(f.drawn.includes("0"), "ghost 0 drawn in the maze: " + f.drawn.join());
  assert.ok(s.drawn.includes("0"), "ghost 0 drawn in the maze: " + s.drawn.join());
  assert.equal(miniMarks(f.log).length, miniMarks(s.log).length - 1, "ghost 0 is off the minimap");
});
