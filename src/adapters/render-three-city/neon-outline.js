// render-three-city/neon-outline.js — where a neon band round a model runs (neon-trim.js): the outline
// of the hull's cut across Z. Pure: no three.js, no DOM.

/**
 * The outline of a model's cut across Z: for each of `sides` directions round the cut's middle, the
 * farthest point of the hull there.
 * @param {Float32Array|number[]} xyz the hull's points, x y z after one another
 * @param {number} z0 where the cut is  @param {number} depth how thick a slice counts as the cut
 * @param {number} sides how many directions  @param {number} [smooth] each distance the middle one of its
 *   2*smooth+1 neighbours, so a leg or an antenna does not pull the band out (0: as found)
 * @returns {{cx:number, cy:number, r:number[]}} the middle and the farthest distance per direction (0: none there)
 */
export function cutOutline(xyz, z0, depth, sides, smooth = 0) {
  const xs = [], ys = [];
  for (let i = 0; i < xyz.length; i += 3) if (Math.abs(xyz[i + 2] - z0) <= depth / 2) { xs.push(xyz[i]); ys.push(xyz[i + 1]); }
  // the middle: the median point, so a leg sticking out does not move it (the box round the cut would)
  const cx = middleOf(xs), cy = middleOf(ys), r = new Array(sides).fill(0);
  xs.forEach((x, i) => {
    const dx = x - cx, dy = ys[i] - cy, d = Math.hypot(dx, dy);
    const k = Math.floor(((Math.atan2(dy, dx) / (2 * Math.PI)) + 1) * sides) % sides;
    if (d > r[k]) r[k] = d;
  });
  return { cx, cy, r: medianRound(fillGaps(r), smooth) };
}

const middleOf = (v) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : 0);

// a direction with no point takes the larger of its neighbours (a thin hull leaves gaps)
function fillGaps(r) {
  const n = r.length;
  return r.map((v, k) => v || Math.max(r[(k + n - 1) % n], r[(k + 1) % n]));
}

// each value the middle one of its 2*w+1 neighbours round the circle
function medianRound(r, w) {
  if (!w) return r;
  const n = r.length;
  return r.map((_, k) => {
    const near = [];
    for (let d = -w; d <= w; d++) near.push(r[(k + d + n) % n]);
    return near.sort((x, y) => x - y)[w];
  });
}
