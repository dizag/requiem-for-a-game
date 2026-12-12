// render-three-city/props/keyed-set.js — a set of scene things kept in step with a list: one thing
// per key, made when its key comes, dropped when it goes, placed every frame.
export class KeyedSet {
  /** @param {THREE.Object3D} parent  @param {(item)=>{group:THREE.Object3D}} make  @param {(item)=>string} keyOf */
  constructor(parent, make, keyOf) { this.parent = parent; this.make = make; this.keyOf = keyOf; this.byKey = new Map(); }

  /** @param {Array} items  @param {(thing, item)=>void} place */
  sync(items, place) {
    const seen = new Set();
    for (const it of items) {
      const k = this.keyOf(it);
      seen.add(k);
      let th = this.byKey.get(k);
      if (!th) { th = this.make(it); this.byKey.set(k, th); this.parent.add(th.group); }
      place(th, it);
    }
    for (const [k, th] of this.byKey) if (!seen.has(k)) { this.#drop(th); this.byKey.delete(k); }
  }

  #drop(th) {
    this.parent.remove(th.group);
    th.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }

  dispose() { for (const th of this.byKey.values()) this.#drop(th); this.byKey.clear(); }
}
