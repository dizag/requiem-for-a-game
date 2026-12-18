// render-three-city/free-own.js — frees what an object on the scene owns on the video card when it
// leaves for good. Three.js frees nothing by itself: a material or a shape that is only dropped keeps
// its place in the renderer's books (renderer.info) until its dispose().
//   freeMaterials(root): every material under root (a copy made for this one object: a boat's, a ghost's).
//   freeShapes(root):    every geometry under root (only when the object made its own, not a shared one).
// Pictures (textures) are never freed here: the copies share them with the loaded model.

/** Disposes every material of the meshes under root. */
export function freeMaterials(root) {
  root.traverse((o) => { for (const m of [o.material ?? []].flat()) m.dispose(); });
}

/** Disposes every geometry of the meshes under root. */
export function freeShapes(root) {
  root.traverse((o) => { o.geometry?.dispose(); });
}
