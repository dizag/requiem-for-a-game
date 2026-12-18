// src/app/loop-draw.js — where the loop joins the world and the drawing, through the Track port
// (src/ports/track.js) and nothing else (owner 2026-12-18: "the graphics and the real position
// are two separate things"):
//   the world's side: after every tick the feed writes the actors' control points (track/feed.js);
//   the drawing's side: each frame the drawing takes them and moves its own, drawn actors
//     (draw/drawing.js), and the camera turns behind the DRAWN hero (draw/camera.js);
//   my own turn: the input side says which turn code really went out (turnSent: ports/steer.js);
//     the drawing then shows that turn before the world's tick does. One way only: nothing of
//     the drawing goes back to the input (a press is judged against the world: loop-input.js).
// The loop's other parts know these calls: ticked (a tick ran), drawStep / drawView (a frame),
// turnSent.
import { createTrackFeed } from "./track/feed.js";
import { createDrawing } from "./draw/drawing.js";
import { createDrawCam } from "./draw/camera.js";
import { TICK } from "./loop-rules.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installDraw(L) {
  const { S } = L;
  const wallMs = () => (typeof performance !== "undefined" ? performance.now() : L.now());
  const track = createTrackFeed({ now: wallMs, turnMc: () => S.world.numbers.SEEN_TURN_MC });
  const drawing = createDrawing({ track, tickMs: TICK });
  const cam = createDrawCam();
  /** the world stepped a tick, `ago` ms before now (solo: the time already gone into the next one) */
  const ticked = (ago = 0) => track.publish(S.world, ago);
  /** a frame at ms, dt after the last: the drawn actors move and the camera turns behind hero i
      (hold: a camera that never turns) -> the camera's angle */
  function drawStep(ms, dt, i, hold){
    track.sync(S.world, L.steps());
    drawing.advance(ms);
    return cam.frame(drawing.hero(i), dt, hold);
  }
  /** the world's View -> the View to render: the actors where they are drawn */
  const drawView = (view, angle) => drawing.draw(view, { angle });
  /** my turn code went out (ports/steer.js SentTurn): one that carries a junction and a known
      tick is drawn from now on. The steer counts the lockstep's ticks, the drawing the world's:
      both step together while the world plays, so the code runs after the world's tick now + wait */
  function turnSent({ cell, to, wait }){
    if (!cell || wait === null) return;
    drawing.hint(S.seat, { cell, to, window: S.world.numbers.SEEN_TURN_MC, lands: S.world.tick + wait });
  }
  Object.assign(L, { ticked, drawStep, drawView, turnSent, drawnAt: drawing.at });
}
