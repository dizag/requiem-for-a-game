// src/app/audio/danger.js — when my hero is in danger, for the danger riff:
// a hunting ghost (not eaten, shown to me, not frightened of me) within
// `near` cells of my hero while I play. The riff fires only on entering the
// danger; the danger ends when every hunter is farther than `clear` cells
// (clear >= near, so standing on the edge does not retrigger it). Display
// only: a read of my loop's View; the core knows nothing of it.
//   createDanger({near, clear}, emit) -> {view(v, info), on()}; emit() on entry;
//   info.away: my hero is parked / due back.

import { ghostsMine } from "../ghosts-mine.js";

const mine = (v) => v.heroes[v.me];

// any of these: there is no danger to hear now
const CALM = [
  (v) => v.state !== "play",
  (v) => Number.isInteger(v.watching) || !!(v.net && v.net.watch),
  (v, info) => !!info.away,
  (v) => !mine(v) || !mine(v).alive || !!mine(v).shield,
  // the owner of an owned maze holding every flag: the ghosts are its own
  ghostsMine,
];

// the ghosts run from a powered hero: outside owned any alive hero on power,
// in owned only from my powered hero (an attacker; draw.js frightFor's rule)
const FRIGHT = {
  owned: (v) => !!mine(v) && mine(v).pow > 0,
  other: (v) => v.heroes.some((h) => h.alive && h.pow > 0),
};
const frightened = (v) => (v.mode === "owned" ? FRIGHT.owned : FRIGHT.other)(v);
const hunts = (g) => !g.eaten && !(g.see && g.see.maze === false);

/** the distance in cells from my hero to the nearest hunting ghost; Infinity when calm or none */
export function threatDistance(v, info = {}){
  if (!v || !Array.isArray(v.heroes) || !Array.isArray(v.ghosts)) return Infinity;
  if (CALM.some((calm) => calm(v, info)) || frightened(v)) return Infinity;
  const h = mine(v);
  return v.ghosts.filter(hunts).reduce((m, g) => Math.min(m, Math.hypot(g.x - h.x, g.y - h.y)), Infinity);
}

export function createDanger({ near, clear }, emit){
  let inDanger = false;
  return {
    view(v, info = {}){
      const d = threatDistance(v, info);
      if (!inDanger && d <= near){ inDanger = true; emit(); }
      else if (inDanger && !(d <= clear)) inDanger = false;
    },
    on: () => inDanger,
  };
}
