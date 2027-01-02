// waiting-screen: owner 2027-01-01 — the poster stands behind "waiting for the maze to start" (it was black)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawWaiting, posterFill, posterWhole } from "../src/adapters/render-canvas2d/waiting.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { themeOf } from "../src/adapters/render-canvas2d/draw.js";
import { createPosterGlint } from "../src/app/wait/poster-glint.js";
import { POSTER_GLINT } from "../src/config/poster.js";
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

test("the glint runs on the poster's line: as big as the poster, moved by its shares, cut at its edges", () => {   // owner 2027-01-02: on every screen with the poster
  const img = { ...come }, { ctx, calls } = rec();
  drawWaiting(ctx, T, t, 460, 640, come, () => ({ img, shift: [0.1, -0.2] }));
  const [[, , x, y, w, h], light] = calls.filter((c) => c[0] === "drawImage");
  assert.deepEqual(light.slice(1), [img, x + 0.1 * w, y - 0.2 * h, w, h]);
  const order = names(calls).slice(names(calls).indexOf("save"));
  assert.deepEqual(order.slice(0, 6), ["save", "beginPath", "rect", "clip", "drawImage", "restore"]);
  assert.deepEqual(calls.find((c) => c[0] === "rect").slice(1), [x, y, w, h]);
  const late = rec(); drawWaiting(late.ctx, T, t, 460, 640, come, () => ({ img: { ...come, complete: false }, shift: [0, 0] }));
  assert.equal(names(late.calls).filter((n) => n === "drawImage").length, 1);
});

test("the glint is the page's own: slowly across, then a rest; still in the middle for less motion", () => {
  const { ms, pass, from: [x, y] } = POSTER_GLINT; let now = 0;
  const imgs = ["headlights", "police"], glint = createPosterGlint({ imgs, run: POSTER_GLINT, now: () => now, calm: false });
  const at = (share) => { now = ms * (3 + share); return glint().shift.map((v) => Math.round(v * 1e6) / 1e6 + 0); };
  assert.deepEqual([0, pass / 2, pass, 0.9].map(at), [[x, y], [0, 0], [-x, -y], [-x, -y]]);
  assert.ok(ms * pass >= 3000);   // owner 2027-01-02: slow
  // owner 2027-01-02: red and blue too, as from a police car: the two take turns
  assert.deepEqual([0, 1, 2, 3].map((round) => { now = ms * (round + 0.1); return glint().img; }), [...imgs, ...imgs]);
  assert.deepEqual(createPosterGlint({ imgs, run: POSTER_GLINT, now: () => ms, calm: true })(), { img: "headlights", shift: [0, 0] });
  const css = readFileSync(new URL("../index.html", import.meta.url), "utf8"), pc = (v) => `${+(v * 100).toFixed(3)}%`;
  assert.ok(css.includes(`poster-glint ${ms * imgs.length / 1000}s linear`));
  assert.ok(css.includes(`.poster-glint+.poster-glint{animation-delay:-${ms / 1000}s}`));
  assert.ok(css.includes(`.poster-glint+.poster-glint{transform:translate(${pc(x)},${pc(y)})}`));
  assert.ok(css.includes(`@keyframes poster-glint{0%{transform:translate(${pc(x)},${pc(y)})}${pc(pass / imgs.length)},100%{transform:translate(${pc(-x)},${pc(-y)})}}`));
});

test("it stays on the line: its way has the slope of the poster's white line", () => {
  const [x, y] = POSTER_GLINT.from;   // the line on the 854 x 1192 picture: from 894,120 to -40,1029
  assert.ok(Math.abs((y * 1192) / (x * 854) - (120 - 1029) / (894 + 40)) < 0.003);
});
