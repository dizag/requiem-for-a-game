// test-b0/worldmap-scroll.test.mjs — owner 2026-12-08: the world map can grow
// big, so it scrolls in its box (no shrinking) and opens with my square in
// the middle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centreOn } from "../src/app/worldmap/scroll.js";
import { mapModel } from "../src/app/worldmap/model.js";

const big = { t: "map", fog: [], here: { x: 10, y: 6 }, squares: [] };
for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) big.squares.push({ x, y, whose: "empty" });

test("my square ends up in the middle of the box", () => {
  // bounds start at -10: my cell (10, 6) spans 800..840 across, 640..680 down
  assert.deepEqual(centreOn(mapModel(big), 40, { w: 200, h: 100 }), { left: 820 - 100, top: 660 - 50 });
});

test("never a scroll below 0; no here cell, no move", () => {
  const corner = { ...big, here: { x: -10, y: -10 } };
  assert.deepEqual(centreOn(mapModel(corner), 40, { w: 400, h: 400 }), { left: 0, top: 0 });
  assert.equal(centreOn(mapModel({ ...big, here: null }), 40, { w: 400, h: 400 }), null);
  assert.equal(centreOn(null, 40, { w: 1, h: 1 }), null);
});

test("both pages hold the map canvas in a scroll box that does not shrink it", () => {
  for (const page of ["index.html", "admin.html"]){
    const html = readFileSync(new URL("../" + page, import.meta.url), "utf8");
    assert.match(html, /<template id="tpl-worldmap">[^]*?<div class="worldmap-scroll"><canvas/, page);
    assert.match(html, /\.worldmap-scroll\{[^}]*overflow:auto/, page);
    assert.match(html, /\.worldmap-scroll canvas\{[^}]*max-width:none[^}]*max-height:none/, page);
  }
});
