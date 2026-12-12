// render-three-city/fx/fx-aura-arcs.js — where the bolts of a hero's power aura go this time (pure:
// no Three.js). Points are [x, y, z] metres from the boat's middle, on a shell (an egg round the
// hull: shellM = [along, up, side] half sizes) turned to the boat's heading (f: its nose, unit x/z).
//   crawl  short bolts creeping over the shell (static on the hull)
//   reach  bolts leaping out of the shell into the air

const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();
const pick = (rnd, cols) => cols[Math.floor(rnd() * cols.length)];

/** The point on the shell at angle ang round the boat (0: the nose) and height u (-1 bottom .. 1 top). */
export function onShell(f, [along, up, side], ang, u) {
  const w = Math.sqrt(Math.max(0, 1 - u * u)), a = Math.cos(ang) * w * along, s = Math.sin(ang) * w * side;
  return [f.x * a - f.z * s, u * up, f.z * a + f.x * s];
}

export const AURA_PLANNERS = {
  crawl(rnd, f, shell, o) {
    const out = [];
    for (let i = 0; i < o.n; i++) {
      const ang = rnd() * Math.PI * 2, u = between(rnd, o.height), turn = between(rnd, o.spanRad) * (rnd() < 0.5 ? -1 : 1);
      out.push({ a: onShell(f, shell, ang, u), b: onShell(f, shell, ang + turn, Math.max(-1, Math.min(1, u + (rnd() - 0.5) * o.climb))), color: pick(rnd, o.colors) });
    }
    return out;
  },
  reach(rnd, f, shell, o) {
    const out = [];
    for (let i = 0; i < o.n; i++) {
      const a = onShell(f, shell, rnd() * Math.PI * 2, between(rnd, o.height)), l = Math.hypot(...a) || 1, d = between(rnd, o.outM);
      out.push({ a, b: [a[0] + (a[0] / l) * d, a[1] + (a[1] / l) * d + between(rnd, o.liftM), a[2] + (a[2] / l) * d], color: pick(rnd, o.colors) });
    }
    return out;
  },
};

/** All the aura's bolts of one re-fork: every family named in arcs (config). */
export function planAura(rnd, f, shell, arcs) {
  return Object.entries(arcs ?? {}).flatMap(([name, o]) => AURA_PLANNERS[name](rnd, f, shell, o));
}
