// render-three-city/kit-quarters.js — the "buildings" look (?look=buildings, city-looks.js): city buildings side by side along
// every block's edges, fronts to the streets, a green courtyard inside (which kits by the block's
// zone; kits.js); beside every flag, and here and there, a landmark alone on a paved square or in a park (landmark-places.js);
// trees in the parks around the maze; rocks along the thin walls. Models load once; every house is a copy that shares
// geometry and materials with the original.
import * as THREE from "three";
import { kindOf, rectInMetres } from "./wall-rects.js";
import { terraceSlots, houseScale, landmarkFit } from "./house-layout.js";
import { landmarkPlaces } from "./landmark-places.js";
import { batchStatic } from "./static-batch.js";
import { stripGround } from "./model-strip.js";
import { Trees } from "./trees.js";
import { ModelTrees } from "./model-trees.js";
import { RockFences } from "./rock-fences.js";
import { Kits, hash } from "./kits.js";
import { zoneOf } from "./palette-math.js";

export class KitQuarters {
  constructor(scene, cfg, models, thin = () => 0) {
    this.scene = scene; this.cfg = cfg; this.group = null; this.plan = null;
    this.loaded = false; this.landmarks = null; this.trees = cfg.trees.models ? new ModelTrees(scene, cfg, models) : new Trees(scene, cfg);
    this.rocks = cfg.rocks ? new RockFences(scene, cfg, models) : null;
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.lawn = { geo: flat, mat: new THREE.MeshLambertMaterial({ color: cfg.yard.color }) };
    this.plaza = { geo: flat, mat: new THREE.MeshLambertMaterial({ color: cfg.landmarks.plazaColor }) };
    const load = (l) => models.load(l.url, l.name ?? "load.landmark").then((g) => { const m = this.#prepare(g.scene, !!l.street); thin(m, l.sizeM); return m; },
      (e) => { console.warn("city-3d: model did not load", l.url, e?.message ?? e); return null; });
    let waiting = 2;
    const ready = () => { if (--waiting === 0) { this.loaded = true; this.#draw(); } };
    this.kits = new Kits(cfg.quarter, models, (m) => this.#prepare(m, false), ready);
    Promise.all(cfg.landmarks.list.map(load)).then((landmarks) => { this.landmarks = landmarks; ready(); });
  }

  /** New maze: rects from MazeMesh, the board size for the edge test; taken(p): ground kept free (gates/clearing.js);
   *  flags: the flags' cells, each gets a landmark beside it. */
  build(rects, cols, rows, taken, flags = []) { this.plan = { rects, cols, rows, taken, flags }; this.#draw(); }

  /** Centred on its own origin, standing on y = 0, softer materials; strip: drop the street pieces first. */
  #prepare(model, strip) {
    const box = strip ? stripGround(model, this.cfg.strip) : new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
    model.position.set(-c.x, -box.min.y, -c.z);
    const { metalnessScale, roughnessMin } = this.cfg.material;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      for (const m of [o.material].flat()) {
        if ("metalness" in m) m.metalness *= metalnessScale;
        if ("roughness" in m) m.roughness = Math.max(m.roughness, roughnessMin);
      }
    });
    const holder = new THREE.Group(); holder.add(model);
    holder.userData.size = box.getSize(new THREE.Vector3());
    return holder;
  }

  #draw() {
    if (!this.plan) return;
    this.batch?.dispose();                               // the batches own their geometry; the copies share theirs
    if (this.group) this.scene.remove(this.group);
    this.group = new THREE.Group(); this.trees.clear(); this.rocks?.clear();
    const { rects, cols, rows, flags } = this.plan, ready = (this.landmarks ?? []).filter(Boolean);
    const { reachCells, minShare } = this.cfg.landmarks;
    const landmarks = ready.map((m) => ({ ...this.#spec(m), size: m.userData.size }));
    const chosen = landmarkPlaces(rects, { cols, rows, flags, landmarks, roomOf: (r) => this.#room(r), reachCells, minShare });
    const draw = { park: (r, i) => this.#park(r, chosen.get(i), ready), fence: (r) => this.rocks?.line(r, { trees: this.trees.one ? this.trees : null, taken: this.plan.taken }), block: (r, i) => this.#block(r, i, chosen.get(i), ready) };
    rects.forEach((r, i) => draw[kindOf(r, cols, rows)](r, i));
    this.batch = batchStatic(this.group, this.cfg.batch);   // houses and lawns never move: few draw calls (static-batch.js)
    this.scene.add(this.group);
  }

  #block(r, i, n, ready) {
    if (!this.loaded) return;                             // models still loading: the plinth only
    if (n !== undefined) return this.#landmark(r, ready[n], this.#spec(ready[n]));
    this.#quarter(r, i);
  }

  #spec(model) { return this.cfg.landmarks.list[this.landmarks.indexOf(model)]; }

  // a block's free ground: its cells less the plinth's inset (which widens the street) and marginM
  #free(r) { return this.#inner(r, this.cfg.plinths.block.insetM + this.cfg.quarter.marginM); }

  // what a landmark may take: a park to its edge; of a block, the paved square stays around it
  #room(r) {
    if (kindOf(r, this.plan.cols, this.plan.rows) === "park") return this.#inner(r, this.cfg.plinths.park.insetM);
    const { w, d } = this.#free(r), p = this.cfg.landmarks.plazaM; return { w: w - 2 * p, d: d - 2 * p };
  }

  #inner(r, marginM) {
    const b = rectInMetres(r, this.cfg.cellM), m = marginM;
    return { x0: b.minX + m, z0: b.minZ + m, w: b.maxX - b.minX - 2 * m, d: b.maxZ - b.minZ - 2 * m, b };
  }

  #park(r, n, ready) {
    const under = n === undefined ? () => false : this.#monument(r, ready[n], this.#spec(ready[n]));
    const { x0, z0, w, d } = this.#inner(r, this.cfg.plinths.park.insetM + this.cfg.trees.edgeM);
    this.trees.fill({ minX: x0, maxX: x0 + w, minZ: z0, maxZ: z0 + d }, this.cfg.plinths.park.heightM, { rocks: this.rocks, taken: (p) => under(p) || this.plan.taken?.(p) });
  }

  /** A landmark in the middle of a park; returns whether a spot is under it (round, as a hill is): no tree there. */
  #monument(r, model, spec) {
    const { b } = this.#room(r), { size } = model.userData, { scale, turns } = landmarkFit(size, this.#room(r), spec.sizeM, spec.turns);
    const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2, [w, d] = turns % 2 ? [size.z, size.x] : [size.x, size.z];
    this.#place(model.clone(true), scale, turns, x, z, 1, this.cfg.plinths.park.heightM);
    return (p) => Math.hypot((p.x - x) / (w * scale / 2), (p.z - z) / (d * scale / 2)) < 1;
  }

  #quarter(r, i) {
    if (!this.kits.any) return this.#fallback(r);
    const q = this.cfg.quarter, { x0, z0, w, d } = this.#free(r), { cols, rows } = this.plan;
    const zone = zoneOf(q.zones, r.x + r.w / 2, r.y + r.h / 2, cols, rows);
    const { lot, slots, yard } = terraceSlots({ w, d }, q.lotM);
    slots.forEach((s, k) => {
      const pick = this.kits.pick(zone, i * 97 + k);
      if (!pick) return;
      const size = pick.model.userData.size, tall = 1 + q.heightJitter * (2 * hash(i * 131 + k) - 1);
      this.#place(this.kits.copy(pick), houseScale(size, lot * q.fill, q.maxHeightM), s.turns, x0 + s.u, z0 + s.v, tall);
    });
    if (yard) this.#yard({ minX: x0 + yard.u0, maxX: x0 + yard.u1, minZ: z0 + yard.v0, maxZ: z0 + yard.v1 });
  }

  /** The courtyard: a lawn on the plinth and a few trees. */
  #yard(a) {
    const y = this.cfg.plinths.block.heightM, lawn = new THREE.Mesh(this.lawn.geo, this.lawn.mat);
    lawn.scale.set(a.maxX - a.minX, 1, a.maxZ - a.minZ);
    lawn.position.set((a.minX + a.maxX) / 2, y + 0.1, (a.minZ + a.maxZ) / 2);
    lawn.receiveShadow = true;
    this.group.add(lawn);
    const e = this.cfg.yard.treeEdgeM;
    if (a.maxX - a.minX > 2 * e && a.maxZ - a.minZ > 2 * e)
      this.trees.fill({ minX: a.minX + e, maxX: a.maxX - e, minZ: a.minZ + e, maxZ: a.maxZ - e }, y, { taken: this.plan.taken });
  }

  /** A building alone in the middle of its block, a paved square all around it. */
  #landmark(r, model, spec) {
    const { b, w, d } = this.#free(r);
    const fit = landmarkFit(model.userData.size, this.#room(r), spec.sizeM, spec.turns);
    const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2, square = new THREE.Mesh(this.plaza.geo, this.plaza.mat);
    square.scale.set(w, 1, d);
    square.position.set(x, this.cfg.plinths.block.heightM + 0.1, z);
    square.receiveShadow = true;
    this.group.add(square);
    this.#put(model, fit.scale, fit.turns, x, z);
  }

  #put(model, scale, turns, x, z, tall = 1) { this.#place(model.clone(true), scale, turns, x, z, tall); }

  #place(copy, scale, turns, x, z, tall = 1, y = this.cfg.plinths.block.heightM) {
    copy.scale.set(scale, scale * tall, scale);
    copy.rotation.y = turns * Math.PI / 2;
    copy.position.set(x, y, z);
    this.group.add(copy);
  }

  /** No house model at all: a plain block, as tall as a house. */
  #fallback(r) {
    const { x0, z0, w, d } = this.#free(r), f = this.cfg.quarter;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, f.lotM, d), new THREE.MeshLambertMaterial({ color: f.fallbackColor }));
    box.position.set(x0 + w / 2, this.cfg.plinths.block.heightM + f.lotM / 2, z0 + d / 2);
    box.castShadow = true;
    this.group.add(box);
  }

  dispose() { this.batch?.dispose(); this.batch = null; if (this.group) this.scene.remove(this.group); this.group = null; this.plan = null; this.trees.dispose(); this.rocks?.dispose(); }
}
