// render-three-city/model-scatter.js — many copies of a few small models (trees, rocks), one instanced
// mesh per model part, so a thousand trees are a handful of draw calls. Each model is set on its own
// origin, standing on y = 0, and sized so its height (fit "height") or its widest side (fit "foot") is 1.
// Spots asked for before the models came are kept and drawn once they are in. o.paint: a material's
// name -> its colour, to bring a model into the look's palette (a name not there keeps its own).
import * as THREE from "three";

export class ModelScatter {
  /** o: {urls, name (the start screen's lang key), capacity (copies of each model), fit: "height" | "foot", paint?, soften?} */
  constructor(scene, models, o) {
    this.scene = scene; this.o = o; this.kinds = null; this.spots = []; this.gone = false;
    this.mats = new Map();
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0);
    Promise.all(o.urls.map((url) => models.load(url, o.name).then((g) => this.#kind(g.scene),
      (e) => { console.warn("city-3d: model did not load", url, e?.message ?? e); return null; })))
      .then((kinds) => { if (this.gone) return; this.kinds = kinds.filter(Boolean); this.spots.forEach((s) => this.#draw(s)); });
  }

  clear() { this.spots = []; for (const k of this.kinds ?? []) for (const p of k) { p.mesh.count = 0; p.mesh.boundingSphere = null; } }

  /** The copies leave the scene for good: the instanced meshes and the materials made here are freed. The
   *  shapes are the loaded models' own (the loader keeps them), so they stay; models still on their way are not drawn. */
  dispose() {
    this.gone = true; this.spots = [];
    for (const k of this.kinds ?? []) for (const p of k) { this.scene.remove(p.mesh); p.mesh.dispose(); }
    this.kinds = [];
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }

  /** One copy: pick in [0, 1) chooses the model; size metres (as fit says); turn in [0, 1) of a full turn; tall stretches it up. */
  put(pick, x, y, z, size, turn, tall = 1) {
    const s = { pick, x, y, z, size, turn, tall };
    this.spots.push(s);
    if (this.kinds) this.#draw(s);
  }

  #kind(model) {
    if (this.gone) return [];                           // it came after dispose(): nothing is made for it
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const unit = 1 / (this.o.fit === "height" ? size.y : Math.max(size.x, size.z));
    const base = new THREE.Matrix4().makeScale(unit, unit, unit).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
    const parts = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const mesh = new THREE.InstancedMesh(o.geometry, Array.isArray(o.material) ? o.material.map((m) => this.#paint(m)) : this.#paint(o.material), this.o.capacity);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.count = 0;   // culled by its copies' sphere, made again when they change (boundingSphere = null)
      this.scene.add(mesh);
      parts.push({ mesh, local: base.clone().multiply(o.matrixWorld) });
    });
    return parts;
  }

  // the material made fit for the look: o.soften {metalnessScale, roughnessMin} (the kits come fully
  // metal, which with nothing to reflect looks black), and the colour o.paint gives its name; one copy each
  #paint(mat) {
    const hex = this.o.paint?.[mat.name], soft = this.o.soften;
    if (hex === undefined && !soft) return mat;
    if (!this.mats.has(mat.uuid)) {
      const m = mat.clone();
      if (hex !== undefined) m.color.setHex(hex);
      if (soft && "metalness" in m) m.metalness *= soft.metalnessScale;
      if (soft && "roughness" in m) m.roughness = Math.max(m.roughness, soft.roughnessMin);
      this.mats.set(mat.uuid, m);
    }
    return this.mats.get(mat.uuid);
  }

  #draw({ pick, x, y, z, size, turn, tall }) {
    if (!this.kinds.length) return;
    const parts = this.kinds[Math.floor(pick * this.kinds.length) % this.kinds.length];
    this.q.setFromAxisAngle(this.up, turn * 2 * Math.PI);
    const place = this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(size, size * tall, size));
    for (const p of parts) {
      if (p.mesh.count >= this.o.capacity) continue;
      p.mesh.setMatrixAt(p.mesh.count++, place.clone().multiply(p.local));
      p.mesh.instanceMatrix.needsUpdate = true; p.mesh.boundingSphere = null;   // three.js makes it again before it culls
    }
  }
}
