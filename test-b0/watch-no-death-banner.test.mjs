// watch-no-death-banner.test.mjs — siege Task 21 (found by test-siege.py
// S2/S4 screenshots): a watcher has no seat of its own; the view falls back
// to hero 0 (an empty seat of an owned maze, alive false), and the canvas
// drew "YOU DIED · button / Space = new game" over the commander's maze.
// The death banner is a seated player's: a watcher never gets it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "../src/core/index.js";
import { buildView } from "../src/core/view.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../src/adapters/render-canvas2d/render.js";

// a canvas whose 2d context takes any call (the banner text is read back
// from el.dataset.msg, the gates' hook)
function fakeCanvas(){
  const grad = { addColorStop(){} };
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "measureText") return () => ({ width: 10 });
      if (/^create.*Gradient$|^createPattern$/.test(k)) return () => grad;
      if (k === "getImageData") return () => ({ data: new Uint8ClampedArray(4) });
      return () => {}; },
    set(o, k, v){ o[k] = v; return true; },
  });
  return { width: 366, height: 510, dataset: {}, getContext: () => ctx };
}

function drawn(net){
  const w = createWorld({ seed: 7, N: 2 });
  w.state = "play";
  w.heroes[0].alive = false;              // the seat the view falls back to: empty / dead
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k });
  const el = fakeCanvas();
  r.mount(el);
  r.frame(buildView(w, -1, { net, camera: { angle: 0 }, deathText: "YOU DIED" }), 0);
  return el.dataset.msg;
}

test("a watcher (net.watch) gets no death banner for the fallback hero", () => {
  assert.notEqual(drawn({ dead: false, watch: true, lobby: false }), "YOU DIED");
});

test("a seated player whose hero is dead still gets it", () => {
  assert.equal(drawn({ dead: false, watch: false, lobby: false }), "YOU DIED");
});
