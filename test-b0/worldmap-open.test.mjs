// worldmap-open.test.mjs — remote-command Task 6: controller.open() (the
// alert bar's MAP) opens a closed map, asks once, never closes an open one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorldMapController } from "../src/app/worldmap/controller.js";

test("open(): closed -> opens and asks; open -> stays open, no second ask", () => {
  let shown = null, asked = 0;
  const c = createWorldMapController({ view: { render(){}, show(v){ shown = v; } }, ask: () => { asked++; } });
  c.open();
  assert.equal(c.isOpen(), true); assert.equal(shown, true); assert.equal(asked, 1);
  c.open();
  assert.equal(c.isOpen(), true); assert.equal(asked, 1);
  c.toggle();
  assert.equal(c.isOpen(), false);
});

test("owner 2026-12-06: WorldMapWiring startOpen opens the map from the start", async () => {
  const { WorldMapWiring } = await import("../src/app/worldmap/wiring.js");
  let shown = null;
  const createView = () => ({ render(){}, show(v){ shown = v; } });
  const w = new WorldMapWiring({ state: {}, roots: {}, cellPx: 4, palette: {}, createView, startOpen: true });
  assert.equal(w.controller.isOpen(), true);
  assert.equal(shown, true);
  const w2 = new WorldMapWiring({ state: {}, roots: {}, cellPx: 4, palette: {}, createView });
  assert.equal(w2.controller.isOpen(), false);
});
