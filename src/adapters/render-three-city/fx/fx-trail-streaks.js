// render-three-city/fx/fx-trail-streaks.js — thin speed lines beside the boat (no Three.js). Each one
// is born still in the air next to the hull, as long as the way the boat flies in lengthS, and lives
// lifeS: the boat slides past it, so it whooshes back along the hull. A fixed pool, reused.
// o: CITY_3D.fx.trail.streaks.
const pick = (r2, u) => r2[0] + (r2[1] - r2[0]) * u;

export class Streaks {
  /** @param {number} n pool size */
  constructor(n) {
    this.list = Array.from({ length: n }, () => ({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, alpha: 0, age: 1, life: 1 }));
    this.due = 0;
  }

  /**
   * One frame. m: the boat or null (no new streaks); f: its forward { x, z } (unit); rnd: () => 0..1.
   * @returns {boolean} any streak still showing
   */
  step(dt, m, f, o, rnd) {
    this.due = m ? this.due + dt * o.perS : 0;
    let any = false;
    for (const k of this.list) {
      if (k.age >= k.life && this.due >= 1) { this.due--; this.#spawn(k, m, f, o, rnd); }
      if (k.age >= k.life) { k.alpha = 0; continue; }
      k.age += dt;
      const t = Math.min(1, k.age / k.life);
      k.alpha = Math.sin(Math.PI * t) * o.alpha;
      any = true;
    }
    this.due = Math.min(this.due, 1);   // a long frame does not pile streaks up
    return any;
  }

  // a new streak beside the hull: sideM out left or right, upM up, alongM along the boat
  #spawn(k, m, f, o, rnd) {
    const side = pick(o.sideM, rnd()) * (rnd() < 0.5 ? -1 : 1), along = pick(o.alongM, rnd());
    const x = m.x + f.x * along - f.z * side, z = m.z + f.z * along + f.x * side, y = m.y + pick(o.upM, rnd());
    const len = Math.hypot(m.vx, m.vz) * o.lengthS * (0.6 + 0.8 * rnd()), sp = Math.hypot(m.vx, m.vz) || 1;
    k.x1 = x; k.y1 = y; k.z1 = z;
    k.x0 = x - (m.vx / sp) * len; k.y0 = y; k.z0 = z - (m.vz / sp) * len;
    k.age = 0; k.life = o.lifeS * (0.7 + 0.6 * rnd()); k.alpha = 0;
  }
}
