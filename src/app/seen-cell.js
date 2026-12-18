// src/app/seen-cell.js — which junction a side press means. Judged against the WORLD's hero at
// the latest tick this page has run, never against the drawing (owner 2026-12-18: "the real game,
// not the visualisation, must be as responsive as possible; no delay in the graphics may affect
// how the controller is perceived"). A press lands D + 1 ticks after it is sent and the hero runs
// on meanwhile, so the press says which junction it was made at: the cell goes in the code
// (src/core/input-code.js) and the core turns there (controllers/seen-turn.js).
// Pure: the world's hero, the pressed side, the hero's open cells and the input side's two windows
// (src/config/steer.js) in; the cell to put in the code out.
// A press with the hero up to `late` mc past an open centre means that centre; one up to `early`
// mc before the next centre open that way means that one; with both in reach, the nearer of the two.
// Anything else: null, the press goes with no junction (the want waits by the world's own rules).
//   hero: {x, y, h} in mc (the world's hero); d: the pressed compass direction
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

export function seenCell(hero, d, open, early, late){
  if (!hero || !(hero.h >= 0 && hero.h < DIRS.length) || !isSide(hero.h, d)) return null;
  const opens = (cx, cy) => open(cx, cy) && open(cx + DIRS[d][0], cy + DIRS[d][1]);
  const { behind, ahead } = around(hero);
  const back = behind[2] <= late && opens(behind[0], behind[1]);
  const fore = ahead[2] <= early && opens(ahead[0], ahead[1]);
  // both in reach: the nearer one (a press made just before a junction means that junction, not
  // the one the hero left most of a cell ago: the world would pull the hero back to it)
  if (back && fore) return behind[2] <= ahead[2] ? [behind[0], behind[1]] : [ahead[0], ahead[1]];
  if (back) return [behind[0], behind[1]];
  return fore ? [ahead[0], ahead[1]] : null;
}
