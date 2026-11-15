// plugins/index.js — the standard plugin list, in its fixed load order
// (spec §11). Kept out of src/core/plugins.js so the loader never imports a
// plugin: plugins import core helpers, the core imports only this list.
// Task 10 added ghostPatrol (the player's ghost template); net protocol
// §6.2 put coreCmds first (the commands no other plugin owns).
// Net §6.0: REGISTRY names every plugin a room may ask for by id; the page
// and the relay load this same file, so a room's plugin set travels as ids.
import coreCmds from "./core-cmds/index.js";
import towers from "./towers/index.js";
import ghostPatrol from "./ghost-patrol/index.js";

const STD_PLUGINS = Object.freeze([coreCmds, towers, ghostPatrol]);

const REGISTRY = Object.freeze(Object.fromEntries(STD_PLUGINS.map(p => [p.id, p])));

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

export { STD_PLUGINS, REGISTRY, pluginsFor };
