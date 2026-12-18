// src/ports/steer.js — the two small things the input side and the drawing tell each other.
// JSDoc typedefs only: no code. The input side (src/app/loop-input.js, net-steer.js) decides what
// goes on the wire; the drawing (src/app/draw) decides what is on the screen; neither reads the
// other's parts:
//   DrawnHero: the drawing -> the input. Where my hero is drawn now — a turn names the junction
//     the player SAW (app/seen-cell.js), and that is the drawn hero, not the world's.
//   SentTurn: the input -> the drawing. The turn code that REALLY went out — not the key that
//     was pressed: a press may send nothing, a turn back, two codes, or go a tick later
//     (net-steer.js). The drawing shows my turn early only on this.

/**
 * @typedef {Object} DrawnHero
 * @property {number} x   mc (1000 per cell)
 * @property {number} y
 * @property {number} h   heading, a compass direction 0..3
 */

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
