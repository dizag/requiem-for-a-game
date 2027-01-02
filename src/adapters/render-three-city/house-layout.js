// render-three-city/house-layout.js — where the houses of a quarter stand, and how big a
// landmark may be on its block. Pure numbers: no Three.js.

/**
 * The corner house (its two shop fronts face +z and -x) on a grid of square lots that fills
 * the block: lots on the block's edge get a house, turned so its fronts face the streets —
 * corners the two streets, the sides their street; inner lots are the courtyard.
 * inner: {w, d} free metres; lotM: one lot's side at the house's own size.
 * @returns {{lot:number, slots:{u:number, v:number, turns:number}[], yard:(null|{u0:number, v0:number, u1:number, v1:number})}}
 *          lot: the lot side used (the houses grow or shrink to it); u, v: lot centres from the block's corner
 */
export function terraceSlots(inner, lotM) {
  const nx = Math.max(1, Math.round(inner.w / lotM)), nz = Math.max(1, Math.round(inner.d / lotM));
  const lot = Math.min(inner.w / nx, inner.d / nz), x0 = (inner.w - nx * lot) / 2, z0 = (inner.d - nz * lot) / 2;
  const slots = [];
  for (let j = 0; j < nz; j++) for (let k = 0; k < nx; k++) {
    const turns = turnsOf(k, j, nx, nz);
    if (turns !== null) slots.push({ u: x0 + lot * (k + 0.5), v: z0 + lot * (j + 0.5), turns });
  }
  const yard = nx > 2 && nz > 2 ? { u0: x0 + lot, v0: z0 + lot, u1: x0 + lot * (nx - 1), v1: z0 + lot * (nz - 1) } : null;
  return { lot, slots, yard };
}

// which way a lot's house turns, by the streets around it (null: an inner lot, no house).
// Turns 0: fronts south+west, 1: south+east, 2: north+east, 3: north+west.
function turnsOf(k, j, nx, nz) {
  const w = k === 0, e = k === nx - 1, n = j === 0, s = j === nz - 1;
  if (!(w || e || n || s)) return null;
  if (s) return e && !w ? 1 : 0;
  if (n) return w && !e ? 3 : 2;
  return e ? 1 : 3;
}

/** An ordinary house's scale: its longest side sideM, but no higher than maxHeightM (the landmarks stand out). */
export function houseScale(size, sideM, maxHeightM) { return Math.min(sideM / Math.max(size.x, size.z), maxHeightM / size.y); }

/**
 * The scale and quarter turns for a building whose longest side should be sizeM metres, shrunk
 * if it does not fit inner {w, d}. turns: the quarter turns it must keep (its good side to the
 * camera); left out, it turns a quarter when that fits better.
 */
export function landmarkFit(size, inner, sizeM, turns) {
  const room = [Math.min(inner.w / size.x, inner.d / size.z), Math.min(inner.w / size.z, inner.d / size.x)];
  const t = turns ?? (room[1] > room[0] ? 1 : 0);
  return { scale: Math.min(room[t % 2], sizeM / Math.max(size.x, size.z)), turns: t };
}
