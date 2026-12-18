// src/app/draw/camera.js — the angle of the camera behind a hero AS IT IS DRAWN. It reads the
// drawn hero's heading only (never the world: the world's own camTarget turns when a tick lands,
// the drawn hero up to a few ticks later or, for my own sent turn (ports/steer.js), earlier — a camera on the
// world's angle swung away from the boat it follows). Each change of the drawn heading turns the
// goal by the one rule (core/cam-turn.js: a quarter left or right, a half turn round the side of
// the last quarter); the angle eases to it. A hero drawn at once somewhere else (respawn, portal,
// another hero to watch) puts the goal behind its heading by the shortest way.
// Pure: a heading and a time in, an angle out.
//   o.cfg: DRAW (camEaseMs, camSnapRad)
import { DRAW } from "../../config/draw.js";
import { camTurn } from "../../core/cam-turn.js";

const QUARTER = Math.PI / 2;
const behind = (h) => -h * QUARTER;                       // heading north: 0; east: a quarter right
// the angle equal to `a` (mod a full turn) nearest to `near`
const nearest = (a, near) => a + Math.round((near - a) / (2 * Math.PI)) * 2 * Math.PI;

export function createDrawCam({ cfg = DRAW } = {}){
  let goal = 0, angle = 0, h = null, side = -1;           // side: the last quarter turn (-1 left, 1 right)
  function turnTo(newH, jump){
    if (h === null || jump){ goal = nearest(behind(newH), goal); h = newH; return; }
    if (newH === h) return;
    const d = camTurn(h, newH, side);
    if (Math.abs(Math.abs(d) - QUARTER) < 1e-9) side = d > 0 ? -1 : 1;
    goal += d; h = newH;
  }
  /** hero: the drawn hero {h, snapped} or null (none); dtMs: the frame's time; hold: the camera
      does not turn (north up) -> the angle to draw with */
  function frame(hero, dtMs, hold = false){
    if (!hero || !(hero.h >= 0)) return angle;
    turnTo(hero.h, !!hero.snapped);
    if (hold) return angle;
    angle = Math.abs(goal - angle) < cfg.camSnapRad ? goal : angle + (goal - angle) * (1 - Math.exp(-(dtMs || 16) / cfg.camEaseMs));
    return angle;
  }
  return { frame, goal: () => goal };
}
