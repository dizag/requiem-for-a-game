// worldmap-pick-watch.test.mjs — owner 2026-12-08: "crossing from one maze
// to another in command mode does not work" (after my hero died at home,
// a pick on the world map only switched the COMMAND panel; the screen
// stayed on home). Without a hero a pick of another maze of mine watches it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapPickWatch } from "../src/app/worldmap/map-pick.js";

const mine = new Set(["HOME", "TWO"]);
const at = (watching, curCode) => ({ watching, curCode, commandable: (c) => mine.has(c) });

test("watching home (no hero): a pick of my other maze watches it", () => {
  assert.deepEqual(mapPickWatch(at(true, "HOME"), "TWO"), { kind: "watch", code: "TWO", mode: "conquest" });
});

test("with my hero: a pick only switches the panel (no move)", () => {
  assert.equal(mapPickWatch(at(false, "HOME"), "TWO"), null);
});

test("watching: the maze I already watch, a foreign maze, no code -> no move", () => {
  assert.equal(mapPickWatch(at(true, "HOME"), "HOME"), null);
  assert.equal(mapPickWatch(at(true, "HOME"), "FOREIGN"), null);
  assert.equal(mapPickWatch(at(true, "HOME"), ""), null);
});

// after a reload the page knew only home as mine; the map (the relay's own
// word) drew my other mazes, but a click on them was dropped (isMine false)
test("the map's message teaches the page my mazes (codes of whose: mine only)", async () => {
  const { mineCodesOf } = await import("../src/app/worldmap/map-pick.js");
  const msg = { t: "map", squares: [
    { x: 0, y: 0, whose: "mine", code: "HOME" }, { x: 1, y: 0, whose: "mine", code: "TWO" },
    { x: 2, y: 0, whose: "mine" }, { x: 3, y: 0, whose: "foreign", code: "F" }, { x: 4, y: 0, whose: "empty" }] };
  assert.deepEqual(mineCodesOf(msg), ["HOME", "TWO"]);
  assert.deepEqual(mineCodesOf({ t: "map" }), []);
});

test("WorldMapWiring.onMap adds the map's mine codes to the page state", async () => {
  const { WorldMapWiring } = await import("../src/app/worldmap/wiring.js");
  const added = [];
  const state = { cur: null, addMine: (c) => added.push(c) };
  const w = new WorldMapWiring({ state, roots: {}, cellPx: 40, palette: {},
    createView: () => ({ render(){}, show(){} }) });
  w.onMap({ t: "map", squares: [{ x: 1, y: 0, whose: "mine", code: "TWO" }] });
  assert.deepEqual(added, ["TWO"]);
});
