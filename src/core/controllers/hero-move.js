// hero-move.js — the hero's movement controller (state machine Task 3): it
// moves the hero by a budget and emits atCenter / enterCell / hitWall (the
// loop and the payloads are in move.js). The listener decides.
"use strict";

import { move } from "./move.js";
import { SCALE, SUB_MS, PERMILLE } from "../units.js";

export function moveHero(m, budget, maze, emit){
  move(m, budget, maze, emit);
}

// mc per substep at pace (ms per cell) and k (‰ of it)
export const heroBudget = ({ pace, k }) =>
  (Math.floor(SUB_MS * SCALE / pace) * k / PERMILLE) | 0;
