// plugins.cjs — the relay's plugin registry and rules ids (readPlugins,
// rulesHexOf).
/* Net §6.0: the room names its plugin set by ids (create {plugins}); the
   relay takes them from the same registry the page loads
   (src/plugins/index.js) and checks the page's rules hex against the
   sessionHash of THAT set (rulesHexOf). A create with rules and no plugins
   is the standard set. Test config only: PAC_TEST_PLUGINS = comma-separated
   module paths (from the repo root) whose default export joins this relay's
   registry; never set in play.
   SOLID split Task 14: this was module code of net-server.js; it still runs
   when net-server.js loads (readPlugins is called at its top, once).
   Requiring this module reads no environment. */
"use strict";
const path = require("path");
const NewCore = require("../../src/core/index.js");
const { DEFAULTS } = require("../../src/config/numbers.js");

/* State machine Task 17: the world's numbers are in the rules id; the relay
   and the page (src/app/main.js RULES_HEX) both hash config.json's DEFAULTS. */
const rulesHexOf = (set) => (NewCore.sessionHash(NewCore.loadPlugins(set), DEFAULTS) >>> 0)
  .toString(16).padStart(8, "0");

// the registry (the core's plus PAC_TEST_PLUGINS, from `root`), the standard
// ids and the standard rules hex (an admin's `watchable`: the same hash a
// create's rules are checked against)
function readPlugins(env, root) {
  const reg = Object.assign({}, NewCore.REGISTRY);
  for (const f of String(env.PAC_TEST_PLUGINS || "").split(",").filter(Boolean)) {
    const mod = require(path.resolve(root, f));
    const p = mod && mod.default ? mod.default : mod;
    reg[p.id] = p;
  }
  const stdIds = NewCore.STD_PLUGINS.map((p) => p.id);
  const pluginsOf = (ids) => NewCore.pluginsFor(ids, reg);
  // artifacts T10: the rules hex of any id list (record-upgrade.cjs)
  const rulesOf = (ids) => rulesHexOf(pluginsOf(ids));
  return Object.freeze({ stdIds, pluginsOf, stdRulesHex: rulesOf(stdIds), rulesOf });
}

module.exports = { readPlugins, rulesHexOf };
