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
//   holdMc, meet: a drawn actor that ran up to holdMc ahead of its place on the same line does
//     not step back and does not wait: it goes on at `meet` of the place's speed until the place
//     is up with it (further ahead than that it walks back)
//   dash: the most a drawn actor moves in a frame, in frame's walks at its pace. Whatever the
//     place did (a story that changed, a turn given back) the drawn actor walks; what it cannot
//     walk to (snapMc) is drawn at once and flagged
//   leadTicks: an actor that stood and walks again: its first step is drawn over the last ticks
//     of the stand too (this many at most), so it leaves when the world is seen to, not a lag later
//   paceMc: the pace (mc a tick) of an actor not seen walking yet
//   paceUp: a tick's step up to this many times the pace so far is the new pace; a longer one is
//     a leap of the world (walked to by the dash), and the pace rises only this much for it
//   snapMc: further off than this (or with no way along the corridors), it is drawn there at once
// The world's side (track/feed.js):
//   jumpMc: an actor further than this from its place a tick ago did not walk there (a portal, a
//     respawn, a hop): a jump (one cell: no actor walks a cell in a tick)
//   feedKeep: ticks kept for the drawing between two frames (a catch-up replays thousands)
//   feedKeep: also where a world that was replaced, or that skipped ticks, stays marked (fresh)
//     until the drawing has taken it
// My own turn, drawn from the moment its code is sent (draw/fold.js, loop-draw.js): the steer
// says which tick the code runs at (ports/steer.js), so nothing here counts the input delay
//   foldKeep: turns kept at once (a quick second turn inside the side passage)
// The camera behind the drawn hero (draw/camera.js):
//   camEaseMs: the time constant its angle eases to the drawn hero's heading with
//   camSnapRad: closer than this it is there
export const DRAW = Object.freeze({
  gain: 0.1, maxAdj: 0.2, snapTicks: 8,
  minLag: 1, maxLag: 5, windowTicks: 60, marginTicks: 0.5, coastTicks: 6,
  keep: 12, catchUp: 0.3, farMc: 1000, bodyMc: 300, holdMc: 1500, meet: 0.5, dash: 3, paceMc: 150, paceUp: 2, leadTicks: 3, snapMc: 3000,
  jumpMc: 1000, feedKeep: 16,
  foldKeep: 4,
  camEaseMs: 105, camSnapRad: 0.003,
});
