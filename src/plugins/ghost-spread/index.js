// ghost-spread — the ghosts keep apart (owner 2026-12-08: they must not move
// together, in pairs or in one file, and no ghost ever stops). Every ghost
// has the same pace and the core steers each one down the same shortest
// path, so two that met (in the nest's doorway, on the way to one point, at
// a caught hero) stayed on one spot for good. Three rules for every living
// ghost of an owned maze, whatever it is doing, and two of them (the slower
// one behind, its own way to the hero it chases) for a maze nobody owns yet
// (owner 2026-12-09: there the four chased the hero in one file):
//   the one behind is slower   state spreadTrail, any maze (./crowd.js trailing: right
//       behind another ghost, within SPREAD_GAP cells): its speed is
//       SPREAD_GSPD ‰ of its own, so a pair on one spot comes apart. It
//       never stops.
//   the way there is its own   the last row of the layers ghostOrder and
//       ghostTemplate (state spreadOn; this plugin loads after every ghost
//       plugin, so its method gets their answer): a far cell becomes the
//       next cell of this ghost's own way to it (./route.js stepTo).
//   a chaser's own way        state spreadChase (the core's chasing, a maze
//       nobody owns): its row of the layer ghostBehavior comes after the
//       core's chaseNearest and turns the ghost onto its own way (./chase.js).
//   a free one turns aside     a ghost with no order and no template whose
//       way on is taken (within SPREAD_SIGHT cells) takes a free side exit
//       instead; none free = no answer (the core's own walk).
// An order's other answers (none, stay, roam) and a template's "no aim"
// (for a ghost that has a template) pass through unchanged.
// No world layer, no state, no w.rnd(). Pure: no DOM, no Math.random, no time.
import { DIRS } from "../../core/units.js";
import { cellOf, keyOf } from "../../core/machine/util.js";
import { taken, trailing, exitsOf, crowded } from "./crowd.js";
import { stepTo } from "./route.js";
import { chaseOwn } from "./chase.js";
import tables from "./tables.json" with { type: "json" };

// a free ghost's side step: the first free exit when its way on is taken
function aside(w, g){
  const sight = w.numbers.SPREAD_SIGHT;
  if (!taken(w, g, g.h, sight)) return null;
  const c = cellOf(g);
  const d = exitsOf(w, g).find(e => e !== g.h && !taken(w, g, e, sight));
  return d === undefined ? null : keyOf(c.x + DIRS[d][0], c.y + DIRS[d][1]);
}

// an answer's kind: a cell key, nothing, or a sign (-1 stay, -2 roam)
const kindOf = k => (k === null || k === undefined ? "none" : k >= 0 ? "cell" : "sign");
const same = (w, g, k) => k;
const none = () => null;
const routed = (w, g, k) => stepTo(w, g, k);
// a ghost with no template is free: it may turn aside
const FREE = { true: aside, false: none };
const free = (w, g, k) => FREE[!(w.tpl && w.tpl[g.ci])](w, g, k);
const ORDER = { cell: routed, none, sign: same };
const AIM = { cell: routed, none: free, sign: same };
// a bare world (no maze, no ghosts) keeps the answer it has
const kindIn = (w, k) => (crowded(w) ? kindOf(k) : "sign");
const by = table => (acc, { world, subject }) => table[kindIn(world, acc)](world, subject, acc);
// after the core's chaseNearest: its answer (false = turned, not staying) stays
const chase = (acc, { world, subject }) => { chaseOwn(world, subject); return acc; };

export default {
  id: "ghost-spread", version: 1,
  layers: [],
  kinds: [],
  templates: [],
  hooks: {},
  tables,
  methods: { spreadOrder: by(ORDER), spreadAim: by(AIM), spreadChase: chase },
  checks: { spreadTrailing: trailing },
};

export { aside };
