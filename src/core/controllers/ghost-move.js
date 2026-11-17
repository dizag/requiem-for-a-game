// ghost-move.js — the ghost's movement controller (state machine Task 3): the
// same loop and events as the hero's (move.js). The listener decides, also
// whether a blocked step stops the ghost or turns it back.
"use strict";

import { move } from "./move.js";
import { SCALE, SUB_MS, PERMILLE } from "../units.js";

export function moveGhost(g, budget, maze, emit){
  move(g, budget, maze, emit);
}

// ‰ of a mc per substep at pace (ms per cell) and k (‰ of it): the amount
// sim.js adds to a ghost's carry g.bacc (whole mc move, the rest is kept)
export const ghostBudgetMil = ({ pace, k }) =>
  (Math.floor(SUB_MS * SCALE * PERMILLE / pace) * k / PERMILLE) | 0;

// mc per substep at pace (ms per cell) and k (‰ of it), at ‰ resolution
export const ghostBudget = (speed) => (ghostBudgetMil(speed) / PERMILLE) | 0;
