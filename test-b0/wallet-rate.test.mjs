// wallet-rate.test.mjs — owner 2026-12-20: a big maze's score is worth less
// in the wallet; the relay and the page count it the same way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { bankedOf } from "../src/config/wallet-rate.js";
import { DEFAULTS } from "../src/config/numbers.js";
import { createShell } from "../src/app/shell.js";
import WORLD from "../src/config/world.json" with { type: "json" };

const require = createRequire(import.meta.url);
const { earnOf } = require("../relay-wallet.cjs");
const SMALL = "maze-28x31-portals", BIG = "weave-50x70-portals";
const NUMS = { ...DEFAULTS, WALLET_RATE_MAZE: 100, WALLET_RATE_WEAVE: 28, WALLET_EARN_MAX: 1000 };

test("the score is worth the map's percent, rounded; an unknown map keeps it whole", () => {
  assert.equal(bankedOf(150, SMALL, NUMS), 150);
  assert.equal(bankedOf(150, BIG, NUMS), 42);
  assert.equal(bankedOf(10, BIG, NUMS), 3);
  for (const map of ["nope", "", undefined, "toString"]) assert.equal(bankedOf(150, map, NUMS), 150);
});

test("the relay adds the same points the page shows, capped after the percent", () => {
  assert.equal(earnOf(150, BIG, NUMS), bankedOf(150, BIG, NUMS));
  assert.equal(earnOf(2000, BIG, NUMS), 560);
  assert.equal(earnOf(2000, SMALL, NUMS), 1000);
  for (const bad of [-1, 1.5, "150", null, NaN, undefined]) assert.equal(earnOf(bad, BIG, NUMS), null);
});

test("every map of the world has its own row", () => {
  const halved = { ...DEFAULTS, WALLET_RATE_MAZE: 50, WALLET_RATE_WEAVE: 50 };
  for (const { map } of WORLD.forms) assert.equal(bankedOf(100, map, halved), 50, map);
});

test("the page asks with the map's plain name, whatever file it loaded", async () => {
  const shell = createShell({ fnv1a: () => 0, search: "" });
  const load = async () => ({ ok: true, text: async () => "x" });
  for (const name of [BIG, BIG + ".txt"]) {
    await shell.loadMap(load, name);
    assert.equal(shell.mapName(), BIG);
    assert.equal(bankedOf(150, shell.mapName(), NUMS), 42);
  }
});
