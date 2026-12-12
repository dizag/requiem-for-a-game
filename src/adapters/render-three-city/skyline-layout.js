// render-three-city/skyline-layout.js — where the night city's towers round the maze stand (pure: no
// Three.js). A grid of blocks (blockM wide, streetM streets between) round the city's water box,
// none within clearM of it; each block split into 1-2 × 1-2 lots, some left empty; low near the
// maze (so they never hide it), tall far out. o: CITY_3D.skyline.

const mix = (a, b, t) => a + (b - a) * t;
const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();

/** Metres from point (x, z) to box {minX, maxX, minZ, maxZ} (0 inside). */
export const toBox = (b, x, z) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));

/** The grid's street lines: the centre of block (i, j) is at (ox + i * pitch, oz + j * pitch). */
export const gridOf = (box, o) => ({ ox: (box.minX + box.maxX) / 2, oz: (box.minZ + box.maxZ) / 2, pitch: o.blockM + o.streetM });

/**
 * @param {() => number} rnd  @param {{minX,maxX,minZ,maxZ}} box the city with its water (metres)
 * @returns {{x, z, w, d, h, neon, seed}[]} towers: middle of the foot, width (x), depth (z), height, neon colour
 */
export function skylineLayout(rnd, box, o) {
  const { ox, oz, pitch } = gridOf(box, o), out = [], half = o.blockM / 2;
  const n = Math.ceil((Math.max(box.maxX - box.minX, box.maxZ - box.minZ) / 2 + o.bandM) / pitch);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const cx = ox + i * pitch, cz = oz + j * pitch;
    const near = toBox(box, cx, cz) - half * Math.SQRT2;
    if (near < o.clearM || near > o.bandM) continue;
    const t = Math.pow(Math.min(1, near / o.bandM), o.rise), sx = rnd() < o.splitShare ? 2 : 1, sz = rnd() < o.splitShare ? 2 : 1;
    const lw = o.blockM / sx, ld = o.blockM / sz;
    for (let a = 0; a < sx; a++) for (let b = 0; b < sz; b++) {
      if (rnd() < o.emptyShare) continue;
      const w = lw - o.gapM - rnd() * o.gapM, d = ld - o.gapM - rnd() * o.gapM;
      out.push({ x: cx - half + lw * (a + 0.5), z: cz - half + ld * (b + 0.5), w, d,
                 h: mix(between(rnd, o.nearH), between(rnd, o.farH), t), neon: o.neon[Math.floor(rnd() * o.neon.length)], seed: rnd() });
    }
  }
  return out;
}
