// src/adapters/render-three-city/gates/gates.js — the maze's portals: the
// big one in the centre and the smaller ones on the exits. Where they stand
// and who comes out is the View's (plugins.gates); a ship close by is the
// page's (the frame's extras.gates). A portal runs for either reason.
import { freeMaterials, freeShapes } from "../free-own.js";
import { createMotion } from "./motion.js";
import { facing } from "./facing.js";
import { Portal } from "./portal.js";
import { weather } from "./stone.js";

const placesOf = (gates) => gates.map((g) => `${g.x},${g.y},${!!g.centre}`).join(" ");

export class Gates {
  /** @param {THREE.Scene} scene  @param {Object} cfg CITY_3D  @param {Object} models model-loads.js */
  constructor(scene, cfg, models){
    this.scene = scene; this.cfg = cfg; this.model = null; this.list = []; this.places = ""; this.gone = false;
    models.load(cfg.gates.url, "load.gate").then((g) => this.#take(g.scene),
      (e) => console.warn("city-3d: the portal model did not load", e?.message ?? e));
  }

  #take(model){
    if (this.gone) return;
    model.traverse((o) => {
      if (!o.isMesh || o.name.startsWith("plasma")) return;
      o.castShadow = o.receiveShadow = true;
      weather(o.material, this.cfg.gates.octaves);
    });
    this.model = model;
  }

  #clear(){
    for (const { portal } of this.list){ this.scene.remove(portal.object); portal.dispose(); }
    this.list = [];
  }

  #build(view, gates){
    const { cellM, gates: cfg } = this.cfg;
    this.#clear();
    this.list = gates.map((g) => {
      const portal = new Portal(this.model, cfg), o = portal.object;
      o.position.set(g.x * cellM, cfg.heightM, g.y * cellM);
      o.rotation.y = facing(view, g);
      o.scale.setScalar(g.centre ? cfg.scale.centre : cfg.scale.edge);
      this.scene.add(o);
      return { portal, motion: createMotion(cfg) };
    });
  }

  /** @param {Object} view  @param {number} dt seconds  @param {{gates?:boolean[]}} [extras]
   *  @returns {boolean} whether the portals were built anew (the sun's shadows are then drawn again) */
  update(view, dt, extras){
    if (!this.model) return false;
    const gates = view.plugins?.gates?.gates ?? [], places = placesOf(gates), anew = places !== this.places;
    if (anew){ this.places = places; this.#build(view, gates); }
    this.list.forEach(({ portal, motion }, i) => {
      const active = !!gates[i].on || !!extras?.gates?.[i];
      portal.show(motion.step(dt, { active, burst: !!gates[i].burst }), dt);
    });
    return anew;
  }

  dispose(){
    this.gone = true;
    this.#clear();
    if (this.model){ freeShapes(this.model); freeMaterials(this.model); this.model = null; }
  }
}
