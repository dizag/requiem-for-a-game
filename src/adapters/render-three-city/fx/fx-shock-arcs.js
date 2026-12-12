// render-three-city/fx/fx-shock-arcs.js — where the arcs of a shockwave go this time (they are
// re-planned each re-fork): a table of planners, one per arc family in the kind's config `arcs`.
// Each: (rnd, s, o) -> [{ a, b, color }] with s = { c [x,y,z], ground, R (the ring now, m), grow
// (0..1), cells [{x,z}] } and o its config block; colours are picked from o.colors.

const pickColor = (rnd, cols) => cols[Math.floor(rnd() * cols.length)];
const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();
const onCircle = (c, r, ang, y) => [c[0] + Math.cos(ang) * r, y, c[2] + Math.sin(ang) * r];

export const ARC_PLANNERS = {
  // short bolts hugging the ring as it races out
  ring(rnd, s, o) {
    if (s.R < o.minR) return [];
    const out = [], y = s.ground + o.liftM;
    for (let i = 0; i < o.n; i++) {
      const ang = rnd() * Math.PI * 2, span = between(rnd, o.spanM) / s.R, r = s.R * between(rnd, o.band);
      out.push({ a: onCircle(s.c, r, ang, y), b: onCircle(s.c, r * between(rnd, o.band), ang + span, y), color: pickColor(rnd, o.colors) });
    }
    return out;
  },
  // bolts leaping off the ring to a point beyond it, up in the air (a roof, a lamp)
  jump(rnd, s, o) {
    if (s.R < o.minR) return [];
    const out = [];
    for (let i = 0; i < o.n; i++) {
      const ang = rnd() * Math.PI * 2, far = s.R + between(rnd, o.reachM);
      out.push({ a: onCircle(s.c, s.R, ang, s.ground + o.liftM), b: onCircle(s.c, far, ang + (rnd() - 0.5) * o.turn, s.ground + between(rnd, o.heightM)),
                 color: pickColor(rnd, o.colors) });
    }
    return out;
  },
  // forks running down the streets the flames reached: to the farthest cell of each arm inside the ring
  streets(rnd, s, o) {
    const far = new Map();
    for (const cell of s.cells ?? []) {
      const dx = cell.x - s.c[0], dz = cell.z - s.c[2], d = Math.hypot(dx, dz);
      if (d < 1 || d > s.R + o.aheadM) continue;
      const arm = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "e" : "w") : (dz > 0 ? "s" : "n");
      if (!far.has(arm) || far.get(arm).d < d) far.set(arm, { cell, d });
    }
    const y = s.ground + o.liftM;
    return [...far.values()].filter(() => rnd() < o.chance)
      .map(({ cell }) => ({ a: [s.c[0], y, s.c[2]], b: [cell.x, y, cell.z], color: pickColor(rnd, o.colors) }));
  },
  // bolts bursting out of the middle in all directions (tall: > 1 stretches them up and down)
  star(rnd, s, o) {
    const out = [];
    for (let i = 0; i < o.n; i++) {
      const u = rnd() * 2 - 1, ang = rnd() * Math.PI * 2, w = Math.sqrt(1 - u * u), l = between(rnd, o.lenM) * (o.minGrow + (1 - o.minGrow) * s.grow);
      const d = [w * Math.cos(ang), u * o.tall, w * Math.sin(ang)], dl = Math.hypot(...d);
      out.push({ a: s.c.slice(), b: [s.c[0] + (d[0] / dl) * l, s.c[1] + (d[1] / dl) * l, s.c[2] + (d[2] / dl) * l], color: pickColor(rnd, o.colors) });
    }
    return out;
  },
};

/** All the arcs of one re-fork: every family named in arcs (config), planned together. */
export function planArcs(rnd, s, arcs) {
  const out = [];
  for (const [name, o] of Object.entries(arcs ?? {})) out.push(...ARC_PLANNERS[name](rnd, s, o));
  return out;
}
