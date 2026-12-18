// render-three-city/mesh-thin.js — a lighter copy of a heavy shape (owner 2026-12-18: "the map is a big
// object that burdens weaker machines"; measured: the four landmarks are 857 000 triangles and each ghost
// 190 000, the whole rest of the city 150 000). The shape's points are gathered into cubes `cell` wide:
// every point of a cube becomes one point (their mean), a triangle whose corners fall in fewer than three
// cubes is dropped, and of the triangles that join the same three cubes one is kept. A kept triangle
// carries its own corners' places in the picture (uv), so it shows the colours of the spot it came from,
// and the model's picture, its repaints and its glow work as before. The corners get the smooth normal of
// their cube. With a cell about a screen pixel wide the outline moves by less than a pixel.
// Pure: plain arrays in and out, no Three.js (model-thin.js lays it on a model).
//   thinMesh({pos, uv?, index?}, cell) -> {pos, uv, normal, triangles} (no index: three corners a triangle)
//   keptWhole(names) -> boolean: a mesh with these numbers per point loses nothing but detail (one with a
//     colour on every point would lose its colours: the lighter shape carries places and the picture only)

const LOST = ["color"];
/** @param {string[]} names the mesh's attributes */
export const keptWhole = (names) => !names.some((n) => LOST.includes(n));

/** @param {{pos: ArrayLike<number>, uv?: ArrayLike<number>|null, index?: ArrayLike<number>|null}} mesh  @param {number} cell */
export function thinMesh({ pos, uv = null, index = null }, cell) {
  const n = pos.length / 3, corners = index ? index.length : n, at = (i) => (index ? index[i] : i);
  // every point's cube, numbered as they come
  const cubes = new Map(), cubeOf = new Uint32Array(n), sum = [], k = 1 / cell;
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    const key = Math.floor(x * k) + "," + Math.floor(y * k) + "," + Math.floor(z * k);
    let id = cubes.get(key);
    if (id === undefined) { id = cubes.size; cubes.set(key, id); sum.push(0, 0, 0, 0); }
    cubeOf[i] = id; sum[4 * id] += x; sum[4 * id + 1] += y; sum[4 * id + 2] += z; sum[4 * id + 3]++;
  }
  const mean = new Float32Array(cubes.size * 3);
  for (let c = 0; c < cubes.size; c++) for (let a = 0; a < 3; a++) mean[3 * c + a] = sum[4 * c + a] / sum[4 * c + 3];
  // the triangles that still span three cubes, one for each three
  const kept = [], seen = new Set();
  for (let t = 0; t + 2 < corners; t += 3) {
    const a = cubeOf[at(t)], b = cubeOf[at(t + 1)], c = cubeOf[at(t + 2)];
    if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), key = lo + "," + (a + b + c - lo - hi) + "," + hi;
    if (seen.has(key)) continue;
    seen.add(key); kept.push(t);
  }
  // each cube's normal: the sum of its triangles' (the bigger the triangle, the more it counts)
  const norm = new Float32Array(cubes.size * 3);
  for (const t of kept) {
    const [a, b, c] = [cubeOf[at(t)], cubeOf[at(t + 1)], cubeOf[at(t + 2)]].map((v) => 3 * v);
    const ux = mean[b] - mean[a], uy = mean[b + 1] - mean[a + 1], uz = mean[b + 2] - mean[a + 2];
    const vx = mean[c] - mean[a], vy = mean[c + 1] - mean[a + 1], vz = mean[c + 2] - mean[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { norm[v] += nx; norm[v + 1] += ny; norm[v + 2] += nz; }
  }
  const out = { pos: new Float32Array(kept.length * 9), uv: uv ? new Float32Array(kept.length * 6) : null,
                normal: new Float32Array(kept.length * 9), triangles: kept.length };
  kept.forEach((t, j) => {
    for (let e = 0; e < 3; e++) {
      const i = at(t + e), c = 3 * cubeOf[i], o = 9 * j + 3 * e;
      const len = Math.hypot(norm[c], norm[c + 1], norm[c + 2]);
      for (let a = 0; a < 3; a++) { out.pos[o + a] = mean[c + a]; out.normal[o + a] = len ? norm[c + a] / len : +(a === 1); }   // no normal: up
      if (uv) { out.uv[6 * j + 2 * e] = uv[2 * i]; out.uv[6 * j + 2 * e + 1] = uv[2 * i + 1]; }
    }
  });
  return out;
}

/** The cube's side for a model: detailM metres on a model drawn lengthM long whose own longest side is `longest`
 *  units; null: leave it as it is (no detail asked, or nothing to measure). */
export function cellFor(detailM, lengthM, longest) {
  return detailM > 0 && lengthM > 0 && longest > 0 ? detailM * longest / lengthM : null;
}
