// src/app/seen-cell.js — which junction the player meant, from what the
// screen showed (owner 2026-12-18: "on the slow Mac I cannot turn where I
// see the hero"). Pure: the drawn hero, the pressed side, the hero's open
// cells and the turn windows in; the cell to put in the code out
// (src/core/input-code.js; the core turns there: controllers/seen-turn.js).
// The same windows as the world's own early and late turns: a press drawn
// up to `late` mc past an open centre means that centre; one drawn up
// to `early` mc before the next centre open that way means that one; with
// both in reach, the nearer of the two.
// Anything else: null, the press goes as it always did.
//   drawn: {x, y, h} in mc (the drawn hero: ports/steer.js DrawnHero); d: the pressed compass direction
//   open(cx, cy): the hero's open cells; early, late: mc
import { SCALE, DIRS } from "../core/units.js";

const isSide = (h, d) => d !== h && (d - h + DIRS.length) % 2 === 1;

// the centres behind and ahead of a body along its heading: [cx, cy, mc to it]
function around(m){
  const [dx, dy] = DIRS[m.h];
  const along = dx === 0 ? m.y * dy : m.x * dx;           // position along the heading
  const back = Math.floor(along / SCALE) * SCALE;         // the centre at or behind
  const cell = (a) => (dx === 0 ? [Math.round(m.x / SCALE), (a * dy) / SCALE] : [(a * dx) / SCALE, Math.round(m.y / SCALE)]);
  return { behind: [...cell(back), along - back], ahead: [...cell(back + SCALE), back + SCALE - along] };
}

export function seenCell(drawn, d, open, early, late){
  if (!drawn || !(drawn.h >= 0 && drawn.h < DIRS.length) || !isSide(drawn.h, d)) return null;
  const opens = (cx, cy) => open(cx, cy) && open(cx + DIRS[d][0], cy + DIRS[d][1]);
  const { behind, ahead } = around(drawn);
  const back = behind[2] <= late && opens(behind[0], behind[1]);
  const fore = ahead[2] <= early && opens(ahead[0], ahead[1]);
  // both in reach: the nearer one (a press made just before a junction means that junction, not
  // the one the hero left most of a cell ago: the world would pull the hero back to it)
  if (back && fore) return behind[2] <= ahead[2] ? [behind[0], behind[1]] : [ahead[0], ahead[1]];
  if (back) return [behind[0], behind[1]];
  return fore ? [ahead[0], ahead[1]] : null;
}
