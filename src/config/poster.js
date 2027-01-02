// src/config/poster.js — the light that flashes along the poster's line, on the game's own waiting screen.
// The pages' one is index.html's wait-flash: keep the two alike.
//   ms: one round; peak: the share of it where the light is full; dark: where it is out again
export const POSTER_FLASH = Object.freeze({ ms: 1600, peak: 0.25, dark: 0.55 });
