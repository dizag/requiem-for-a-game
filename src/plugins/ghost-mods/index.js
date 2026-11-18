// ghost-mods — ghost modifiers (Task 1): the modifier slot and its command.
// A modifier rides in the ghost's template entry as w.tpl[ghost].mod
// ("stealth" | "rush"). The key exists ONLY while a modifier is set, so an
// entry without one is byte-identical to before and a world with no modifier
// hashes exactly as it did. One modifier per ghost at most.
// Command (net §6.2): {k:"mod", ghost, mod: "stealth"|"rush"|null}.
//   Check (CHECKS, in order, all must hold): owned mode, the owner's seat, an
//   integer ghost index in range, a template on that ghost (w.tpl[ghost] not
//   null), mod null or a key of MODS.
//   Apply (APPLY, by set/clear): set entry.mod, or delete the key for null.
//   The entry is changed in place, not through w.tplSet: the template stays
//   the same, so onTplSet (which drops the ghost's orders) does not fire.
//   No w.rnd() draw.
// {k:"tpl"} (ghost-patrol) stores a fresh entry, so a type change drops the
// modifier. The loader collects `mods` into bundle.mods; w.templateValid
// refuses a restored entry whose own `mod` key is not in it ("bad mod").
// Loaded right after siege, before the type plugins.
// Speed (state machine Task 5): the machine tables — the state "rush"
// (rushNear, not ordered) and its speed row, × ghosts.rush.speed ‰ of the
// ghost's own pace; ghost-hunt's "hunt" state says "!rush", so RUSH beats
// the type's speed.
// Tags (Task 3; the hook ghostTags until state machine Task 16): the state
// "modTagged" (check modHasTags: the ghost's modifier has tags) and its row
// ghostTemplate.ghost.tags, the method modTags: MODS[mod].tags(w, g)
// (stealth.js: ["stealth"]) added to the list; the View's visibility layer
// reads the tags (w.ghostTags).
// View (final review fix 1): viewData -> the templated ghosts' modifiers for
// the owner's command panel (it starts its modifier row from the picked
// ghost's), only while the panel is open (extras.panelOpen) and some ghost
// has one; else null (no entry), so a View with no modifier is as before.
// Checks (state machine Task 2): rushNear(w, g) for the "rush" state — true
// exactly when the RUSH conditions hold:
// owned mode, the ghost's modifier is "rush" (so it has a template) and
// rush.near (live ghost, no w.frt, an intruder within RUSH_RANGE). The
// "not ordered" gate is the layer's own "!ordered".
// Pure: no DOM, no Math.random, no time.
import rush from "./rush.js";
import stealth from "./stealth.js";
import tables from "./tables.json" with { type: "json" };

const MODS = Object.freeze({
  stealth,
  rush,
});

const isInt = Number.isInteger;

// the modifier of ghost g (its template entry's `mod`), or null
function modOf(w, g){
  const p = w.tpl && w.tpl[g.ci];
  return p && Object.hasOwn(p, "mod") ? p.mod : null;
}

// the {k:"mod"} checks, in order; the first false refuses
const CHECKS = [
  (w, seat, c) => w.mode === "owned",
  (w, seat, c) => seat === w.ownerSeat,
  (w, seat, c) => isInt(c.ghost) && c.ghost >= 0 && c.ghost < w.ghosts.length,
  (w, seat, c) => !!w.tpl[c.ghost],
  (w, seat, c) => c.mod === null || (typeof c.mod === "string" && Object.hasOwn(MODS, c.mod)),
];

const APPLY = {
  set: (entry, mod) => { entry.mod = mod; },
  clear: (entry) => { delete entry.mod; },
};

const cmds = {
  mod: {
    check: (w, seat, c) => CHECKS.every(f => f(w, seat, c)),
    apply(w, seat, c){ APPLY[c.mod === null ? "clear" : "set"](w.tpl[c.ghost], c.mod); },
  },
};

// the ghost's modifier entry of MODS, or NONE (no modifier)
const NONE = Object.freeze({});
const modEntry = (w, g) => MODS[modOf(w, g)] ?? NONE;

// the View entry: {ghosts: [{ghost, ci, mod}]} (tpl key = g.ci), or null
function viewData(w, extras){
  if (!(extras && extras.panelOpen)) return null;
  const tpl = w.tpl || [];
  const ghosts = [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (p && Object.hasOwn(p, "mod")) ghosts.push({ ghost: i, ci: i, mod: p.mod });
  }
  return ghosts.length ? { ghosts } : null;
}

const checks = {
  rushNear: (w, g) => w.mode === "owned" && modOf(w, g) === "rush" && rush.near(w, g),
  modHasTags: (w, g) => typeof modEntry(w, g).tags === "function",
};

// the machine's methods (contract fn(acc, env) -> acc): the row
// ghostTemplate.ghost.tags of the state modTagged adds the modifier's tags
const methods = {
  modTags: (acc, { world, subject }) => [...(acc ?? []), ...modEntry(world, subject).tags(world, subject)],
};

export default {
  id: "ghost-mods", version: 1,
  layers: [],
  kinds: [],
  mods: Object.keys(MODS),
  hooks: {},
  cmds,
  tables,
  methods,
  checks,
  viewData,
};

export { MODS, modOf };
