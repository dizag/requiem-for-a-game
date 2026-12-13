// desktop-css.test.mjs — a text check of index.html's <style>: the desktop layout is grid areas
// under body[data-view="desktop"] only, 100dvh, contained overscroll, no `order`.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const MARK = "/* desktop view";
const from = css.indexOf(MARK);
const block = css.slice(css.indexOf("*/", from) + 2).replace(/\/\*[\s\S]*?\*\//g, "");
const ONE_BASE = 'body:not([data-view="desktop"]) .side';   // the one allowed non-desktop rule (display:contents)
// top-level rule selectors (also inside @container)
const selectors = [...block.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g)].map((m) => m[1].trim()).filter(Boolean);

test("marker exists and .wrap has grid-template-areas", () => {
  assert.ok(css.includes(MARK));
  assert.match(block, /body\[data-view="desktop"\] \.wrap\{[^}]*grid-template-areas/);
});
test("block has 100dvh, overscroll-behavior and no order:", () => {
  assert.match(block, /100dvh/);
  assert.match(block, /overscroll-behavior/);
  assert.doesNotMatch(block, /(^|[;{\s])order\s*:/);
});
test("every rule after the marker starts with body[data-view=\"desktop\"]", () => {
  assert.ok(selectors.length > 5);
  for (const sel of selectors) {
    if (sel.startsWith("@")) continue;
    for (const part of sel.split(",")) assert.ok(part.trim().startsWith('body[data-view="desktop"]') || part.trim() === ONE_BASE, part);
  }
  assert.equal(selectors.filter((x) => x === ONE_BASE).length, 1);
  assert.match(block, /body:not\(\[data-view="desktop"\]\) \.side\{display:contents\}/);
});
test("the side column is a real scroller and container; no sticky / span hack", () => {
  assert.match(block, /body\[data-view="desktop"\] \.side\{[^}]*display:flex[^}]*flex-direction:column[^}]*overflow:auto[^}]*overscroll-behavior:contain[^}]*container-type:inline-size/);
  assert.match(block, /body\[data-view="desktop"\] \.wrap\{[^}]*overflow:hidden/);
  assert.doesNotMatch(block, /sticky|span 40/);
  assert.match(html, /<div class="side" id="side">/);
});
test("hints use data-hotkey (data-key is the portal's lookup key); L button stays visible", () => {
  assert.match(block, /\[data-hotkey\]::after\{[^}]*attr\(data-hotkey\)/);
  assert.doesNotMatch(block, /\[data-key\]/);
  assert.doesNotMatch(block, /#eventLogBtn\{[^}]*display:none/);
});
test("canvas is border-box and the leaky global button rule is scoped to the game screen", () => {
  assert.match(block, /#cv\{[^}]*box-sizing:border-box/);
  assert.doesNotMatch(block, /desktop"\] button\{/);
});
test("the canvas fills its box (no intrinsic-size feedback)", () => {
  assert.match(block, /body\[data-view="desktop"\] \.cv-box\{[^}]*height:100%/);
  assert.match(block, /body\[data-view="desktop"\] #cv\{[^}]*position:absolute[^}]*max-height:none/);
});
test("grid items stretch (no vertical centring) and the L button is one row", () => {
  assert.match(block, /body\[data-view="desktop"\] \.wrap\{[^}]*align-items:stretch/);
  assert.match(block, /body\[data-view="desktop"\] \.side\{[^}]*align-self:stretch/);
  assert.match(block, /#eventLogBtn\{[^}]*display:inline-flex[^}]*flex-direction:row/);
  assert.match(block, /#cmd,body\[data-view="desktop"\] #worldMap[^{]*\{width:100%/);
});
test("the artifact bar is a fixed-height slot: the maze row never depends on its content", () => {
  assert.match(block, /#stage\{[^}]*grid-template-rows:minmax\(0,1fr\) 6rem\}/);
  assert.match(block, /\.hud-art\{[^}]*height:6rem[^}]*overflow-y:auto/);
});
test("the ghost picker is one grid in every view: the four ghosts on one row, ALL under them", () => {
  const all = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(all, /\.cmdp-r:has\(> \[data-ghost\]\)\{[^}]*display:grid[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(all, /\.cmdp-r > \[data-ghost\]\{[^}]*white-space:nowrap/);
  assert.match(all, /\.cmdp-r > \[data-x="all"\]\{[^}]*grid-column:1 \/ 4/);   // owner 2026-12-13: CLEAR takes the 4th cell
  assert.match(all, /\.cmdp-r > \[data-x="clear"\]\{[^}]*grid-column:4 \/ 5/);
  assert.doesNotMatch(block, /data-ghost\]\)\{[^}]*grid-template-columns/);   // no desktop-only grid on top
});
