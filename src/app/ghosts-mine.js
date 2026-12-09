// src/app/ghosts-mine.js — one rule over the View (src/core/view.js), read
// by the danger riff (audio/danger.js) and by the loop, which hands it to the
// renderer as the frame's extra `calm` (no near-ghost frame): pure, no DOM.
// Owner 2026-12-09: in my own maze the ghosts are mine while I hold every
// flag; once one is taken (an attacker's or neutral) they are no longer
// mine, and they are again when I hold them all.
//   ghostsMine(v) -> true: the ghosts near me are no danger to me.

const owner = (v) => v.mode === "owned" && !!v.conquest && v.conquest.ownerSeat === v.me;
const allFlags = (v) => !v.siege || !Array.isArray(v.siege.towers) || v.siege.towers.every((t) => t.holder === v.me);

/** in my own maze, holding every flag: the ghosts are mine */
export function ghostsMine(v){
  return !!v && owner(v) && allFlags(v);
}
