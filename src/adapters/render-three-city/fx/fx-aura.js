// render-three-city/fx/fx-aura.js — a hero's power aura while its power lasts: jagged static that
// re-forks every few frames, creeping over the hull and leaping off it (fx-aura-arcs.js, drawn by
// fx-lightning-mesh.js), and an electric shockwave ring pulsing out of the boat again and again
// (fx-shock-ring.js, turned to the camera). Both ride with the boat (their meshes are moved to it
// each frame). When the power ends it fades out. o: CITY_3D.fx.aura.
import { rng, forkTree, segments } from "./fx-lightning.js";
import { LightningMesh } from "./fx-lightning-mesh.js";
import { ShockRing } from "./fx-shock-ring.js";
import { planAura } from "./fx-aura-arcs.js";

const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();
const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

export class PowerAura {
  /** @param {import("./fx-kit.js").FxKit} kit  @param {Object} cfg CITY_3D.fx */
  constructor(kit, cfg) {
    const o = cfg.aura;
    this.o = o; this.kit = kit; this.fade = 0; this.t = 0; this.nextFork = 0; this.flick = 1;
    this.rnd = rng((Math.random() * 2 ** 31) | 0);
    this.bolts = new LightningMesh(kit, o.bolt.maxSeg, o.bolt.look);
    this.ring = new ShockRing(kit, [0, 0, 0], { ...o.pulse, face: true });
    this.f = { x: 1, z: 0 };
  }

  /** @param {{x,y,z,yaw}|null} m the boat (null: the power is over: fade out)  @returns {boolean} alive */
  follow(m, dt) {
    const o = this.o;
    this.t += dt;
    this.fade = m ? Math.min(1, this.fade + dt / o.fadeInS) : Math.max(0, this.fade - dt / o.fadeOutS);
    if (m) {
      this.f.x = Math.cos(m.yaw); this.f.z = -Math.sin(m.yaw);
      this.bolts.mesh.position.set(m.x, m.y + o.upM, m.z); this.ring.mesh.position.set(m.x, m.y + o.upM, m.z);
    }
    this.#static(dt);
    this.#pulse();
    return this.fade > 0;
  }

  // the static: a new shape every reforkS, sometimes a blank (a flicker)
  #static(dt) {
    const b = this.o.bolt;
    this.nextFork -= dt;
    if (this.nextFork <= 0 && this.fade > 0) {
      this.nextFork = between(this.rnd, b.reforkS);
      const blank = this.rnd() < b.blank;
      this.flick = blank ? 0 : between(this.rnd, b.flicker);
      if (!blank) this.#fork();
    }
    this.bolts.fade = this.flick * this.fade;
  }

  #fork() {
    const b = this.o.bolt, lines = [];
    for (const arc of planAura(this.rnd, this.f, this.o.shellM, this.o.arcs)) {
      const tree = forkTree(this.rnd, arc.a, arc.b, b.tree);
      if (segments(lines) + segments(tree) > b.maxSeg) break;
      for (const l of tree) { l.color = arc.color; lines.push(l); }
    }
    this.bolts.draw(lines, b.widthM, b.taper);
  }

  // the ring: out from the boat every everyS, fading as it grows
  #pulse() {
    const p = this.o.pulse, tt = this.t % p.everyS, life = tt / p.lifeS;
    const a = life >= 1 ? 0 : Math.min(1, tt / 0.04) * Math.pow(1 - life, p.fade);
    this.ring.set(Math.max(0.01, p.maxM * ease(tt / p.growS)), a * p.alpha * this.fade, this.t);
  }

  dispose() { this.bolts.dispose(); this.ring.dispose(); }
}
