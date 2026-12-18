// src/app/loop-draw.js — where the loop joins the world and the drawing, through the Track port
// (src/ports/track.js) and nothing else (owner 2026-12-18: "the graphics and the real position
// are two separate things"):
//   the world's side: after every tick the feed writes the actors' control points (track/feed.js);
//   the drawing's side: each frame the drawing takes them and moves its own, drawn actors
//     (draw/drawing.js), and the camera turns behind the DRAWN hero (draw/camera.js);
//   the press: a turn names the junction the player SAW — where the hero is drawn
//     (draw/seen-cell.js, with the world's own turn windows) — and the drawing is told of it at
//     once (a hint of my next corridor), so the drawn hero turns at the press.
// The loop's other parts know three calls: ticked (a tick ran), drawStep / drawView (a frame).
import { createTrackFeed } from "./track/feed.js";
import { createDrawing } from "./draw/drawing.js";
import { createDrawCam } from "./draw/camera.js";
import { seenCell } from "./draw/seen-cell.js";
import { TICK } from "./loop-rules.js";
import { SCALE } from "../core/units.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installDraw(L) {
  const { S, net } = L;
  const wallMs = () => (typeof performance !== "undefined" ? performance.now() : L.now());
  const track = createTrackFeed({ now: wallMs });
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
  /** the pressed compass direction d -> [cx, cy] the junction the player saw, or null. Net only:
      solo has no input delay, its codes stay as they were */
  function sawCell(d){
    const w = S.world, me = net ? drawing.hero(S.seat) : null;
    if (!me) return null;
    const n = w.numbers;
    return seenCell({ x: Math.round(me.x), y: Math.round(me.y), h: me.h }, d, (cx, cy) => track.open("hero", cx, cy),
                    n.EARLY_TURN_MC, n.LATE_TURN_MC);
  }
  /** my turn to d at the junction `cell` was pressed: the drawing takes it at once */
  const turnHint = (cell, d) => drawing.hint(S.seat, { cell, to: d, most: Math.ceil(S.world.numbers.SEEN_TURN_MC / SCALE) });
  Object.assign(L, { ticked, drawStep, drawView, sawCell, turnHint, drawnAt: drawing.at });
}
