// render-three-city/model-trees.js — the trees as ready-made models (cfg.trees.models: a Kenney nature
// kit, owner 2026-12-13: "more realistic trees"), a mix of kinds; the same calls as trees.js.
import { ModelScatter } from "./model-scatter.js";
import { gridSpots } from "./scatter-spots.js";

export class ModelTrees {
  constructor(scene, cfg, models) {
    const t = cfg.trees, m = t.models;
    this.cfg = t;
    this.scatter = new ModelScatter(scene, models, { urls: m.names.map((n) => m.dir + n + ".glb"), name: "load.nature", capacity: t.capacity, fit: "height", soften: cfg.material });
  }

  clear() { this.scatter.clear(); }

  /** Trees on a grid of models.spacingM inside the area at height y, each heightM ± jitter tall. */
  fill(area, y) {
    const { heightM, jitter } = this.cfg.models;
    for (const p of gridSpots(area, this.cfg.models.spacingM))
      this.scatter.put(p.k, p.x, y, p.z, heightM * (1 + jitter * (2 * p.h - 1)), p.h * 7 % 1);
  }
}
