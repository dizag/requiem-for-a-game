// test-b0/flag-colour.test.mjs — owner 2026-12-09: "I enter a pink maze on
// the world map, but the flags inside are yellow" (yellow is my own hero's
// colour). The maze's flags and its square on the world map take the owner's
// colour by ONE rule: the owner's colour square; with none known, nobody's
// colour — the flags fly grey and the map's square is grey with no tag
// ("if it is not clear whose it is, it must not be coloured").
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeatTints, tintOf } from "../src/app/worldmap/tint.js";
import { mapModel } from "../src/app/worldmap/model.js";

const at = (sq) => ({ t: "map", here: { x: sq.x, y: sq.y }, fog: [], squares: [sq] });

test("an owner with no colour square: no colour, no tag — on the flags and on the map", () => {
  const sq = { x: 3, y: -2, whose: "foreign" };
  const st = createSeatTints();
  st.onMap(at(sq));
  assert.equal(st.owner(), null);
  const [c] = mapModel(at(sq)).cells;
  assert.equal(c.fill, "foreign");
  assert.equal(c.ownerIdx, null);
  assert.equal(c.tag, null);
});

test("the painter: a foreign square of nobody known is the palette's grey, nothing written", async () => {
  const { paintWorldMap } = await import("../src/adapters/render-canvas2d/world-map.js");
  const { loadAssets } = await import("../src/adapters/assets-pixelnight/theme.js");
  const P = loadAssets().get("worldmap");
  assert.equal(typeof P.unknown, "string");
  const fills = [];
  let texts = 0;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "fillText" ? (t) => { if (/^[0-9A-F]{3}$/.test(t)) texts++; } : () => undefined),
                              set: (o, k, v) => { if (k === "fillStyle") fills.push(v); o[k] = v; return true; } });
  paintWorldMap(ctx, mapModel({ t: "map", here: null, fog: [], squares: [{ x: 3, y: -2, whose: "foreign" }] }), { cellPx: 20, palette: P });
  assert.equal(fills[0], P.unknown);
  assert.ok(!P.owners.includes(P.unknown));
  assert.equal(texts, 0, "no tag");
});

test("with a colour square: flags and map agree on it", () => {
  const sq = { x: 3, y: -2, whose: "foreign", home: { x: 7, y: 1 } };
  const st = createSeatTints();
  st.onMap(at(sq));
  assert.equal(st.owner(), tintOf({ x: 7, y: 1 }));
  assert.equal(st.owner(), mapModel(at(sq)).cells[0].ownerIdx);
});

test("my own maze: my colour square's colour; without one, none (the map's 'mine')", () => {
  const st = createSeatTints();
  st.onMap(at({ x: 0, y: 0, whose: "mine", home: { x: 2, y: 2 } }));
  assert.equal(st.owner(), tintOf({ x: 2, y: 2 }));
  st.onMap(at({ x: 0, y: 0, whose: "mine" }));
  assert.equal(st.owner(), null);
});

// owner 2026-12-09: "if it finds no owner, it should be grey?" — a taken
// flag whose colour the page does not know flies the neutral grey, never a
// palette colour (the first one is yellow, like my own hero)
test("the away owner's flag with no known colour is grey (theme.neutral)", async () => {
  const { draw2d } = await import("../src/plugins/towers/view.js");
  const fills = [];
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => undefined),
                              set: (o, k, v) => { if (k === "fillStyle") fills.push(v); o[k] = v; return true; } });
  const theme = { cell: 34, neutral: "#8b93a3", player: ["#ffd94a", "#4ad9ff"],
                  seatColour: () => null, ownerColour: () => null };
  draw2d(ctx, { simMs: 0, ownerCi: 0, towers: [{ x: 1, y: 1, taken: true, holder: -1 }] }, theme);
  assert.ok(fills.includes("#8b93a3"));
  assert.ok(!fills.includes("#ffd94a") && !fills.includes("#4ad9ff"));
});
