// src/app/frightened.js — one rule over the View (src/core/view.js): do the
// ghosts look frightened to me? Outside owned any alive hero on power frightens
// them, in owned only my own (an attacker; the renderers' frightFor says the
// same). Pure, no DOM. Read by the danger riff (audio/danger.js) and the
// guards' police lights (guards/alarm.js).
const mine = (v) => v.heroes[v.me];
const onPower = (h) => !!h && h.alive && h.pow > 0;

const FRIGHT = {
  owned: (v) => onPower(mine(v)),
  other: (v) => v.heroes.some(onPower),
};
export const frightened = (v) => (v.mode === "owned" ? FRIGHT.owned : FRIGHT.other)(v);
