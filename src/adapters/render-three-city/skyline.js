// render-three-city/skyline.js — the night city round the maze (owner 2026-12-12: "a background like
// this", a neon city at night from above): towers (skyline-mesh.js) where the layout puts them
// (skyline-layout.js) on a dark ground (skyline-ground.js; with o.streets its streets glow,
// street-ground.js). Built once per maze
// size; the same seed, the same city. o.around false: the dark ground only, no towers round the
// maze (owner 2026-12-12: the neon version needs no background). o: CITY_3D.skyline.
import { rng } from "./fx/fx-lightning.js";
import { skylineLayout, gridOf } from "./skyline-layout.js";
import { SkylineTowers } from "./skyline-mesh.js";
import { SkylineGround } from "./skyline-ground.js";
import { StreetGround } from "./street-ground.js";

export class Skyline {
  /** @param {import("three").Scene} scene  @param {Object} cfg CITY_3D */
  constructor(scene, cfg) { this.scene = scene; this.cfg = cfg; this.key = ""; this.towers = null; this.ground = null; }

  /** (Re)builds for a maze cols × rows cells (nothing when the size is the same). */
  build(cols, rows) {
    const key = cols + "x" + rows;
    if (key === this.key) return;
    this.dispose(); this.key = key;
    const { cellM, ground, skyline: o } = this.cfg, m = ground.marginCells * cellM, c = cellM / 2;
    const box = { minX: -c - m, maxX: (cols - 1) * cellM + c + m, minZ: -c - m, maxZ: (rows - 1) * cellM + c + m };
    if (o.around) this.towers = new SkylineTowers(this.scene, skylineLayout(rng(o.seed), box, o), o);
    this.ground = new (o.streets ? StreetGround : SkylineGround)(this.scene, gridOf(box, o), Math.max(box.maxX - box.minX, box.maxZ - box.minZ) + 2 * (o.bandM + o.blockM), o);
  }

  /** The streets' car lights move (a plain ground has nothing to move). */
  step(dt) { this.ground?.step?.(dt); }

  dispose() { this.towers?.dispose(); this.ground?.dispose(); this.towers = this.ground = null; this.key = ""; }
}
