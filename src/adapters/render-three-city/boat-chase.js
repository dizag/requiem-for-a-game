// render-three-city/boat-chase.js — the boat is only a picture of the hero (owner 2026-12-12: the
// ring under it is the hero — the game's place; the boat flies over it): it chases the ring on a
// spring that also matches the ring's speed, so on a straight run it stays right over it and at a
// corner it cuts an arc instead of turning on the spot; its nose follows its own way (yawOf the
// velocity), not the hero's 4 directions. Pure numbers, in cells: no Three.js.
// It flies a little past a ring that stops dead (a wall) and comes back to it: that way back,
// against the hero's heading, is not one the nose follows (owner 2027-01-02: "a turn nobody asked
// for" at a wall after a long run).
//   cfg: CITY_3D.hero.chase { perS: the spring (1/s), snapCells: a jump this long (portal,
//   respawn) is not flown, minSpeed: cells/s under which the nose keeps the hero's own heading,
//   maxStepS: a long frame is cut to this }
import { DIRS } from "./coords.js";

/** A boat standing on the ring. */
export const startChase = (x, y) => ({ x, y, vx: 0, vy: 0, rx: x, ry: y });

/**
 * One frame: the ring is at (rx, ry) now; dt in seconds.
 * @returns {{x:number,y:number,vx:number,vy:number,rx:number,ry:number}}
 */
export function stepChase(s, rx, ry, dt, cfg) {
  const h = Math.min(Math.max(dt, 0), cfg.maxStepS);
  if (Math.abs(rx - s.x) + Math.abs(ry - s.y) > cfg.snapCells) return startChase(rx, ry);
  if (h === 0) return { ...s, rx, ry };
  const w = cfg.perS, rvx = (rx - s.rx) / h, rvy = (ry - s.ry) / h;          // the ring's own speed
  const ax = w * w * (rx - s.x) + 2 * w * (rvx - s.vx), ay = w * w * (ry - s.y) + 2 * w * (rvy - s.vy);
  const vx = s.vx + ax * h, vy = s.vy + ay * h;
  return { x: s.x + vx * h, y: s.y + vy * h, vx, vy, rx, ry };
}

/** Whether the boat moves fast enough for its nose to follow its way. */
export const chaseMoving = (s, cfg) => Math.hypot(s.vx, s.vy) >= cfg.minSpeed;

/** Whether the nose follows the boat's own way; else the hero's heading h (0 N, 1 E, 2 S, 3 W). */
export function noseOnWay(s, h, cfg) {
  const [dx, dy] = DIRS[((h % 4) + 4) % 4];
  return chaseMoving(s, cfg) && s.vx * dx + s.vy * dy >= 0;
}
