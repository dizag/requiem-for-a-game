// render-three-city/fx/fx-blast-cloud.js — a Burst (fx-kit.js) with what a blast needs on top:
// particles shared out over several spots (each with its own start delay), a fade-in so smoke
// swells instead of popping, a per-particle shade so a cloud has light and dark puffs (volume,
// not a flat blob), and a floor that stops debris and embers on the street.
import { Burst } from "./fx-kit.js";

const rand = (r, [a, b]) => a + (b - a) * r();

export class Cloud extends Burst {
  /**
   * @param {Object} o Burst options (at is ignored) plus: spots [{x,y,z,delay}]; fadeIn: share of
   *   life to grow in over; shade [min,max] brightness per particle; liftM: start this high over
   *   its spot; floorY: no falling below it; order: drawn after lower orders (three's renderOrder)
   */
  constructor(kit, o, spots) {
    super(kit, { ...o, at: [0, 0, 0] });
    const r = o.rnd ?? Math.random, n = this.n;
    this.shade = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = spots[i % spots.length], j = i * 3;
      this.p[j] += s.x; this.p[j + 1] += s.y + (o.liftM ?? 0); this.p[j + 2] += s.z;
      this.delay[i] += s.delay;
      this.shade[i] = o.shade ? rand(r, o.shade) : 1;
    }
    this.fadeIn = o.fadeIn ?? 0; this.floorY = o.floorY ?? -Infinity;
    this.points.renderOrder = o.order ?? 0;
    this.ready = true; this.update(0);
  }

  /** @returns {boolean} still alive */
  update(dt) {
    const alive = super.update(dt);
    if (!this.ready) return alive;
    const A = this.points.geometry.attributes, al = A.aAlpha.array, col = A.aColor.array;
    for (let i = 0; i < this.n; i++) {
      if (al[i] === 0) continue;
      const t = (this.age - this.delay[i]) / this.life[i], j = i * 3, sh = this.shade[i];
      if (t < this.fadeIn) al[i] *= t / this.fadeIn;
      col[j] *= sh; col[j + 1] *= sh; col[j + 2] *= sh;
      if (this.p[j + 1] < this.floorY) { this.p[j + 1] = this.floorY; this.v[j] = this.v[j + 1] = this.v[j + 2] = 0; }
    }
    return alive;
  }
}
