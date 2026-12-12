// render-three-city/model-loads.js — every 3D model the city downloads goes through here, so the menu
// can tell how many are done and how much has come ({done, all, mb}): ENTER waits until all are in
// (owner 2026-12-12: on a phone the game started before the 20 MB ghost came, then froze waiting).
// A model that fails counts as done (it was already only a warning: the game draws without it).
const MB = 1024 * 1024;

/** loader: anything with loadAsync(url, onProgress) — render.js gives a GLTFLoader. */
export function createModelLoads(loader) {
  const got = new Map(), subs = new Set();
  let all = 0, done = 0;
  const state = () => ({ done, all, mb: (([...got.values()].reduce((a, b) => a + b, 0)) / MB).toFixed(1) });
  const tell = () => { const s = state(); subs.forEach((f) => f(s)); };
  return {
    /** The model at url (a promise of the GLTF), counted. */
    load(url) {
      all++; const key = all; got.set(key, 0); tell();
      return loader.loadAsync(url, (e) => { got.set(key, e.loaded); tell(); })
        .finally(() => { done++; tell(); });
    },
    /** f({done, all, mb}) now and on every change; returns stop. */
    watch(f) { subs.add(f); f(state()); return () => subs.delete(f); },
  };
}
