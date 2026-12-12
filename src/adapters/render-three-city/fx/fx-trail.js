// render-three-city/fx/fx-trail.js — the speed trail behind a moving boat: two plasma ribbons
// from the engines at the stern (white-hot, then cyan, electric blue, gone over historyS of flight),
// a flickering glow at each nozzle, sparks shed into the wake and thin speed lines whooshing past the
// hull. Two draw calls: the strips (fx-trail-ribbon.js) and the points (fx-trail-sparks.js); the
// stern's path is a ring buffer (fx-trail-path.js). When the boost ends the trail stays where it was
// and fades out. On a boost it grows (wider, longer, more sparks and speed lines: o.size.boost), off
// it shrinks back (o.size.calm), easing over o.size.rampS. o: CITY_3D.fx.trail.
import { scaleTrail } from "./fx-trail-size.js";
import { TrailPath } from "./fx-trail-path.js";
import { TrailRibbons } from "./fx-trail-ribbon.js";
import { TrailSparks } from "./fx-trail-sparks.js";
import { Streaks } from "./fx-trail-streaks.js";

const FAR_EYE = { x: 0, y: 1e5, z: 0 };   // looking from straight above until the kit has a camera

export class SpeedTrail {
  /** @param {import("./fx-kit.js").FxKit} kit  @param {Object} cfg CITY_3D.fx */
  constructor(kit, cfg) {
    this.base = cfg.trail; this.boost = 0;
    const o = this.o = structuredClone(cfg.trail);   // the live copy the parts read, resized each frame (fx-trail-size.js)
    this.kit = kit; this.fade = 0; this.glow = 0; this.rnd = Math.random;
    this.path = new TrailPath(o.points);
    this.ribbons = new TrailRibbons(kit, o);
    this.sparks = new TrailSparks(kit, o);
    this.streaks = new Streaks(o.streaks.count);
    this.noz = new Float32Array(6); this.f = { x: 1, z: 0 };
  }

  /** @param {{x,y,z,vx,vz,yaw}|null} m the boat (null: stopped: fade out)  @param {boolean} [boost]
   *  @returns {boolean} alive */
  follow(m, dt, boost = false) {
    const o = this.o;
    this.boost = Math.min(1, Math.max(0, this.boost + (boost ? dt : -dt) / this.base.size.rampS));
    scaleTrail(o, this.base, this.boost);
    this.path.tick(dt);
    if (m) this.#lead(m);
    this.fade = m ? Math.min(1, this.fade + dt / o.fadeInS) : Math.max(0, this.fade - dt / o.fadeOutS);
    this.glow = m ? this.fade : Math.max(0, this.glow - dt / o.glow.outS);   // the nozzle glow goes fast: the boat has flown on
    this.path.trim(o.historyS);
    const lines = this.streaks.step(dt, m, this.f, o.streaks, this.rnd);
    this.sparks.step(dt, m, this.noz, this.glow, this.rnd);
    this.ribbons.draw(this.path, this.streaks, this.kit.camera?.position ?? FAR_EYE, this.fade);
    return this.fade > 0 || lines || this.sparks.busy();
  }

  // the stern and the two nozzles this frame: sternM behind the middle, dropM lower, engineM to each side
  #lead(m) {
    const o = this.o, fx = Math.cos(m.yaw), fz = -Math.sin(m.yaw), rx = -fz, rz = fx;
    const x = m.x - fx * o.sternM, y = m.y - o.dropM, z = m.z - fz * o.sternM;
    this.f.x = fx; this.f.z = fz;
    this.path.lead(x, y, z, rx, rz, o.stepM);
    const n = this.noz;
    n[0] = x - rx * o.engineM; n[1] = y; n[2] = z - rz * o.engineM;
    n[3] = x + rx * o.engineM; n[4] = y; n[5] = z + rz * o.engineM;
  }

  dispose() { this.ribbons.dispose(); this.sparks.dispose(); }
}
