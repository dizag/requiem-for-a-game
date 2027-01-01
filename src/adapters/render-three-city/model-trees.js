// render-three-city/model-trees.js — the trees as ready-made models (cfg.trees.models: a Kenney nature
// kit, owner 2026-12-13: "more realistic trees"), a mix of kinds; the same calls as trees.js.
import { ModelScatter } from "./model-scatter.js";
import { gridSpots, rockHere } from "./scatter-spots.js";

export class ModelTrees {
  constructor(scene, cfg, models) {
    const t = cfg.trees, m = t.models;
    this.cfg = t;
    this.scatter = new ModelScatter(scene, models, { urls: m.names.map((n) => m.dir + n + ".glb"), name: "load.nature", capacity: t.capacity, fit: "height", paint: m.paint, soften: cfg.material });
  }

  clear() { this.scatter.clear(); }

  dispose() { this.scatter.dispose(); }

  /** Trees on a grid of models.spacingM inside the area at height y, each heightM ± jitter tall; with rocks
   *  (one(p, y, sizeM, jitter)), a fixed random share models.rockShare of the spots holds a rock instead;
   *  nothing where taken(p) says the ground is (a portal). */
  fill(area, y, { rocks = null, taken = () => false } = {}) {
    const m = this.cfg.models;
    for (const p of gridSpots(area, m.spacingM).filter((q) => !taken(q)))
      if (rocks && rockHere(p, m.rockShare)) rocks.one(p, y, m.rockSizeM, m.rockJitter);
      else this.one(p, y);
  }

  /** One tree at spot p {x, z, h, k} (scatter-spots.js) at height y: its kind by k, its size and turn by h. */
  one(p, y) {
    const { heightM, jitter } = this.cfg.models;
    this.scatter.put(p.k, p.x, y, p.z, heightM * (1 + jitter * (2 * p.h - 1)), p.h * 7 % 1);
  }
}
