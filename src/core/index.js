// src/core/index.js — public core API. Same names the old UMD pacman-core.js
// returned; later B0 tasks add to this list, never rename.
export { createWorld, fnv1a, parseLayout, SCALE, TICK_MS, SUB_MS, DEF_COLS, DEF_ROWS, KILL2 } from "./sim.js";
export { sessionHash, loadPlugins } from "./plugins.js";
export { STD_PLUGINS, REGISTRY, pluginsFor } from "../plugins/index.js";
