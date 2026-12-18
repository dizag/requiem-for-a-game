// static-look.js: which meshes are drawn alike and which are drawn at all; material-key.js: which
// materials are painted alike. Pure: plain objects stand for the meshes, materials and pictures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookOf, shown, kindsOf } from "../src/adapters/render-three-city/static-look.js";
import { materialKey, pictureKey } from "../src/adapters/render-three-city/material-key.js";

const mesh = (o = {}) => Object.assign({ material: { uuid: "m1" }, castShadow: true, receiveShadow: true, renderOrder: 0,
                                         layers: { mask: 1 }, geometry: { attributes: { position: { itemSize: 3 }, normal: { itemSize: 3 } } } }, o);
const node = (visible, parent = null) => ({ visible, parent });

test("look: the same material, shadows and kinds of numbers are drawn alike", () => {
  assert.equal(lookOf(mesh()), lookOf(mesh()));
  assert.notEqual(lookOf(mesh()), lookOf(mesh({ material: { uuid: "m2" } })));
  assert.notEqual(lookOf(mesh()), lookOf(mesh({ castShadow: false })));
});

test("look: another renderOrder or other layers is not drawn as one with the rest", () => {
  assert.notEqual(lookOf(mesh()), lookOf(mesh({ renderOrder: 2 })));
  assert.notEqual(lookOf(mesh()), lookOf(mesh({ layers: { mask: 8 } })));
  assert.equal(lookOf(mesh({ renderOrder: 2, layers: { mask: 8 } })), lookOf(mesh({ renderOrder: 2, layers: { mask: 8 } })));
});

test("kinds: only what a batch carries, in a fixed order", () => {
  assert.deepEqual(kindsOf({ attributes: { uv: {}, tangent: {}, position: {}, color: {} } }), ["color", "position", "uv"]);
});

test("shown: a mesh under a hidden parent, however far up, is not drawn", () => {
  const top = node(true), hidden = node(false, top), deep = node(true, hidden), leaf = node(true, deep);
  assert.equal(shown(leaf, top), false);
  assert.equal(shown(node(true, node(true, top)), top), true);
  assert.equal(shown(node(false, top), top), false);
});

test("shown: the top's own visibility is its owner's (a hidden group is batched, and hides its batch)", () => {
  const top = node(false, node(false));
  assert.equal(shown(node(true, top), top), true);
  assert.equal(shown(node(true, top)), false);          // no top named: all the way up
});

const colour = (hex) => ({ getHex: () => hex });
const pic = (name, w = 64, o = {}) => Object.assign({ uuid: "t" + Math.random(), name, image: { width: w, height: w }, flipY: false, wrapS: 1000, wrapT: 1000,
                                                      channel: 0, colorSpace: "srgb", offset: { x: 0, y: 0 }, repeat: { x: 1, y: 1 }, rotation: 0 }, o);
const mat = (o = {}) => Object.assign({ name: "colormap", type: "MeshStandardMaterial", color: colour(0xffffff), roughness: 1, metalness: 0, map: pic("colormap"),
                                        transparent: false, opacity: 1, side: 0, emissive: colour(0), emissiveIntensity: 1, emissiveMap: null, alphaTest: 0,
                                        vertexColors: false, normalMap: null, normalScale: { x: 1, y: 1 } }, o);

test("material key: two files' copies of one material (each its own copy of the picture) are alike", () => {
  const a = mat(), b = mat();
  assert.notEqual(a.map.uuid, b.map.uuid);
  assert.equal(materialKey(a), materialKey(b));
});

test("material key: another picture, glow, cut-out, point colours or normal map is another material", () => {
  const key = materialKey(mat());
  const others = { map: pic("other"), "map size": pic("colormap", 128), "map laid": pic("colormap", 64, { repeat: { x: 2, y: 1 } }), "no map": null };
  for (const [what, map] of Object.entries(others)) assert.notEqual(materialKey(mat({ map })), key, what);
  for (const change of [{ emissive: colour(0x112233) }, { emissiveMap: pic("glow") }, { alphaTest: 0.5 }, { vertexColors: true },
                        { normalMap: pic("bumps") }, { color: colour(0x808080) }, { opacity: 0.5 }])
    assert.notEqual(materialKey(mat(change)), key, Object.keys(change)[0]);
});

test("picture key: a picture with no name is only itself", () => {
  assert.notEqual(pictureKey(pic("")), pictureKey(pic("")));
  const t = pic("");
  assert.equal(pictureKey(t), pictureKey(t));
  assert.equal(pictureKey(null), pictureKey(undefined));
});
