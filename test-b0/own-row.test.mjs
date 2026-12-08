// test-b0/own-row.test.mjs — owner 2026-12-08: the fee box and the tempo box
// sit side by side on one row, everywhere they show: under the maze, in the
// lobby panel and on the world map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("every fee slot shares an .own-row with a tempo slot, fee first", () => {
  // a row = its opening tag up to the tempo slot's end
  const rows = html.match(/class="own-row"[^>]*>.*?class="tempo-slot"[^>]*><\/div><\/div>/g) || [];
  assert.equal(rows.length, 3, "under the maze, the lobby panel, the world map");
  for (const r of rows) assert.match(r, /class="fee-slot".*class="tempo-slot"/);
  const fees = html.match(/class="fee-slot"/g).length;
  assert.equal(fees, 3, "no fee slot outside a row");
});

test("the row is a flex row; a slot with nothing shown takes no room", () => {
  assert.match(html, /\.own-row\{display:flex/);
  assert.match(html, /\.own-row>\*\{flex:1 1 0/);
  assert.match(html, /\.own-row>:not\(:has\(>:not\(\[hidden\]\)\)\)\{display:none\}/);
});
