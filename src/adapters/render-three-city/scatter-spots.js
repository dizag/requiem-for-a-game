// render-three-city/scatter-spots.js — where things stand on the ground: trees on a grid inside an
// area, rocks in a row along a quay. Pure: no Three.js; the same spot always gives the same numbers.

/** A fixed pseudo-random number in [0, 1) for a spot. */
export const hash = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Whether spot p {h, k} holds a tree rather than a rock: a fixed share of spots, mixed along the row. */
export const treeHere = (p, share) => hash(p.k, p.h) < (share ?? 0);

/** Whether a park's spot p {h, k} holds a rock rather than a tree (another fixed draw than treeHere). */
export const rockHere = (p, share) => hash(p.h + 1, p.k + 1) < (share ?? 0);

/**
 * Spots on a grid of spacingM inside {minX, maxX, minZ, maxZ}, each nudged a little by a fixed hash.
 * @returns {{x:number, z:number, h:number, k:number}[]} h, k: two fixed numbers in [0, 1) for the spot
 */
export function gridSpots(area, spacingM) {
  const s = spacingM, w = area.maxX - area.minX, d = area.maxZ - area.minZ;
  const nx = Math.max(1, Math.floor(w / s)), nz = Math.max(1, Math.floor(d / s)), out = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = area.minX + (i + 0.5) * w / nx, z = area.minZ + (j + 0.5) * d / nz, h = hash(x, z), k = hash(z, x);
    out.push({ x: x + (h - 0.5) * s * 0.4, z: z + (k - 0.5) * s * 0.4, h, k });
  }
  return out;
}

/**
 * Spots in a row down the middle of a rectangle in metres {minX, maxX, minZ, maxZ}, along its long
 * side, stepM apart, none closer than endM to its ends.
 * @returns {{x:number, z:number, h:number, k:number}[]}
 */
export function lineSpots(b, stepM, endM) {
  const along = b.maxX - b.minX >= b.maxZ - b.minZ, len = (along ? b.maxX - b.minX : b.maxZ - b.minZ) - 2 * endM;
  const n = Math.max(1, Math.round(len / stepM) + 1), cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, out = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : -len / 2 + i * len / (n - 1), x = along ? cx + t : cx, z = along ? cz : cz + t;
    out.push({ x, z, h: hash(x, z), k: hash(z, x) });
  }
  return out;
}
