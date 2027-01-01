// src/app/guards/alarm.js — which guards have their police lights on. A
// picture only: every page works it out for itself from the View, the core
// never reads it. Owner 2027-01-01: a guard that has sniffed out a player and
// is after it flashes, but not once the player has taken the maze.
//   alarms(view, {commander}) -> a boolean per guard, in the View's order
// The guard's own side is the core's word (ViewGhost.hunts). None is lit:
//   - outside a running round, or in a maze already won;
//   - for the owner of an owned maze holding every flag, in its ship or its
//     commander tab: the guards are its own. Its attackers see them lit, and
//     so does the owner once a flag is lost: they are after it again;
//   - while the guards look frightened to me.
import { ghostsMine } from "../ghosts-mine.js";
import { frightened } from "../frightened.js";

// a commander tab has no ship: it looks with the owner's eyes
const asOwner = (v) => ({ ...v, me: v.conquest?.ownerSeat });
const EYES = { true: asOwner, false: (v) => v };

const QUIET = [
  (v) => v.state !== "play",
  (v) => v.mode !== "owned" && !!v.conquest?.conquered,   // the flag outlives the win in a maze then owned
  (v, commander) => ghostsMine(EYES[!!commander](v)),
  frightened,
];

const inGate = (v, i) => !!v.plugins?.gates?.guards?.includes(i);
const shown = (g) => !g.see || g.see.maze;

export function alarms(v, { commander = false } = {}){
  const quiet = QUIET.some((no) => no(v, commander));
  return v.ghosts.map((g, i) => !quiet && !!g.hunts && !g.eaten && shown(g) && !inGate(v, i));
}
