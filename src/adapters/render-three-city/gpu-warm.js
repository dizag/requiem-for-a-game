// render-three-city/gpu-warm.js — sends every picture of the scene to the video card and builds
// its shaders ahead of time. Three.js does both only when a thing first comes before the camera,
// so a big landmark turning the corner stopped the game for a moment (owner 2026-12-12: "насича").
// A thing that is not on the scene yet (a new hero's boat, an effect) waits on a shelf (owner
// 2026-12-18: the game is heavy on older machines): a hidden group on the scene holding one of each,
// never drawn, but warmScene builds its shaders with the rest, and while it stays there three.js
// keeps them, so the first real one is drawn at once.
import * as THREE from "three";

/** Every texture on the scene's materials, each once; then the shaders, without waiting on them. */
export function warmScene(renderer, scene, camera) {
  const seen = new Set();
  scene.traverse((o) => [].concat(o.material ?? []).forEach((m) => Object.values(m).forEach((v) => {
    if (v?.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); }
  })));
  return renderer.compileAsync(scene, camera).catch(() => {}).then(() => seen.size);
}

/** A shelf on the scene: { add(...things), dispose() }; what is on it is hidden but warmed (warmScene). */
export function warmShelf(scene) {
  const shelf = new THREE.Group();
  shelf.name = "gpu-warm shelf"; shelf.visible = false; scene.add(shelf);
  return {
    group: shelf,
    add(...things) { shelf.add(...things); },
    dispose() { scene.remove(shelf); shelf.clear(); },
  };
}
