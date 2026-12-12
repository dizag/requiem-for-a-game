// render-three-city/fx/fx-blast-plan.js — where and when the parts of a blast go off (pure, no
// Three.js): the spots a particle layer is spread over, each { x, y, z, delay } (metres, seconds).
// centre: the blast itself; cells: the flame cross, each cell later the farther it is from the
// middle (the fire runs out along the streets); fall: the path of a wreck dropping to the ground.

// keep at most max of the spots, evenly picked, the first (nearest) always in
function thin(spots, max) {
  if (spots.length <= max) return spots;
  const step = (spots.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => spots[Math.round(i * step)]);
}

// a spot backM from cell p towards the middle (so an arm burns as one line, not a row of balls)
function towards(ev, p, d, backM) {
  const k = Math.max(0, d - backM) / d;
  return { x: ev.x + (p.x - ev.x) * k, z: ev.z + (p.z - ev.z) * k };
}

/**
 * The flame cross: a spot per cell and one c.fillM before it, each delayed by its distance /
 * c.speedMps; the nearest first, at most c.maxCells.
 */
export function crossSpots(ev, c) {
  const cells = ev.cells?.length ? ev.cells : [{ x: ev.x, z: ev.z }], spots = [];
  const add = (p) => spots.push({ x: p.x, y: ev.y, z: p.z, delay: Math.hypot(p.x - ev.x, p.z - ev.z) / c.speedMps });
  for (const p of cells) {
    const d = Math.hypot(p.x - ev.x, p.z - ev.z);
    add(p);
    if (d > c.fillM) add(towards(ev, p, d, c.fillM));
  }
  spots.sort((a, b) => a.delay - b.delay);
  return thin(spots, c.maxCells);
}

/** A wreck falling: c.spots points every c.stepSec down the free fall (c.gravity m/s²), not under the ground. */
export function fallSpots(ev, c) {
  const out = [];
  for (let i = 0; i < c.spots; i++) {
    const t = i * c.stepSec, y = ev.y - 0.5 * c.gravity * t * t;
    if (y < ev.ground) break;
    out.push({ x: ev.x + c.driftMps[0] * t, y, z: ev.z + c.driftMps[1] * t, delay: t });
  }
  return out;
}

/** Spots by layer "at": a table, so a new placement is one more line. */
export const SPOTS = {
  centre: (ev) => [{ x: ev.x, y: ev.y, z: ev.z, delay: 0 }],
  cells: (ev, plan) => crossSpots(ev, plan.cross),
  fall: (ev, plan) => fallSpots(ev, plan.fall),
};
