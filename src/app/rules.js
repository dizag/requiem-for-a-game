// src/app/rules.js — SOLID split Task 16: the page's rules, moved from
// main.js as they were: the test plugin ids of ?plugins=, the rules id
// (RULES_HEX) and the world maker a session's loop builds its world with.
// Stateless functions; Core, the registry and the shell are handed in.

// Test config only (net §8.1): ?plugins=<id,...> adds test plugins (ids of
// TEST_PLUGINS, others ignored) after the standard set, for the rooms this
// page creates and joins. Without it the set is STD_PLUGINS, as before.
function testPluginIds(search, testPlugins){
  return (new URLSearchParams(search).get("plugins") || "").split(",")
    .filter((id, i, a) => Object.hasOwn(testPlugins, id) && a.indexOf(id) === i);
}

// state machine Task 17: the world's numbers are in the rules id; the page
// and the relay (net-server.js rulesHexOf) both hash config.json's DEFAULTS
function rulesHexOf(core, ids, registry, defaults){
  return (core.sessionHash(core.loadPlugins(core.pluginsFor(ids, registry)), defaults) >>> 0)
    .toString(16).padStart(8, "0");
}

// world options: the room's rules (its worldOpts and plugin ids as they
// are, net §6.8), then the URL's map and the room's facts; a missing or
// broken map throws (maps-are-data: no generator to fall back to)
function worldMaker({ core, shell, registry }){
  return function makeWorld(seed, n, r){
    const opts = { ...(r || {}), seed: seed >>> 0, ...shell.mapOpts() };
    if (n > 1) opts.nHeroes = n;
    // the room's plugin ids, from this page's registry (a test plugin too)
    if (Array.isArray(opts.plugins) && opts.plugins.every((p) => typeof p === "string"))
      opts.plugins = core.pluginsFor(opts.plugins, registry);
    return core.createWorld(opts);
  };
}

export { testPluginIds, rulesHexOf, worldMaker };
