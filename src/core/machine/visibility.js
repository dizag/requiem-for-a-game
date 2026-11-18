// visibility.js — the visibility layer's methods and checks (state machine
// Task 14; was the first-match table src/config/decisions/visibility.json).
//
// visibility[state][ghost][maze|minimap] (src/config/layers/visibility.json):
// whether a viewer is shown a ghost at a place. The subject is the View's
// ctx {owner, place, tags} (src/core/visibility.js seeGhost); there is no
// world. The states visOwner / visStealth / visPlain (states.json) are exclusive
// and cover every ctx (visOwner; !visOwner with the tag; !visOwner without it), so
// exactly one leaf runs by construction, no first-match, no list order. The
// loader refuses a visibility row other than ghost by a place (loader.js).
// Each method follows the machine's contract fn(acc, env, ...args) -> acc:
//   show  the ghost is shown (true);
//   hide  the ghost is not shown (false).
// Knows no plugin: only tag strings. Pure: no DOM, no Math.random, no time.
"use strict";

// the places a View asks about for each ghost
export const PLACES = Object.freeze(["maze", "minimap"]);
// the one object a visibility row has (loader.js vets it)
export const VIS_OBJ = "ghost";
// the tag that keeps a ghost off a foreign minimap (ghost-mods' stealth)
const STEALTH = "stealth";
const NONE = Object.freeze([]);

const METHODS = {
  show: () => true,
  hide: () => false,
};

// The checks the visibility states name (pure, the ctx only):
//   viewerOwns  the viewer is the maze's owner (its seat or commander tab);
//   tagStealth  the ghost carries the tag "stealth".
const CHECKS = {
  viewerOwns: (w, v) => Boolean(v.owner),
  tagStealth: (w, v) => (v.tags ?? NONE).includes(STEALTH),
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as VISIBILITY_METHODS, CHECKS as VISIBILITY_CHECKS };
