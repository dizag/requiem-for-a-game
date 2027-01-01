// plugins/index.js — the standard plugin list, in its fixed load order
// (spec §11). Kept out of src/core/plugins.js so the loader never imports a
// plugin: plugins import core helpers, the core imports only this list.
// Task 10 added ghostPatrol (the player's ghost template); net protocol
// §6.2 put coreCmds first (the commands no other plugin owns).
// Siege Task 12 added siege after towers (the owned maze under attack).
// Ghost types Task 2 added ghostRoute after ghostPatrol (PATROL, a route).
// Ghost types Task 3 added ghostHunt after ghostRoute (HUNT, chases intruders).
// Ghost types Task 4 added ghostAmbush after ghostHunt (AMBUSH, a visible commander;
// Ambush-pincer Task 3 made it order nearby ghosts into a pincer).
// Ambush-pincer Task 2 added ghostOrders right before ghostAmbush (the
// controller's order inbox; AMBUSH sends its orders through it).
// Ghost modifiers Task 1 added ghostMods right after siege, before the type
// plugins (ghostPatrol...), so its hooks answer first. State machine Task 5:
// ghost-hunt's "hunt" state needs its "rush" state ("!rush"), so a plugin
// set with ghost-hunt and without ghost-mods fails at load.
// The bombs spec (2026-11-18) appended bombs last, after ghostAmbush: its
// timers rows run after the other plugins' (box after the energizer).
// World map Task 2 (2026-11-19) appended portals last, after bombs: the
// portal rules (park, portalBack / portalWrap / portalIn / portalOut) and
// the conquest dot / tower rows that note the finisher (it needs towers'
// takeTower).
// Economy Task 2 (2026-11-21) appended mission last, after portals: the
// package pickup, the carries flag and the relay's package commands.
// Artifacts Task 5 (2026-11-22) added artifacts right after ghostAmbush
// (the backpack layer, the next / use intents); Task 7: the bombs plugin is
// merged into artifacts (gone from the list).
// Owner 2026-11-29 appended spawnShield last: the shield on every entry and
// respawn (its timers row marks who came alive).
// Owner 2026-12-06 appended tempo last: the maze's speed percent (its speed
// rows multiply after every other plugin's).
// Owner 2026-12-08 added ghostSpread right after ghostPosition, the last
// ghost plugin: its rows of the layers ghostOrder and ghostTemplate come
// last, so its methods get the other ghost plugins' answers (the ghosts keep
// apart).
// Owner 2027-01-01 appended gates last: everyone comes out of a portal, one by
// one (its tick runs after spawnShield marked who is alive).
// Net §6.0: REGISTRY names every plugin a room may ask for by id; the page
// and the relay load this same file, so a room's plugin set travels as ids.
import coreCmds from "./core-cmds/index.js";
import towers from "./towers/index.js";
import siege from "./siege/index.js";
import ghostMods from "./ghost-mods/index.js";
import ghostPatrol from "./ghost-patrol/index.js";
import ghostRoute from "./ghost-route/index.js";
import ghostHunt from "./ghost-hunt/index.js";
import ghostOrders from "./ghost-orders/index.js";
import ghostAmbush from "./ghost-ambush/index.js";
import ghostPosition from "./ghost-position/index.js";
import ghostSpread from "./ghost-spread/index.js";
import artifacts from "./artifacts/index.js";
import portals from "./portals/index.js";
import mission from "./mission/index.js";
import spawnShield from "./spawn-shield/index.js";
import tempo from "./tempo/index.js";
import gates from "./gates/index.js";

const STD_PLUGINS = Object.freeze([coreCmds, towers, siege, ghostMods, ghostPatrol, ghostRoute, ghostHunt, ghostOrders, ghostAmbush, ghostPosition, ghostSpread, artifacts, portals, mission, spawnShield, tempo, gates]);

const REGISTRY = Object.freeze(Object.fromEntries(STD_PLUGINS.map(p => [p.id, p])));

// Test config only (net §8.1): the plugins a test may add by id, as module
// paths from the repo root (the form PAC_TEST_PLUGINS takes on the relay).
// Never in STD_PLUGINS or REGISTRY: the page imports one only behind
// ?plugins=<id> and joins it with registryWith; the lobby never offers it.
const TEST_PLUGINS = Object.freeze({
  probe: "test-b0/fixtures/probe-plugin/index.js",
  siegewin: "test-b0/fixtures/siege-win-plugin/index.js",   // siege Task 21 gate
});

// REGISTRY plus the given plugin objects (a superset for pluginsFor); an
// id REGISTRY already has throws.
function registryWith(extra){
  const reg = Object.assign({}, REGISTRY);
  for (const p of extra){
    if (Object.prototype.hasOwnProperty.call(reg, p.id)) throw new Error("plugin twice: " + p.id);
    reg[p.id] = p;
  }
  return Object.freeze(reg);
}

// ids -> plugin objects in the given order; throws on an unknown id.
// `registry` defaults to REGISTRY (a test may pass its own superset).
function pluginsFor(ids, registry = REGISTRY){
  if (!Array.isArray(ids)) throw new Error("plugins: expected an array of ids");
  return ids.map(id => {
    if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(registry, id))
      throw new Error("unknown plugin: " + JSON.stringify(id));
    return registry[id];
  });
}

export { STD_PLUGINS, REGISTRY, TEST_PLUGINS, registryWith, pluginsFor };
