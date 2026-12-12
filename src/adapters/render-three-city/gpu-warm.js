// render-three-city/gpu-warm.js — sends every picture of the scene to the video card and builds
// its shaders ahead of time. Three.js does both only when a thing first comes before the camera,
// so a big landmark turning the corner stopped the game for a moment (owner 2026-12-12: "насича").

/** Every texture on the scene's materials, each once; then the shaders, without waiting on them. */
export function warmScene(renderer, scene, camera) {
  const seen = new Set();
  scene.traverse((o) => [].concat(o.material ?? []).forEach((m) => Object.values(m).forEach((v) => {
    if (v?.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); }
  })));
  return renderer.compileAsync(scene, camera).catch(() => {}).then(() => seen.size);
}
