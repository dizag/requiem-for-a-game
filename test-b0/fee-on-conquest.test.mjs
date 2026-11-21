// fee-on-conquest.test.mjs — owner's answer (2026-11-21): a conquered square
// does not keep the old owner's fee. When the square changes hands
// (grid.give to another player) its fee goes back to the default
// (null -> transit.fee); a give to the same owner keeps it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { createGrid } = require("../relay-world.cjs");
const WORLD = JSON.parse(fs.readFileSync(new URL("../src/config/world.json", import.meta.url), "utf8"));
const seeded = (s) => () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s >>> 1; };
const grid = () => createGrid({ world: WORLD, rnd: seeded(7) });

test("a square that changes owner forgets the old owner's fee", () => {
  const g = grid();
  const b = g.place("b");
  g.setFee(b.code, 700);
  assert.equal(g.at(b.x, b.y).fee, 700);
  g.give(b.x, b.y, "a");
  assert.equal(g.at(b.x, b.y).owner, "a");
  assert.equal(g.at(b.x, b.y).fee, null, "back to the default fee");
});

test("a give to the same owner keeps the fee", () => {
  const g = grid();
  const b = g.place("b");
  g.setFee(b.code, 300);
  g.give(b.x, b.y, "b");
  assert.equal(g.at(b.x, b.y).fee, 300);
});
