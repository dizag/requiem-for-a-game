// render-three-city/fx/fx-trail-strip.js — strips that face the camera (no Three.js): each point of
// a line becomes two vertices, pushed apart across the line and across the view, so a flat ribbon is
// seen broad from any camera. Per vertex: position, aT (0 at the nozzle .. 1 at the tail: colour and
// fade), aV (-1 / +1: the two edges) and aA (an extra alpha: the trail's fade-out, a streak's life).
const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** The flat buffers of a strip mesh with room for n vertices. */
export function stripBuffers(n) {
  return { pos: new Float32Array(n * 3), t: new Float32Array(n), v: new Float32Array(n), a: new Float32Array(n) };
}

/** Indices for strips of the given point counts laid one after another (two triangles per segment). */
export function stripIndex(counts) {
  const out = [];
  let v = 0;
  for (const k of counts) {
    for (let j = 0; j < k - 1; j++) { const a = v + j * 2; out.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    v += k * 2;
  }
  return out;
}

/** The half width of a ribbon at t (0..1): from w[0] at the nozzle out to w[1] by flare, then tapering to 0. */
export function widthAt(t, o) {
  return (o.widthM[0] + (o.widthM[1] - o.widthM[0]) * smooth(t / o.flareShare)) * Math.pow(1 - t, o.taper);
}

// the two vertices of point p (tangent d) at vertex v: half width w across d and the eye direction
function pair(b, v, px, py, pz, dx, dy, dz, eye, w, t, a) {
  const ex = eye.x - px, ey = eye.y - py, ez = eye.z - pz;
  let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
  const l = Math.hypot(sx, sy, sz) || 1, k = w / l;
  sx *= k; sy *= k; sz *= k;
  const P = b.pos, o = v * 3;
  P[o] = px - sx; P[o + 1] = py - sy; P[o + 2] = pz - sz; P[o + 3] = px + sx; P[o + 4] = py + sy; P[o + 5] = pz + sz;
  b.t[v] = b.t[v + 1] = t; b.v[v] = -1; b.v[v + 1] = 1; b.a[v] = b.a[v + 1] = a;
}

/**
 * One engine's ribbon: cap points from vertex v0, the path's samples moved side metres to the right.
 * o: { historyS, widthM, flareShare, taper }; fade: 0..1 the whole ribbon; tmp: Float32Array(cap*3)
 * scratch; s: a scratch sample object. Points past the path's end collapse onto its last one, unseen.
 */
export function writeRibbon(b, v0, cap, path, side, eye, o, fade, tmp, s) {
  const n = Math.min(cap, path.count());
  for (let i = 0; i < n; i++) {
    path.at(i, s);
    tmp[i * 3] = s.x + s.rx * side; tmp[i * 3 + 1] = s.y; tmp[i * 3 + 2] = s.z + s.rz * side;
    b.t[v0 + i * 2] = Math.min(1, s.age / o.historyS);
  }
  for (let i = 0; i < n; i++) {
    const p = i * 3, a = Math.max(0, i - 1) * 3, c = Math.min(n - 1, i + 1) * 3, t = b.t[v0 + i * 2];
    let dx = tmp[a] - tmp[c], dy = tmp[a + 1] - tmp[c + 1], dz = tmp[a + 2] - tmp[c + 2];
    if (n < 2 || dx * dx + dy * dy + dz * dz < 1e-6) { path.at(i, s); dx = s.rz; dy = 0; dz = -s.rx; }   // forward
    pair(b, v0 + i * 2, tmp[p], tmp[p + 1], tmp[p + 2], dx, dy, dz, eye, widthAt(t, o), t, fade);
  }
  const last = Math.max(0, n - 1);
  for (let i = n; i < cap; i++) {
    b.pos.copyWithin((v0 + i * 2) * 3, (v0 + last * 2) * 3, (v0 + last * 2 + 2) * 3);
    b.t[v0 + i * 2] = b.t[v0 + i * 2 + 1] = 1; b.a[v0 + i * 2] = b.a[v0 + i * 2 + 1] = 0;
  }
}

/** A speed streak from vertex v0: three points tail, middle, head (k: { x0..z0, x1..z1, alpha }), dim at both ends. */
export function writeStreak(b, v0, k, eye, widthM, t) {
  const dx = k.x1 - k.x0, dy = k.y1 - k.y0, dz = k.z1 - k.z0;
  for (let j = 0; j < 3; j++) {
    const f = j / 2, w = j === 1 ? widthM : widthM * 0.3;
    pair(b, v0 + j * 2, k.x0 + dx * f, k.y0 + dy * f, k.z0 + dz * f, dx, dy, dz, eye, w, t, j === 1 ? k.alpha : 0);
  }
}
