// render-three-city/free-own.js — what an object on the scene owns on the video card is freed when
// it leaves (the heroes' and the ghosts' own materials, a marker's own shape: actors.js, ghosts.js).
// The module asks only for traverse / material / geometry of what it is given, so plain stand-ins
// are enough here: three.js itself comes from the page's import map and is not loaded under node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { freeMaterials, freeShapes } from "../src/adapters/render-three-city/free-own.js";

/** a stand-in scene object: traverse visits it and everything under it, as THREE.Object3D does */
function node(parts, ...kids) {
  return { ...parts, kids, traverse(f) { f(this); for (const k of this.kids) k.traverse(f); } };
}
/** a stand-in material or shape; freed collects the names disposed, in order */
const part = (freed, name) => ({ dispose() { freed.push(name); } });

test("freeMaterials: every material under the root, the shapes stay", () => {
  const freed = [];
  const root = node({},
    node({ geometry: part(freed, "geoA"), material: part(freed, "matA") }),
    node({}, node({ geometry: part(freed, "geoB"), material: [part(freed, "matB1"), part(freed, "matB2")] })));
  freeMaterials(root);
  assert.deepEqual(freed, ["matA", "matB1", "matB2"], "a shape may be shared with the others (a boat's): only its own materials go");
});

test("freeShapes: every geometry under the root, the materials stay", () => {
  const freed = [];
  const root = node({ geometry: part(freed, "geoRoot"), material: part(freed, "matRoot") },
    node({ geometry: part(freed, "geoKid"), material: part(freed, "matKid") }));
  freeShapes(root);
  assert.deepEqual(freed, ["geoRoot", "geoKid"]);
});

test("groups and bare objects (no material, no shape) are passed over", () => {
  const freed = [];
  const root = node({}, node({}), node({ material: part(freed, "mat") }), node({ geometry: part(freed, "geo") }));
  assert.doesNotThrow(() => { freeMaterials(root); freeShapes(root); });
  assert.deepEqual(freed, ["mat", "geo"]);
});
