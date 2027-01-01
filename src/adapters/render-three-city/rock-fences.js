// render-three-city/rock-fences.js — a one-cell-thin wall (a quay, the ghosts' house in the middle) as
// a row of rocks on a low plinth (cfg.rocks; owner 2026-12-13: "make them with stones").
import { ModelScatter } from "./model-scatter.js";
import { lineSpots, treeHere } from "./scatter-spots.js";
import { rectInMetres } from "./wall-rects.js";

export class RockFences {
  constructor(scene, cfg, models) {
    const r = cfg.rocks;
    this.cfg = cfg;
    this.scatter = new ModelScatter(scene, models, { urls: r.names.map((n) => r.dir + n + ".glb"), name: "load.nature", capacity: r.capacity, fit: "foot", paint: r.paint, soften: cfg.material });
  }

  clear() { this.scatter.clear(); }

  dispose() { this.scatter.dispose(); }

  /** The rocks down the middle of wall rectangle r (in cells), on the fence plinth; with trees (one(p, y)),
   *  a fixed random share rocks.treeShare of the spots holds a tree instead (owner 2026-12-13);
   *  nothing where taken(p) says the ground is (a portal). */
  line(r, { trees = null, taken = () => false } = {}) {
    const k = this.cfg.rocks, y = this.cfg.plinths.fence.heightM;
    for (const p of lineSpots(rectInMetres(r, this.cfg.cellM), k.stepM, k.endM).filter((q) => !taken(q)))
      if (trees && treeHere(p, k.treeShare)) trees.one(p, y);
      else this.one(p, y, k.sizeM, k.jitter, k.tall);
  }

  /** One rock at spot p {x, z, h, k} at height y, sizeM ± jitter wide (by h), tall times as high. */
  one(p, y, sizeM, jitter, tall = 1) {
    this.scatter.put(p.k, p.x, y, p.z, sizeM * (1 + jitter * (2 * p.h - 1)), p.h * 5 % 1, tall);
  }
}
