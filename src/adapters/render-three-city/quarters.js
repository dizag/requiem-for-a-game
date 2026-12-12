// render-three-city/quarters.js — what stands on the blocks: neon towers along every block's edges
// (quarter-towers.js; drawn as the night city round the maze, skyline-mesh.js; owner 2026-12-12:
// "your neon city over the ready-made models"); the courtyards and the parks round the maze
// stay bare plinths (owner 2026-12-12: no green). The same maze, the same towers (seeded by the config).
import { kindOf, rectInMetres } from "./wall-rects.js";
import { quarterTowers } from "./quarter-towers.js";
import { SkylineTowers } from "./skyline-mesh.js";
import { rng } from "./fx/fx-lightning.js";

export class Quarters {
  constructor(scene, cfg) { this.scene = scene; this.cfg = cfg; this.towers = null; }

  /** New maze: rects from MazeMesh, the board size for the zones. */
  build(rects, cols, rows) {
    this.dispose();
    const rnd = rng(this.cfg.quarter.seed);
    const towers = rects.filter((r) => kindOf(r, cols, rows) === "block").flatMap((r) => this.#block(r, rnd, cols, rows));
    this.towers = new SkylineTowers(this.scene, towers, this.cfg.skyline);
  }

  #block(r, rnd, cols, rows) {
    const q = this.cfg.quarter, b = rectInMetres(r, this.cfg.cellM), m = this.cfg.plinths.block.insetM + q.marginM;
    const free = { x0: b.minX + m, z0: b.minZ + m, w: b.maxX - b.minX - 2 * m, d: b.maxZ - b.minZ - 2 * m };
    return quarterTowers(rnd, free, { cx: r.x + r.w / 2, cy: r.y + r.h / 2, cols, rows }, this.cfg.plinths.block.heightM, q, this.cfg.skyline.neon).towers;
  }

  dispose() { this.towers?.dispose(); this.towers = null; }
}
