// src/app/loop-seen.js — the loop's part of the turn where the player saw
// the hero (owner 2026-12-18): it notes my hero after every net tick
// (seen-track.js), takes the drawing's clock from each frame (smooth.js) and
// answers, for a pressed direction, the junction cell to put in the code
// (seen-cell.js, with the world's own early / late turn windows); once that
// code is sent, my hero is drawn turning there at once (own-turn.js) and the camera
// behind it with it (own-cam.js). Net only:
// solo draws one tick behind with no input delay, its codes stay as they were.
import { createSeenTrack } from "./seen-track.js";
import { seenCell } from "./seen-cell.js";
import { createOwnTurn } from "./own-turn.js";
import { ownCamTarget } from "./own-cam.js";
import { SCALE } from "../core/units.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installSeen(L) {
  const { S, net } = L;
  const track = createSeenTrack();
  const own = createOwnTurn();        // my turn drawn from the press (own-turn.js)
  const openFor = (w) => (x, y) => w.canEnter("hero", x, y);
  let drawnAt = null;                 // the drawing's clock (fractional tick), null = none yet
  /** the world stepped: my hero's place at its tick */
  let noted = -1;                     // the last tick noted
  function seenNote(){
    if (!net) return;
    if (S.world.tick < noted) own.reset();          // back in time: a new world, its turns are not these
    noted = S.world.tick;
    track.note(S.world.tick, S.world.heroes[S.seat]);
  }
  /** a frame was drawn at the drawing's clock `at` */
  function seenDrawn(at){ drawnAt = Number.isFinite(at) ? at : null; }
  /** the pressed compass direction d -> [cx, cy] the player saw, or null */
  function seenCellFor(d){
    const w = S.world;
    if (!net || drawnAt === null || !w.heroes[S.seat]) return null;
    const n = w.numbers;
    // the hero as it is drawn: with the turns already pressed taken (own-turn.js)
    return seenCell(own.bend(track.at(drawnAt), drawnAt, Infinity), d, openFor(w), n.EARLY_TURN_MC, n.LATE_TURN_MC);
  }
  /** a turn code with the junction `cell` went out for the pressed direction d */
  function seenSent(cell, d){
    const w = S.world;
    own.expect({ cell, to: d, tick: w.tick, at: drawnAt ?? w.tick, open: openFor(w),
                 most: Math.ceil(w.numbers.SEEN_TURN_MC / SCALE) });
  }
  /** hero i of a kept tick t (a View's hero, in cells) -> as the frame at `clock` draws it */
  const seenBend = (h, i, t, clock) => (net && i === S.seat ? own.bend(h, t, clock, SCALE) : h);
  /** the angle to ease the camera behind hero `me` to: my own hero's turns count from the press (own-cam.js) */
  const seenCam = (me) => (net && me === S.world.heroes[S.seat] ? ownCamTarget(me, own.heads(me, S.world.tick)) : me.camTarget);
  Object.assign(L, { seenNote, seenDrawn, seenCellFor, seenSent, seenBend, seenCam });
}
