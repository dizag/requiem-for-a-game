// src/ports/steer.js — the one small thing the input side tells the drawing. JSDoc typedefs only:
// no code. One way: the input side (src/app/loop-input.js, net-steer.js) reads the WORLD and
// decides what goes on the wire; the drawing (src/app/draw) follows the world and decides what is
// on the screen. Nothing of the drawing goes back to the input (owner 2026-12-18: "no delay in
// the graphics may affect how the controller is perceived"), and neither reads the other's parts:
//   SentTurn: the input -> the drawing. The turn code that REALLY went out — not the key that
//     was pressed: a press may send nothing, a turn back, two codes, or go a tick later
//     (net-steer.js). The drawing shows my turn early only on this.

/**
 * One turn code as it was sent.
 * @typedef {Object} SentTurn
 * @property {number} intent        1 left, 2 right (a side turn: the only codes that carry a junction)
 * @property {number[]|null} cell   [cx, cy] the junction in the code; null: it carries none
 * @property {number} to            the hero's want once the code has run (a compass direction)
 * @property {number|null} wait     ticks the world runs before the tick that takes the code
 *                                  (the lockstep's stamp, not a guess); null: not known
 */
export {};
