// ghost-hook-plugin — a TEST-ONLY plugin (ghost types Task 1): exercises the
// core's ghost hooks with fixed answers, by template kind. Never in
// STD_PLUGINS, REGISTRY or TEST_PLUGINS: test-b0/ghost-hooks.test.mjs passes
// it to createWorld directly. (package.json here marks this folder ESM.)
//   "test.slow"  about half the normal speed: the machine tables (state
//                machine Task 5) add the state "testSlow" (check
//                tplTestSlow) and its speed row × ghosts.onDot.speed (543 ‰)
//   "test.none"  no answer to any hook (the core's defaults)
//   "test.stay"  ghostTarget -1 (stay on this cell)
//   "test.tag"   ghostTags ["stealth"] (a tag the View's visibility table reads)
// The owner sets one with the {k:"tpl"} command (ghost-patrol's cmds).
// Pure: no DOM, no time, no Math.random.
const KINDS = ["test.slow", "test.none", "test.stay", "test.tag"];
const kindOf = (w, g) => { const p = w.tpl[g.ci]; return p ? p.kind : null; };

const templates = KINDS.map(kind => ({
  kind,
  check: () => null,
  make: () => ({ kind }),
  valid: (w, p) => (p.kind === kind ? null : "bad kind"),
}));

// the machine tables: a plugin adds a state and a speed row for it
const tables = {
  states: { testSlow: ["tplTestSlow"] },
  speed: { testSlow: { ghost: { pace: [["mul", "ghosts.onDot.speed"]] } } },
};

export default {
  id: "ghost-hook-test", version: 1,
  dims: [], layers: [], kinds: [], rules: [], actions: {},
  templates,
  hooks: {
    ghostTarget: (w, g) => (kindOf(w, g) === "test.stay" ? -1 : null),
    ghostTags: (w, g) => (kindOf(w, g) === "test.tag" ? ["stealth"] : null),
  },
  cmds: {},
  tables,
  checks: { tplTestSlow: (w, g) => w.mode === "owned" && kindOf(w, g) === "test.slow" },
};
