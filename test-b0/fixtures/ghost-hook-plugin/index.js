// ghost-hook-plugin — a TEST-ONLY plugin (ghost types Task 1): exercises the
// core's ghost hooks with fixed answers, by template kind. Never in
// STD_PLUGINS, REGISTRY or TEST_PLUGINS: test-b0/ghost-hooks.test.mjs passes
// it to createWorld directly. (package.json here marks this folder ESM.)
//   "test.slow"  about half the normal speed: the machine tables (state
//                machine Task 5) add the state "testSlow" (check
//                tplTestSlow) and its speed row × ghosts.onDot.speed (543 ‰)
//   "test.none"  no answer to any hook (the core's defaults)
//   "test.stay"  -1 (stay on this cell): the layer ghostTemplate (state
//                machine Task 8), state "testStay" (check tplTestStay),
//                aim and target the method testStayHere
//   "test.tag"   the tag "stealth" (a tag the View's visibility layer reads):
//                the layer ghostTemplate at ghost.tags (state machine Task
//                16, was the hook ghostTags), state "testTag" (check
//                tplTestTag), the method testTagStealth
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

// the machine tables: a plugin adds a state and a speed row for it, and a
// state with a template answer
const tables = {
  states: { testSlow: ["tplTestSlow"], testStay: ["owned", "tplTestStay"], testTag: ["tplTestTag"] },
  speed: { testSlow: { ghost: { pace: [["mul", "ghosts.onDot.speed"]] } } },
  ghostTemplate: { testStay: { ghost: { aim: [["testStayHere"]], target: [["testStayHere"]] } },
                   testTag: { ghost: { tags: [["testTagStealth"]] } } },
};

export default {
  id: "ghost-hook-test", version: 1,
  dims: [], layers: [], kinds: [], rules: [], actions: {},
  templates,
  hooks: {},
  cmds: {},
  tables,
  methods: { testStayHere: () => -1, testTagStealth: (acc) => [...(acc ?? []), "stealth"] },
  checks: { tplTestSlow: (w, g) => w.mode === "owned" && kindOf(w, g) === "test.slow",
            tplTestStay: (w, g) => kindOf(w, g) === "test.stay",
            tplTestTag: (w, g) => kindOf(w, g) === "test.tag" },
};
