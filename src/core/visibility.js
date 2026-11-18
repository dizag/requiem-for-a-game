// visibility.js — who sees a ghost where (ghost modifiers Task 3). All ghost
// data goes to every player; what a viewer is shown is decided here, per
// viewer and per place, by the machine's visibility layer (state machine
// Task 14): visibility[state][ghost][maze|minimap] in
// src/config/layers/visibility.json, by the exclusive states visOwner /
// visStealth / visPlain (no first match, no list order; the methods and
// checks are in src/core/machine/visibility.js). A later "fog of war" is new
// base rows (states.json, visibility.json) and new named tests, not a change
// in the renderer. Plugin visibility rows load with the plugin's tables but
// never reach seeGhost: its machine is the base game's alone.
// ctx: {owner: boolean (the maze's owner seat or its commander tab),
//       place: "maze" | "minimap", tags: string[] (w.ghostTags(g))}.
// The ctx is the subject; there is no world. The machine is the base
// game's (no plugin rows). Knows no plugin: only tag strings.
// Pure: no DOM, no Math.random, no time.
import { loadPlugins } from "./plugins.js";
import { createMachine } from "./machine/machine.js";
import { PLACES, VIS_OBJ } from "./machine/visibility.js";

const LAYER = "visibility";
const MACHINE = createMachine(loadPlugins([]).machine);

/** @returns {boolean} this viewer is shown the ghost at ctx.place */
function seeGhost(ctx){
  return MACHINE.value(LAYER, VIS_OBJ, ctx.place, undefined, ctx);
}

export { seeGhost, PLACES };
