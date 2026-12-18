// src/config/draw.js — how the drawing follows the world (src/app/draw). Drawing only: the world,
// the HUD and the wire never see these.
// The drawing's clock (draw/clock.js, draw/lateness.js):
//   gain, maxAdj: the clock runs faster / slower by gain per tick it is off, at most maxAdj
//   snapTicks: further off than this, it jumps
//   minLag, maxLag (ticks): how far behind the newest tick it draws — at least one tick; more when
//     ticks come unevenly (wifi, a phone): the most a tick came late in the last windowTicks, plus
//     marginTicks; never past maxLag
//   windowTicks: 60 ticks = 3 s: one hitch (a slow frame pumps ticks in a burst that reads as
//     lateness) fades 3 s after it; wifi's steady jitter stays inside the window
//   marginTicks: 0.5 (measured on wifi-like jitter with the 3 s window)
//   coastTicks: ticks the clock may run PAST the newest tick when ticks are late (a stall): the
//     drawn actors keep going along their corridor (never through a wall) instead of stopping;
//     past it they wait. 6 ticks = 300 ms, with the lag that covers a stall of 350-550 ms
// The followers (draw/follower.js):
//   keep: control points kept per actor
//   catchUp: a drawn actor off its place moves this share faster until it is back on it
//     (farMc: and as many times faster as it is farMc away — a hero the world put back at a turn)
//   bodyMc: half the width a drawn actor needs for a straight cut across a junction: three tenths
//     of a cell keep it off the wall's corner
//   holdMc: a drawn actor that ran this little ahead of its place waits for it (no step back)
//   snapMc: further off than this (or with no way along the corridors), it is drawn there at once
// The world's side (track/feed.js):
//   jumpMc: an actor further than this from its place a tick ago did not walk there (a portal, a
//     respawn, a hop): a jump (one cell: no actor walks a cell in a tick)
//   feedKeep: ticks kept for the drawing between two frames (a catch-up replays thousands)
// My own turn, drawn from the press (draw/fold.js, loop-draw.js):
//   landTicks: ticks from a sent turn code to the world's tick that shows it: the lockstep's
//     input delay D and the step itself (D + 1; test-b0/draw-turn.test.mjs holds it to D)
//   slackTicks: ticks more the drawing keeps the turn before it gives the world's answer back
//     (a code that was lost, a hero that died)
//   foldKeep: turns kept at once (a quick second turn inside the side passage)
// The camera behind the drawn hero (draw/camera.js):
//   camEaseMs: the time constant its angle eases to the drawn hero's heading with
//   camSnapRad: closer than this it is there
export const DRAW = Object.freeze({
  gain: 0.1, maxAdj: 0.2, snapTicks: 8,
  minLag: 1, maxLag: 5, windowTicks: 60, marginTicks: 0.5, coastTicks: 6,
  keep: 12, catchUp: 0.3, farMc: 1000, bodyMc: 300, holdMc: 1500, snapMc: 3000,
  jumpMc: 1000, feedKeep: 16,
  landTicks: 4, slackTicks: 1, foldKeep: 4,
  camEaseMs: 105, camSnapRad: 0.003,
});
