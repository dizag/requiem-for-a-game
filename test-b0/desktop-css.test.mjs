// desktop-css.test.mjs — a text check of index.html's <style>: the desktop layout is grid areas
// under body[data-view="desktop"] only, 100dvh, contained overscroll, no `order`.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const MARK = "/* desktop view */";
const block = css.slice(css.indexOf(MARK) + MARK.length).replace(/\/\*[\s\S]*?\*\//g, "");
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
    for (const part of sel.split(",")) assert.ok(part.trim().startsWith('body[data-view="desktop"]'), part);
  }
});
test("the canvas fills its box (no intrinsic-size feedback)", () => {
  assert.match(block, /body\[data-view="desktop"\] \.cv-box\{[^}]*height:100%/);
  assert.match(block, /body\[data-view="desktop"\] #cv\{[^}]*position:absolute[^}]*max-height:none/);
});
