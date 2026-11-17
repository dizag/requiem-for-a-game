// layers/index.js — the base game's machine tables (state machine). Each key
// is a layer: states (the state definitions, src/core/machine/states.js),
// speed (Task 5) and interaction (Task 6: what a collision or a cell entry
// does, keyed interaction[event][a][b][mode][rel][shield][aState][bState][tpl];
// the siege and towers plugins add their rows) and movement (Task 7: what a
// blocked step does, movement[state][hero|ghost][onBlock]: stop, reverse or
// pass; the block itself is the interaction layer's verdict, machine/probe.js). Plugins add rows of their own through their `tables` key
// (plugins.js bundle.machine): ghost-hunt the "hunt" state and its speed row,
// ghost-mods the "rush" state and its row. Base rows name only base checks.
// Pure data: no DOM, no Math.random, no time.
import states from "./states.json" with { type: "json" };
import speed from "./speed.json" with { type: "json" };
import interaction from "./interaction.json" with { type: "json" };
import movement from "./movement.json" with { type: "json" };

export const BASE_TABLES = Object.freeze({ states, speed, interaction, movement });
