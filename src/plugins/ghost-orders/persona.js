// persona.js — the ghosts' characters (owner 2026-12-08): a group sent after
// one hero must not walk in one file, and no ghost ever stops. A ghost's
// character is its colour index mod 4 (PERSONAS, in that order); no w.rnd().
// leadCell(w, g, hero, persona) -> the cell a chasing ghost of that
// character heads for: the end of a corridor from the hero's cell (at most
// PERSONA_AHEAD steps), in the first open of its turns (TURNS: 0 = the
// hero's heading, 1 / 3 = a side, 2 = behind); the hero's cell when none is
// open, or when the ghost is already within PERSONA_AHEAD path steps of the
// hero (then it goes straight for it). The rusher has no turns: always the
// hero's cell (ghost-orders' orderHeroCell). Pure: no state, no DOM.
import { bfs, key } from "../ghost-patrol/index.js";
import { DIRS } from "../../core/units.js";
import { cellOf } from "../../core/machine/util.js";
import { corridorEnd } from "./corridor.js";

const PERSONAS = Object.freeze(["rush", "flank", "cut", "wilful"]);
const TURNS = Object.freeze({ flank: [0], cut: [2], wilful: [1, 3, 2] });

const personaOf = g => PERSONAS[g.ci % PERSONAS.length];
const is = name => (w, g) => personaOf(g) === name;
const PERSONA_CHECKS = Object.freeze({
  persRush: is("rush"), persFlank: is("flank"), persCut: is("cut"), persWilful: is("wilful"),
});

function leadCell(w, g, hero, persona){
  const ahead = w.numbers.PERSONA_AHEAD;
  const h = cellOf(hero), at = key(h.x, h.y), me = cellOf(g);
  if (bfs(w, me.x, me.y, null, ahead).has(at)) return at;
  const heading = hero.h >= 0 && hero.h < DIRS.length ? hero.h : 0;
  for (const t of TURNS[persona]){
    const k = corridorEnd(w, h.x, h.y, (heading + t) % DIRS.length, ahead);
    if (k !== null) return k;
  }
  return at;
}

export { PERSONAS, PERSONA_CHECKS, personaOf, leadCell };
