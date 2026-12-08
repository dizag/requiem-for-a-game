// command-panel.test.mjs — the COMMAND (ghost control) panel redesign
// (spec docs/superpowers/specs/2026-11-29-command-panel-design.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";

test("config: panel range default, guard half and the patrol area", () => {
  assert.equal(DEFAULTS.PATROL_AREA, 6);   // owner 2026-12-08: round patrol
  assert.equal(DEFAULTS.CMD_RANGE_DEF, 3);
  assert.equal(DEFAULTS.GUARD_HALF, 3);
  assert.ok(DEFAULTS.CMD_RANGE_DEF >= DEFAULTS.CMD_RANGE_MIN && DEFAULTS.CMD_RANGE_DEF <= DEFAULTS.CMD_RANGE_MAX);
});

// ---- Task 2b: who came in by transit, in the View ----
import { buildView } from "../src/core/view.js";
const Weave = (await import("./fixtures/core.mjs")).onMap("weave-50x70-portals");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const WEAVE_E = { x: 49, y: 35 };                // weave's E portal (world.json)

// owned weave, as transit.test.mjs: the owner (0) in, everyone else out
function ownedWeave(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  w.heroes[0].alive = true; w.heroes[0].moving = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
function comeIn(w, seat, how){
  w.applySys(seat, { k: "in" });
  assert.equal(w.applyCmd(seat, { k: "portalIn", ...WEAVE_E, how }), true, how);
}

test("view.plugins.portals lists the transit seats only", () => {
  const w = ownedWeave();
  comeIn(w, 1, "transit");
  comeIn(w, 2, "attack");
  assert.deepEqual(buildView(w, 0).plugins.portals, { transit: [1] });
});
test("view.plugins.portals is absent with nobody in transit", () => {
  const w = ownedWeave();
  comeIn(w, 2, "attack");
  assert.equal(buildView(w, 0).plugins.portals, undefined);
});


// ---- kept: what the plan and the clamp still use ----
import { orderInView, clampRange } from "../src/adapters/hud-dom/command-orders.js";

test("range is clamped to CMD_RANGE_MIN..CMD_RANGE_MAX", () => {
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_MAX + 50), DEFAULTS.CMD_RANGE_MAX);
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_MIN - 50), DEFAULTS.CMD_RANGE_MIN);
  assert.equal(clampRange(DEFAULTS.CMD_RANGE_DEF), DEFAULTS.CMD_RANGE_DEF);
});
test("orderInView reads the plugins' entries; null type without one", () => {
  const view = { cols: 10, rows: 10, maze: new Array(100).fill(0), ghosts: [], plugins: {
    "ghost-patrol": { ghosts: [{ ghost: 0, ci: 0, center: [2, 2], area: [[2, 2], [2, 3]] }] },   // owner 2026-12-08: round patrol
    "ghost-position": { ghosts: [{ ghost: 5, ci: 5, point: [7, 8] }] },
    "ghost-route": { ghosts: [{ ghost: 3, ci: 3, route: [[1, 1], [3, 3]] }] },
    "ghost-ambush": { ghosts: [{ ghost: 4, ci: 4, home: [5, 6] }] },
    "ghost-mods": { ghosts: [{ ghost: 3, ci: 3, mod: "stealth" }] },
  } };
  assert.deepEqual(orderInView(view, 0), { type: "guard", point: null, area: [[2, 2], [2, 3]], route: [], home: null, mod: "none" });
  assert.deepEqual(orderInView(view, 3), { type: "patrol", point: null, area: null, route: [[1, 1], [3, 3]], home: null, mod: "stealth" });
  assert.deepEqual(orderInView(view, 4), { type: "ambush", point: null, area: null, route: [], home: [5, 6], mod: "none" });
  // owner 2026-12-08: POSITION
  assert.deepEqual(orderInView(view, 5), { type: "position", point: [7, 8], area: null, route: [], home: null, mod: "none" });
  assert.equal(orderInView(view, 7).type, null);
});
