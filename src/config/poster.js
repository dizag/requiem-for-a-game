// src/config/poster.js — the glint that runs along the poster's line, on the game's own waiting screen.
// The pages' one is index.html's poster-glint: keep the two alike.
//   ms: one round, one glint (the headlights, then the police car, in turns); pass: the share of it the glint takes to cross, then the line rests;
//   from: where it starts, off the picture, in shares of the picture's width and height (it ends opposite)
export const POSTER_GLINT = Object.freeze({ ms: 7000, pass: 0.6, from: Object.freeze([0.787, -0.549]) });
