// siege-win-hook.test.mjs — siege Task 21: the test-only siegewin plugin
// (test-b0/fixtures/siege-win-plugin) the 3-tab browser gate uses so an
// attacker can win without eating 75% of the dots by hand. Its command
// {k:"siegeWin"} rides the normal command path (so every tab applies it on
// the same tick); check: owned, a foreign seat, its hero alive, a siege
// layer. apply: eaten[seat] = need and all four flags the seat's. The
// siege's own onTick then takes the maze at the start of the next tick.
// The plugin is never in STD_PLUGINS or REGISTRY: only TEST_PLUGINS.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { STD_PLUGINS, REGISTRY, TEST_PLUGINS } = await import("../src/plugins/index.js");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const winPlug = (await import("./fixtures/siege-win-plugin/index.js")).default;

const OWNER = 0, FOE = 3;
const PL = [...STD_PLUGINS, winPlug];

function ownedWorld(plugins = PL){
  const G = Core.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: G, plugins });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
const s = w => w.layerState.siege;
const outs = w => (w.out || []).filter(e => e.k === "owner");

test("siegewin: test-only, registered by id", () => {
  assert.equal(winPlug.id, "siegewin");
  assert.equal(TEST_PLUGINS.siegewin, "test-b0/fixtures/siege-win-plugin/index.js");
  assert.ok(!STD_PLUGINS.includes(winPlug));
  assert.ok(!Object.prototype.hasOwnProperty.call(REGISTRY, "siegewin"));
});

test("siegeWin: a live attacker fills eaten and the flags, the next tick wins", () => {
  const w = ownedWorld();
  w.applySys(FOE, { k: "in" });
  assert.equal(w.applyCmd(FOE, { k: "siegeWin" }), true);
  assert.equal(s(w).eaten[FOE], s(w).need);
  assert.deepEqual(s(w).flags, [FOE, FOE, FOE, FOE]);
  w.stepTick();
  assert.equal(w.ownerSeat, FOE);
  assert.deepEqual(outs(w), [{ k: "owner", seat: FOE }]);
});

test("siegeWin: refused for the owner, a dead seat, outside owned", () => {
  const w = ownedWorld();
  const before = JSON.stringify(s(w));
  assert.equal(w.applyCmd(OWNER, { k: "siegeWin" }), false, "the owner");
  assert.equal(w.applyCmd(FOE, { k: "siegeWin" }), false, "no live hero");
  assert.equal(JSON.stringify(s(w)), before);
  const c = Core.createWorld({ seed: 9, mode: "conquest", plugins: PL });
  assert.equal(c.applyCmd(0, { k: "siegeWin" }), false, "conquest");
});

test("siegeWin: unknown without the plugin (play never has it)", () => {
  const w = ownedWorld(STD_PLUGINS);
  w.applySys(FOE, { k: "in" });
  assert.equal(w.applyCmd(FOE, { k: "siegeWin" }), false);
  assert.equal(s(w).eaten[FOE], 0);
});
