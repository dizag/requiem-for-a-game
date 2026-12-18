// src/app/loop-seen.js — the loop's part of the turn where the player saw
// the hero (owner 2026-12-18): it notes my hero after every net tick
// (seen-track.js), takes the drawing's clock from each frame (smooth.js) and
// answers, for a pressed direction, the junction cell to put in the code
// (seen-cell.js, with the world's own early / late turn windows). Net only:
// solo draws one tick behind with no input delay, its codes stay as they were.
import { createSeenTrack } from "./seen-track.js";
import { seenCell } from "./seen-cell.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installSeen(L) {
  const { S, net } = L;
  const track = createSeenTrack();
  let drawnAt = null;                 // the drawing's clock (fractional tick), null = none yet
  /** the world stepped: my hero's place at its tick */
  function seenNote(){
    if (net) track.note(S.world.tick, S.world.heroes[S.seat]);
  }
  /** a frame was drawn at the drawing's clock `at` */
  function seenDrawn(at){ drawnAt = Number.isFinite(at) ? at : null; }
  /** the pressed compass direction d -> [cx, cy] the player saw, or null */
  function seenCellFor(d){
    const w = S.world;
    if (!net || drawnAt === null || !w.heroes[S.seat]) return null;
    const n = w.numbers;
    return seenCell(track.at(drawnAt), d, (x, y) => w.canEnter("hero", x, y),
                    n.EARLY_TURN_MC, n.LATE_TURN_MC);
  }
  Object.assign(L, { seenNote, seenDrawn, seenCellFor });
}
