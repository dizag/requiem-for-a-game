// src/config/smooth.js — how the drawing runs behind the world (src/app/smooth.js). Drawing only:
// the world, the HUD and the wire never see these.
//   keep: ticks kept to draw between
//   gain, maxAdj: the drawing's clock runs faster / slower by gain per tick it is off, at most maxAdj
//   snapTicks: further off than this, it jumps
//   minLag, maxLag (ticks): how far behind the newest tick it draws — at least one tick (two to
//     draw between); more when ticks come unevenly (wifi, a phone), so a late one does not stop
//     the maze: the most a tick came late in the last windowTicks, plus marginTicks; never past maxLag
export const SMOOTH = Object.freeze({
  keep: 12, gain: 0.1, maxAdj: 0.2, snapTicks: 8,
  minLag: 1, maxLag: 5, windowTicks: 400, marginTicks: 0.2,
});
