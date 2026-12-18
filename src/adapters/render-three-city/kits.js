// render-three-city/kits.js — the city's buildings: several kits of models (each kit shares one
// colour map), and palettes that repaint that map. A lot asks for a building by its zone and a
// steady number; it gets a copy that shares geometry, with the palette's materials.
import * as THREE from "three";
import { repaint, weighted } from "./palette-math.js";
import { materialKey } from "./material-key.js";

export class Kits {
  /** models: model-loads.js; prepare(model): centres it and softens it (Quarters'); done(): called once all loaded. */
  constructor(cfg, models, prepare, done) {
    this.cfg = cfg; this.models = {}; this.maps = new Map(); this.mats = new Map();
    const load = (url) => models.load(url, "load.buildings").then((g) => prepare(g.scene),
      (e) => { console.warn("city-3d: model did not load", url, e?.message ?? e); return null; });
    const kits = Object.entries(cfg.kits);
    Promise.all(kits.map(([, k]) => Promise.all(k.names.map((n) => load(k.dir + n + ".glb")))))
      .then((all) => { kits.forEach(([key], i) => { this.models[key] = all[i].filter(Boolean); }); done(); });
  }

  get any() { return Object.values(this.models).some((m) => m.length); }

  /** The building for lot n in zone {mix}: its model and palette, the same every time for the same n. */
  pick(zone, n) {
    const ready = Object.fromEntries(Object.entries(zone.mix).filter(([k]) => this.models[k]?.length));
    if (!Object.keys(ready).length) return null;
    const kit = weighted(ready, hash(n * 7 + 3)), list = this.models[kit];
    const pal = this.cfg.palettes;
    return { kit, model: list[Math.floor(hash(n) * list.length) % list.length], palette: weighted(pal.weights, hash(n * 13 + 5)) };
  }

  /** A copy of pick.model painted with pick.palette. */
  copy({ kit, model, palette }) {
    const c = model.clone(true), p = this.cfg.palettes.list[palette];
    c.traverse((o) => { if (o.isMesh && !Array.isArray(o.material)) o.material = this.#paint(kit, o.material, palette, p); });
    return c;
  }

  // One material for every model of a kit that is painted alike: each model file brings its own copy of
  // the kit's material, and houses that share one can be drawn together (static-batch.js). Alike: same
  // kit and palette, and the same look (material-key.js: name, colour, shine, glow, cut-out, point colours
  // and the same pictures — a kit's models all name the kit's one colour map).
  #paint(kit, mat, name, p) {
    const key = [kit, name, materialKey(mat)].join("|");
    if (!this.mats.has(key)) {
      const m = p ? mat.clone() : mat;
      if (!p) { /* as made: the first model's own material stands for all */ }
      else if (mat.map) m.map = this.#map(kit, mat.map, name, p);
      else m.color = new THREE.Color(...repaint(mat.color.r * 255, mat.color.g * 255, mat.color.b * 255, p).map((v) => v / 255));
      this.mats.set(key, m);
    }
    return this.mats.get(key);
  }

  // the kit's colour map repainted once per palette (all models of a kit share the same map)
  #map(kit, tex, name, p) {
    const key = kit + "|" + name;
    if (!this.maps.has(key)) {
      const img = tex.image, cv = document.createElement("canvas");
      cv.width = img.width; cv.height = img.height;
      const g = cv.getContext("2d"); g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, cv.width, cv.height), d = px.data;
      for (let i = 0; i < d.length; i += 4) [d[i], d[i + 1], d[i + 2]] = repaint(d[i], d[i + 1], d[i + 2], p);
      g.putImageData(px, 0, 0);
      const t = new THREE.CanvasTexture(cv);
      for (const k of ["colorSpace", "flipY", "wrapS", "wrapT", "magFilter", "minFilter", "channel"]) t[k] = tex[k];
      t.offset.copy(tex.offset); t.repeat.copy(tex.repeat); t.rotation = tex.rotation; t.needsUpdate = true;
      this.maps.set(key, t);
    }
    return this.maps.get(key);
  }
}

// a steady 0..1 from an integer
export function hash(n) { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }
