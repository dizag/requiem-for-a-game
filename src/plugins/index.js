// plugins/index.js — the standard plugin list, in its fixed load order
// (spec §11). Kept out of src/core/plugins.js so the loader never imports a
// plugin: plugins import core helpers, the core imports only this list.
// Task 10 adds ghostPatrol: [towers, ghostPatrol].
import towers from "./towers/index.js";

const STD_PLUGINS = Object.freeze([towers]);

export { STD_PLUGINS };
