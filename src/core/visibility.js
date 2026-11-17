// visibility.js — who sees a ghost where (ghost modifiers Task 3). All ghost
// data goes to every player; what a viewer is shown is decided here, per
// viewer and per place, by the rows of src/config/decisions/visibility.json
// (first match wins, src/core/decide.js). A later "fog of war" is new rows
// and new named tests, not a change in the renderer.
// ctx: {owner: boolean (the maze's owner seat or its commander tab),
//       place: "maze" | "minimap", tags: string[] (w.ghostTags(g))}.
// Knows no plugin: only tag strings. Pure: no DOM, no Math.random, no time.
import { compileTable, decide } from "./decide.js";
import VISIBILITY from "../config/decisions/visibility.json" with { type: "json" };

const TESTS = {
  owner: (ctx) => ctx.owner,
  stealthOnMinimap: (ctx) => ctx.place === "minimap" && ctx.tags.includes("stealth"),
};
const ACTS = {
  show: () => true,
  hide: () => false,
};

const GHOST = compileTable("visibility.ghost", VISIBILITY.ghost, TESTS, ACTS);

// the places a View asks about for each ghost
const PLACES = Object.freeze(["maze", "minimap"]);

/** @returns {boolean} this viewer is shown the ghost at ctx.place */
function seeGhost(ctx){
  return decide(GHOST, ctx);
}

export { seeGhost, PLACES };
