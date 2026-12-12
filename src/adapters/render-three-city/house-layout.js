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

/**
 * The scale and quarter turns for a building whose longest side should be sizeM metres, shrunk
 * if it does not fit inner {w, d}; turned a quarter when that fits better.
 */
export function landmarkFit(size, inner, sizeM) {
  const straight = Math.min(inner.w / size.x, inner.d / size.z), turned = Math.min(inner.w / size.z, inner.d / size.x);
  return { scale: Math.min(Math.max(straight, turned), sizeM / Math.max(size.x, size.z)), turns: turned > straight ? 1 : 0 };
}

/**
 * Which block each landmark stands on: for every landmark in turn, the smallest free inner
 * block (not on the map's edge) that holds a square of needM metres — so each sits on a block
 * of its own size, a modest square left around it.
 * blockM(r): the block's free {w, d} in metres.
 * @returns {Map<number, number>} block index -> landmark index
 */
export function landmarkBlocks(rects, cols, rows, needs, blockM) {
  const inner = rects.map((r, i) => ({ r, i, m: blockM(r) }))
    .filter(({ r }) => r.x > 0 && r.y > 0 && r.x + r.w < cols && r.y + r.h < rows)
    .sort((a, b) => a.m.w * a.m.d - b.m.w * b.m.d);
  const out = new Map();
  needs.forEach((need, n) => {
    const fits = ({ m }) => Math.min(m.w, m.d) >= need;
    const pick = inner.find((b) => !out.has(b.i) && fits(b));
    if (pick) out.set(pick.i, n);
  });
  return out;
}
