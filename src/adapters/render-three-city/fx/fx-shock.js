// render-three-city/fx/fx-shock.js — an electric shockwave: rings racing out (fx-shock-ring.js),
// jagged lightning that re-forks every few frames (fx-lightning.js, drawn by fx-lightning-mesh.js,
// placed by fx-shock-arcs.js), sparks where the arcs touch (fx-shock-sparks.js), a white-hot core
// and one short flash of the shared light. What each kind has comes from CITY_3D.fx.shock[kind];
// where it sits from the table below. "ghost" in a colour list means the ghost's own colour.
import { Burst } from "./fx-kit.js";
import { rng, forkTree, segments } from "./fx-lightning.js";
import { LightningMesh } from "./fx-lightning-mesh.js";
import { ShockRing } from "./fx-shock-ring.js";
import { planArcs } from "./fx-shock-arcs.js";
import { ArcSparks } from "./fx-shock-sparks.js";

// where each kind is centred: bomb and landing on the street, the others in the air
const CENTRE = {
  bomb:  (ev) => [ev.x, ev.ground, ev.z],
  ghost: (ev) => [ev.x, ev.y, ev.z],
  boat:  (ev) => [ev.x, ev.y, ev.z],
  land:  (ev) => [ev.x, ev.ground, ev.z],
};

const ease = (t, p) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), p);
const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();

class Shock {
  constructor(kit, ev, cfg, kind) {
    const o = cfg.shock[kind], tint = (c) => (c === "ghost" ? ev.color ?? 0x66ccff : c);
    this.o = o; this.kit = kit; this.age = -(o.waitS ?? 0); this.c = CENTRE[kind](ev); this.ground = ev.ground; this.cells = ev.cells;
    this.rnd = rng((Math.random() * 2 ** 31) | 0); this.tint = tint;
    this.rings = (o.rings ?? []).map((r) => ({ r, mesh: new ShockRing(kit, [this.c[0], this.c[1] + (r.liftM ?? 0), this.c[2]],
                                                  { ...r, edge: tint(r.edge), glow: tint(r.glow) }) }));
    this.arcs = o.bolt && { ...o.arcs };
    for (const k in this.arcs ?? {}) this.arcs[k] = { ...this.arcs[k], colors: this.arcs[k].colors.map(tint) };
    this.bolts = o.bolt && new LightningMesh(kit, o.bolt.maxSeg, o.bolt.look);
    this.sparks = o.sparks && new ArcSparks(kit, this.c, o.sparks, -this.age, tint);
    this.core = o.core && new Burst(kit, { ...o.core, at: this.c, tex: "soft", additive: true, dir: "sphere", colors: o.core.colors.map(tint),
                                           delay: [-this.age, -this.age], rnd: this.rnd });
    this.nextFork = 0; this.flick = 1; this.flashed = false;
    this.update(0);
  }

  /** @returns {boolean} still alive */
  update(dt) {
    this.age += dt;
    const t = this.age, o = this.o, R = this.#rings(t);
    if (t >= 0 && !this.flashed && o.flash) {
      const f = o.flash; this.flashed = true;
      this.kit.flash(this.c[0], this.c[1] + f.upM, this.c[2], this.tint(f.color), f.power, f.rangeM, f.seconds);
    }
    if (this.bolts) this.#lightning(t, dt, R);
    const sparks = this.sparks ? this.sparks.update(dt) : false, core = this.core ? this.core.update(dt) : false;
    return t < o.lifeS || sparks || core;
  }

  // the rings this frame; returns the first one's radius (the arcs ride on it)
  #rings(t) {
    let first = 0;
    this.rings.forEach(({ r, mesh }, i) => {
      const tt = t - (r.delayS ?? 0), R = r.maxM * ease(tt / r.growS, r.ease), life = tt / r.lifeS;
      const a = tt < 0 || life >= 1 ? 0 : Math.min(1, tt / 0.04) * Math.pow(1 - life, r.fade);
      mesh.set(Math.max(0.01, R), a * r.alpha, t);
      if (i === 0) first = R;
    });
    return first;
  }

  // re-forks the lightning when due; fades it over its arcS with a flicker
  #lightning(t, dt, R) {
    const b = this.o.bolt, life = t / b.arcS;
    if (t < 0 || life >= 1) { this.bolts.fade = 0; return; }
    this.nextFork -= dt;
    if (this.nextFork <= 0) {
      this.nextFork = between(this.rnd, b.reforkS);
      const blank = this.rnd() < b.blank;
      this.flick = blank ? 0 : between(this.rnd, b.flicker);
      if (!blank) this.#fork(R, life, this.nextFork);
    }
    this.bolts.fade = this.flick * Math.pow(1 - life, b.fade);
  }

  #fork(R, life, untilS) {
    const b = this.o.bolt, s = { c: this.c, ground: this.ground, R, grow: ease(life * b.growShare, 2), cells: this.cells };
    const lines = [], spots = [];
    for (const arc of planArcs(this.rnd, s, this.arcs)) {
      const tree = forkTree(this.rnd, arc.a, arc.b, b.tree);
      if (segments(lines) + segments(tree) > b.maxSeg) break;
      for (const l of tree) { l.color = arc.color; lines.push(l); }
      spots.push(arc.b, tree[tree.length - 1].pts.at(-1));
    }
    this.bolts.draw(lines, b.widthM, b.taper);
    this.sparks?.aim(spots, untilS, this.rnd);
  }

  dispose() {
    for (const { mesh } of this.rings) mesh.dispose();
    this.bolts?.dispose(); this.sparks?.dispose(); this.core?.dispose();
  }
}

/** @param {"bomb"|"ghost"|"boat"|"land"} kind  @returns {{update(dt): boolean, dispose(): void}} */
export function makeShock(kit, ev, cfg, kind) { return new Shock(kit, ev, cfg, kind); }
