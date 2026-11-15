// plugins/index.js — the standard plugin list, in its fixed load order
// (spec §11). Kept out of src/core/plugins.js so the loader never imports a
// plugin: plugins import core helpers, the core imports only this list.
// Task 10 added ghostPatrol (the player's ghost template); net protocol
// §6.2 put coreCmds first (the commands no other plugin owns).
import coreCmds from "./core-cmds/index.js";
import towers from "./towers/index.js";
import ghostPatrol from "./ghost-patrol/index.js";

const STD_PLUGINS = Object.freeze([coreCmds, towers, ghostPatrol]);

export { STD_PLUGINS };
