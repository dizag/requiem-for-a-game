// waiting-screen: owner 2027-01-01 — the poster stands behind "waiting for the maze to start" (it was black)
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawWaiting, posterFill, posterWhole } from "../src/adapters/render-canvas2d/waiting.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { themeOf } from "../src/adapters/render-canvas2d/draw.js";
import { setLang, t } from "../src/lang/index.js";

const T = themeOf(loadAssets());
const rec = () => {
  const calls = [];
  return { calls, ctx: new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => { calls.push([k, ...a]); return { addColorStop(){} }; }), set: (o, k, v) => { o[k] = v; return true; } }) };
};
const names = (c) => c.map((x) => x[0]);
const come = { complete: true, naturalWidth: 854, naturalHeight: 1192 };

test("the poster is drawn under the words, and the words stand low, off the faces", () => {
  setLang("en");
  const { ctx, calls } = rec();
  drawWaiting(ctx, T, t, 460, 640, come);
  const pic = names(calls).indexOf("drawImage"), word = calls.findIndex((c) => c[1] === "WAITING FOR THE MAZE TO START");
  assert.ok(pic > 0 && word > pic);
  assert.ok(calls[word][3] > 640 * 0.75 && calls[word][3] + 30 < 640 - 28);   // above the buttons in the corners
});

test("no poster, or one still on its way: the plain screen, the words in the middle", () => {
  for (const p of [null, undefined, { ...come, complete: false }, { ...come, naturalWidth: 0 }]) {
    const { ctx, calls } = rec();
    drawWaiting(ctx, T, t, 460, 640, p);
    assert.ok(!names(calls).includes("drawImage"));
    assert.equal(calls.find((c) => c[0] === "fillText")[3], 320);
  }
});

test("the fill leaves no gaps; the whole one is all there, in the middle", () => {
  for (const [W, H] of [[460, 640], [585, 780], [390, 800], [1300, 800]]) {
    const [x, y, w, h] = posterFill(854, 1192, W, H, 0.62);
    assert.ok(x <= 0 && y === 0 && x + w >= W - 1e-6 && h >= H - 1e-6);
  }
  const [x, y, w, h] = posterWhole(854, 1192, 1300, 800);
  assert.ok(Math.abs(h - 800) < 1e-6 && y === 0 && Math.abs(x + w / 2 - 650) < 1e-6);
});

test("the poster is there once: the whole one on a wide surface, the fill on a tall one", () => {   // owner 2027-01-02: a big one showed behind a bright one
  for (const [W, H, place] of [[1300, 800, posterWhole(854, 1192, 1300, 800)], [460, 640, posterFill(854, 1192, 460, 640, T.bg.poster.focusX)]]) {
    const { ctx, calls } = rec();
    drawWaiting(ctx, T, t, W, H, come);
    assert.deepEqual(calls.filter((c) => c[0] === "drawImage").map((c) => c.slice(2)), [place]);
  }
});
