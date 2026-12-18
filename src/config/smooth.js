// src/config/smooth.js — how the drawing runs behind the world (src/app/smooth.js). Drawing only:
// the world, the HUD and the wire never see these.
//   keep: ticks kept to draw between
//   gain, maxAdj: the drawing's clock runs faster / slower by gain per tick it is off, at most maxAdj
//   snapTicks: further off than this, it jumps
//   minLag, maxLag (ticks): how far behind the newest tick it draws — at least one tick (two to
//     draw between); more when ticks come unevenly (wifi, a phone), so a late one does not stop
//     the maze: the most a tick came late in the last windowTicks, plus marginTicks; never past maxLag
//   windowTicks: 60 ticks = 3 s (was 400 = 20 s; owner 2026-12-18: on a slow Mac every press lands
//     late). Each tick of lag is a tick the hero runs on the screen behind the world, so a press is
//     that much later than what the player saw. One slow frame (a join, a blast, GC) pumps ticks in a
//     burst that reads as lateness; with 20 s of memory a hitch every 20 s kept the lag at maxLag for
//     good. 3 s still holds the lag through wifi's steady jitter (its late ticks come every second or
//     so, well inside the window) and lets one hitch fade 3 s after it, not 20.
//   marginTicks: 0.5 (was 0.2): a shorter window sees a smaller worst late tick, so a little more
//     margin keeps the maze's stops as rare as before (measured on wifi-like jitter, 29 runs of a
//     minute: 44 stopped frames of 87 000 with 60 / 0.5, 31 with 400 / 0.2), and the lag is still
//     lower (about 2.7 ticks against 3).
export const SMOOTH = Object.freeze({
  keep: 12, gain: 0.1, maxAdj: 0.2, snapTicks: 8,
  minLag: 1, maxLag: 5, windowTicks: 60, marginTicks: 0.5,
});
