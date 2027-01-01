// ghost-hunt — HUNT (ghost types Task 3): a ghost template that hunts. In an
// owned maze the owner gives a ghost the template kind "ghost.hunt" through
// ghost-patrol's {k:"tpl"} command: {k:"tpl", ghost, kind:"ghost.hunt"} — no
// fields of its own (any extra field is ignored). Stored entry {kind}.
// Such a ghost:
//   Speed   the machine tables (state machine Task 5): the state "hunt"
//           (tplHunt, not ordered, not rushing) and its speed row, ×
//           ghosts.hunt.speed ‰ of the ghost's own pace. "!rush" names
//           ghost-mods' state: ghost-hunt needs ghost-mods loaded (a clear
//           load error otherwise — the dependency is explicit, on purpose).
//   Target  the layer ghostTemplate (state machine Task 8: the state
//           "hunter" = owned + a HUNT entry, its aim and target the method
//           huntIntruder, pure), at a cell center: one BFS over the whole maze
//           from the ghost's cell (ghost-patrol's nearestIntruder, no
//           range limit); the intruder (alive hero, id !== w.ownerSeat) at
//           the smallest distance wins, ties -> lowest hero id, unreachable
//           ones are ignored; the answer is its cell (the core steers by BFS). No
//           intruder -> null: the core's owned wander.
// Touch: dim gTpl "hunt" (ghost-patrol declares the dim; no row of its own —
// the general siege rows decide).
// Check (state machine Task 2): tplHunt(w, g) for the states layer: owned
// mode and a HUNT template (the hunt row adds "!ordered" and "!rush").
// No world layer, no legacyHash, no state: the entry is only {kind}.
// Pure: no DOM, no Math.random, no time.
import { nearestIntruder } from "../ghost-patrol/index.js";
import { cellOf, cellKey } from "../../core/machine/util.js";
import tables from "./tables.json" with { type: "json" };

const KIND = "ghost.hunt";

const mine = (w, g) => { const p = w.tpl[g.ci]; return !!p && p.kind === KIND; };

function huntIntruder(acc, { world: w, subject: g }){
  const c = cellOf(g), n = nearestIntruder(w, c.x, c.y, Infinity);
  return n ? cellKey(n.h) : null;
}

const template = {
  kind: KIND,
  check: () => null,                         // the tpl command's checks are all
  make: () => ({ kind: KIND }),
  valid: (w, p) => (p.kind === KIND ? null : "bad kind"),
  gTpl: () => "hunt",
};

export default {
  id: "ghost-hunt", version: 1,
  layers: [],
  kinds: [],
  templates: [template],
  hooks: {},
  tables,
  methods: { huntIntruder },
  hunts: { templated: mine },                // it aims at nothing but an intruder
  checks: { tplHunt: (w, g) => w.mode === "owned" && mine(w, g) },
};
