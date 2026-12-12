// render-three-city/fx/fx-blast.js — a blast: a white-hot flash, then layers of particles read from
// the config (CITY_3D.fx.blast[kind].layers): a glowing core, darker real-coloured fire, fire running
// out along the flame cross, rising dark smoke, sparks, embers and debris. Each layer says how it is
// drawn (type: a point cloud or spark lines) and where it starts (at: centre, cells, fall).
import { Cloud } from "./fx-blast-cloud.js";
import { Streaks } from "./fx-blast-streaks.js";
import { SPOTS } from "./fx-blast-plan.js";

// how a layer is drawn: a table, so a new look is one more line
const TYPES = {
  cloud: (kit, o, spots) => new Cloud(kit, o, spots),
  streaks: (kit, o, spots) => new Streaks(kit, o, spots),
};

class Blast {
  constructor(kit, ev, plan) {
    const f = plan.flash, floorY = ev.ground;
    kit.flash(ev.x, ev.y + f.upM, ev.z, f.color, f.intensity, f.rangeM, f.seconds);
    // layers are drawn in their order (not by depth, which would put the high smoke over the fire)
    this.parts = plan.layers.map((l, order) =>
      TYPES[l.type](kit, { ...l, order, floorY: l.floor ? floorY : undefined }, SPOTS[l.at](ev, plan)));
  }

  /** @returns {boolean} still alive */
  update(dt) {
    let alive = false;
    for (const p of this.parts) alive = p.update(dt) || alive;
    return alive;
  }

  dispose() { for (const p of this.parts) p.dispose(); this.parts = []; }
}

/** @param {"bomb"|"boat"} kind  @param {Object} cfg CITY_3D.fx */
export function makeBlast(kit, ev, cfg, kind) { return new Blast(kit, ev, cfg.blast[kind]); }
