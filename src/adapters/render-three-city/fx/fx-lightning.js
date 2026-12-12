// render-three-city/fx/fx-lightning.js — the shape of a lightning bolt (pure: no Three.js). A bolt
// from a to b is a jagged line: its middle is pushed sideways, then the middle of each half, and
// so on (each time by less); side forks leave from points on it, heading roughly the same way,
// and may fork again. Seeded: the same seed draws the same bolt. Points are [x, y, z] in metres.

/** A seeded random number source: () => 0..1 (mulberry32). */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);

// a random unit vector square to d (d not zero)
function across(rnd, d) {
  for (;;) {
    const r = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], l = len(d);
    const k = (r[0] * d[0] + r[1] * d[1] + r[2] * d[2]) / (l * l), p = [r[0] - d[0] * k, r[1] - d[1] * k, r[2] - d[2] * k];
    const pl = len(p);
    if (pl > 1e-3) return [p[0] / pl, p[1] / pl, p[2] / pl];
  }
}

/**
 * The jagged line from a to b: 2^levels + 1 points, the ends exactly a and b. jag: how far the
 * first middle may move, as a share of the length (halved each level); flat: 0..1, how much of
 * the sideways push is taken out of the height (1: the bolt stays level, as along a street).
 */
export function boltPath(rnd, a, b, levels, jag, flat = 0) {
  let pts = [a.slice(), b.slice()], amp = len(sub(b, a)) * jag;
  for (let l = 0; l < levels; l++, amp *= 0.5) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], d = sub(q, p), s = across(rnd, d), m = (rnd() * 2 - 1) * amp;
      out.push([(p[0] + q[0]) / 2 + s[0] * m, (p[1] + q[1]) / 2 + s[1] * m * (1 - flat), (p[2] + q[2]) / 2 + s[2] * m], q);
    }
    pts = out;
  }
  return pts;
}

/**
 * A bolt with its forks: [{ pts, w, k }] — the main line first (w 1, k 1), then the forks, each
 * thinner (w × thin) and dimmer (k × dim). o: { levels, jag, flat, forks (how many leave one line),
 * forkLen [min, max] (share of the line's length), forkTurn (how far a fork turns away, 0..1),
 * depth (forks of forks), thin, dim }.
 */
export function forkTree(rnd, a, b, o, out = [], w = 1, k = 1, depth = o.depth ?? 1) {
  const levels = Math.max(1, o.levels - (out.length ? 1 : 0)), pts = boltPath(rnd, a, b, levels, o.jag, o.flat ?? 0);
  out.push({ pts, w, k });
  if (depth <= 0) return out;
  const n = Math.floor(o.forks + rnd()), L = len(sub(b, a));
  for (let i = 0; i < n; i++) {
    const at = pts[1 + Math.floor(rnd() * (pts.length - 2))], d = sub(b, a), s = across(rnd, d);
    const share = o.forkLen[0] + rnd() * (o.forkLen[1] - o.forkLen[0]), turn = o.forkTurn ?? 0.6;
    const dir = [d[0] / L + s[0] * turn, (d[1] / L + s[1] * turn) * (1 - (o.flat ?? 0)), d[2] / L + s[2] * turn], dl = len(dir) || 1;
    const end = [at[0] + (dir[0] / dl) * L * share, at[1] + (dir[1] / dl) * L * share, at[2] + (dir[2] / dl) * L * share];
    forkTree(rnd, at, end, o, out, w * (o.thin ?? 0.6), k * (o.dim ?? 0.7), depth - 1);
  }
  return out;
}

/** How many segments a set of lines has (points - 1 each). */
export const segments = (lines) => lines.reduce((s, l) => s + l.pts.length - 1, 0);
