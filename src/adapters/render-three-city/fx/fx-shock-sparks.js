// render-three-city/fx/fx-shock-sparks.js — small sparks where the arcs touch: one Burst made up
// front (each spark waits its own delay), and before a spark shows, aim() moves it to one of the
// spots the arcs touch right now. So the sparks follow the lightning without a new Burst per re-fork.
import { Burst } from "./fx-kit.js";

export class ArcSparks {
  /** @param {FxKit} kit  @param {number[]} at  @param {Object} o shock sparks config  @param {number} waitS  @param {Function} tint */
  constructor(kit, at, o, waitS, tint) {
    this.burst = new Burst(kit, { count: o.count, at, tex: "spark", additive: o.additive, life: o.lifeS, speed: o.speed, dir: "sphere",
                                  radius: o.radiusM, up: o.up, gravity: o.gravity, drag: o.drag, size: o.size, colors: o.colors.map(tint), alpha: [1, 0],
                                  delay: [waitS, waitS + o.windowS] });
  }

  /** Puts the sparks due in the next aheadS seconds on the given spots ([x,y,z]). */
  aim(spots, aheadS, rnd) {
    const b = this.burst;
    if (!spots.length) return;
    for (let i = 0; i < b.n; i++) {
      const wait = b.delay[i] - b.age;
      if (wait < 0 || wait >= aheadS) continue;
      b.p.set(spots[Math.floor(rnd() * spots.length)], i * 3);
    }
  }

  update(dt) { return this.burst.update(dt); }
  dispose() { this.burst.dispose(); }
}
