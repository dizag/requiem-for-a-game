// render-three-city/rock-fences.js — a one-cell-thin wall (a quay, the ghosts' house in the middle) as
// a row of rocks on a low plinth (cfg.rocks; owner 2026-12-13: "make them with stones").
import { ModelScatter } from "./model-scatter.js";
import { lineSpots } from "./scatter-spots.js";
import { rectInMetres } from "./wall-rects.js";

export class RockFences {
  constructor(scene, cfg, models) {
    const r = cfg.rocks;
    this.cfg = cfg;
    this.scatter = new ModelScatter(scene, models, { urls: r.names.map((n) => r.dir + n + ".glb"), name: "load.nature", capacity: r.capacity, fit: "foot", paint: r.paint, soften: cfg.material });
  }

  clear() { this.scatter.clear(); }

  /** The rocks down the middle of wall rectangle r (in cells), on the fence plinth. */
  line(r) {
    const k = this.cfg.rocks, y = this.cfg.plinths.fence.heightM;
    for (const p of lineSpots(rectInMetres(r, this.cfg.cellM), k.stepM, k.endM))
      this.scatter.put(p.k, p.x, y, p.z, k.sizeM * (1 + k.jitter * (2 * p.h - 1)), p.h * 5 % 1, k.tall);
  }
}
