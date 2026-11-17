// ghost-hunt — HUNT (ghost types Task 3): a ghost template that hunts. In an
// owned maze the owner gives a ghost the template kind "ghost.hunt" through
// ghost-patrol's {k:"tpl"} command: {k:"tpl", ghost, kind:"ghost.hunt"} — no
// fields of its own (any extra field is ignored). Stored entry {kind}.
// Such a ghost:
//   Speed   hook ghostSpeed -> w.numbers.HUNT_GSPD ‰ (config/numbers.js).
//   Target  hook ghostTarget, at a cell center: one BFS over the whole maze
//           from the ghost's cell (ghost-patrol's nearestIntruder, no
//           range limit); the intruder (alive hero, id !== w.ownerSeat) at
//           the smallest distance wins, ties -> lowest hero id, unreachable
//           ones are ignored; the answer is its cell (the core steers by BFS). No
//           intruder -> null: the core's owned wander.
// Touch: dim gTpl "hunt" (ghost-patrol declares the dim; no row of its own —
// the general siege rows decide).
// Check (state machine Task 2): tplHunt(w, g) for the states layer
// (src/config/layers/states.json): owned mode and a HUNT template, as
// today's ghostSpeed gate (the layer adds "!ordered" and "!rush").
// No layer, no legacyHash, no state: the entry is only {kind}.
// Pure: no DOM, no Math.random, no time.
import { key, nearestIntruder } from "../ghost-patrol/index.js";

const KIND = "ghost.hunt";

const mine = (w, g) => { const p = w.tpl[g.ci]; return !!p && p.kind === KIND; };

function ghostSpeed(w, g){
  return mine(w, g) ? w.numbers.HUNT_GSPD : null;
}

function ghostTarget(w, g){
  if (!mine(w, g)) return null;
  const n = nearestIntruder(w, Math.round(g.x / 1000), Math.round(g.y / 1000), Infinity);
  return n ? key(Math.round(n.h.x / 1000), Math.round(n.h.y / 1000)) : null;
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
  dims: [],
  layers: [],
  kinds: [],
  rules: [],
  actions: {},
  templates: [template],
  hooks: { ghostSpeed, ghostTarget },
  checks: { tplHunt: (w, g) => w.mode === "owned" && mine(w, g) },
};

export { KIND };
