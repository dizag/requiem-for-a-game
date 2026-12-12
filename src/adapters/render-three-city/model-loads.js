// render-three-city/model-loads.js — every 3D model the city downloads goes through here, each with a
// name (a lang key: "load.ghost", "landmark.nevsky"…), so the start screen can say what is coming and
// the menu's ENTER can wait until all are in (owner 2026-12-12: on a phone the game started before the
// 20 MB ghost came, then froze waiting). Models with the same name are one line (the city's buildings).
// A model that fails counts as done (it was already only a warning: the game draws without it).

const MB = 1024 * 1024;
const mbOf = (bytes) => (bytes / MB).toFixed(1);

/** loader: anything with loadAsync(url, onProgress) — render.js gives a GLTFLoader. */
export function createModelLoads(loader) {
  const files = [], subs = new Set();
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  function state() {
    const names = [...new Set(files.map((f) => f.name))];
    const items = names.map((name) => {
      const mine = files.filter((f) => f.name === name);
      return { name, done: sum(mine, (f) => +f.done), all: mine.length, mb: mbOf(sum(mine, (f) => f.bytes)) };
    });
    return { done: sum(files, (f) => +f.done), all: files.length, mb: mbOf(sum(files, (f) => f.bytes)), items };
  }
  const tell = () => { const s = state(); subs.forEach((f) => f(s)); };
  return {
    /** The model at url (a promise of the GLTF), counted under name. */
    load(url, name) {
      const file = { name, bytes: 0, done: false }; files.push(file); tell();
      return loader.loadAsync(url, (e) => { file.bytes = e.loaded; tell(); })
        .finally(() => { file.done = true; tell(); });
    },
    /** f({done, all, mb, items:[{name, done, all, mb}]}) now and on every change; returns stop. */
    watch(f) { subs.add(f); f(state()); return () => subs.delete(f); },
  };
}
