// render-three-city/fx/fx-trail-path.js — the trail's memory: where the stern has been (no Three.js).
// A ring buffer of samples { x, y, z, rx, rz, t }: the stern's middle, its right side (a unit vector
// on the water plane, so the engines sit at ± right × offset) and the time it was there. Sample 0 is
// "live": it follows the stern every frame, so the ribbon never lags behind the boat; a copy is kept
// each time the stern has moved stepM from the newest kept one. Nothing is allocated after new.
const W = 6;   // numbers per sample

export class TrailPath {
  /** @param {number} cap the most samples kept (the live one included) */
  constructor(cap) {
    this.cap = cap; this.d = new Float64Array(cap * W);
    this.first = 0;   // the ring slot of the newest kept sample
    this.kept = 0;    // kept samples, the live one not counted
    this.live = new Float64Array(W); this.has = false; this.now = 0;
  }

  /** The clock moves on dt seconds (every frame, boost or not). */
  tick(dt) { this.now += dt; }

  /** The stern this frame: (x, y, z), its right side (rx, rz); keeps a copy every stepM metres. */
  lead(x, y, z, rx, rz, stepM) {
    const L = this.live;
    L[0] = x; L[1] = y; L[2] = z; L[3] = rx; L[4] = rz; L[5] = this.now; this.has = true;
    if (this.kept > 0) {
      const o = this.first * W, dx = x - this.d[o], dy = y - this.d[o + 1], dz = z - this.d[o + 2];
      if (dx * dx + dy * dy + dz * dz < stepM * stepM) return;
    }
    this.first = (this.first + this.cap - 1) % this.cap;
    this.d.set(L, this.first * W);
    this.kept = Math.min(this.kept + 1, this.cap - 1);
  }

  /** Forgets the old end, keeping one sample past maxAgeS so the tail reaches the full length. */
  trim(maxAgeS) {
    while (this.kept > 1 && this.now - this.d[this.#slot(this.kept - 2) + 5] > maxAgeS) this.kept--;
  }

  /** Samples to draw: the live one, then the kept ones, newest first. */
  count() { return this.has ? 1 + this.kept : 0; }

  /** Sample i (0 = live) into out { x, y, z, rx, rz, age }; returns out. */
  at(i, out) {
    const a = i === 0 ? this.live : this.d, o = i === 0 ? 0 : this.#slot(i - 1);
    out.x = a[o]; out.y = a[o + 1]; out.z = a[o + 2]; out.rx = a[o + 3]; out.rz = a[o + 4]; out.age = this.now - a[o + 5];
    return out;
  }

  /** How old the oldest sample is (seconds); 0 when empty. */
  oldest() { return this.has ? this.now - (this.kept ? this.d[this.#slot(this.kept - 1) + 5] : this.live[5]) : 0; }

  // the ring slot (index into d) of kept sample k (0 = newest)
  #slot(k) { return ((this.first + k) % this.cap) * W; }
}
