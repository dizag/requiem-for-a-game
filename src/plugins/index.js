// plugins/index.js — the standard plugin list, in its fixed load order
// (spec §11). Kept out of src/core/plugins.js so the loader never imports a
// plugin: plugins import core helpers, the core imports only this list.
// Task 10 added ghostPatrol (the player's ghost template).
import towers from "./towers/index.js";
import ghostPatrol from "./ghost-patrol/index.js";

const STD_PLUGINS = Object.freeze([towers, ghostPatrol]);

export { STD_PLUGINS };
