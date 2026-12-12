// render-three-city/model-loads.js — every 3D model the city downloads goes through here, each with a
// name (a lang key: "load.ghost", "landmark.nevsky"…), so the start screen can say what is coming and
// the menu's ENTER can wait until all are in (owner 2026-12-12: on a phone the game started before the
// 20 MB ghost came, then froze waiting). Models with the same name are one line (the city's buildings).
// A model that fails counts as done (it was already only a warning: the game draws without it).
// A model that stalls (no byte for o.stallMs; owner 2026-12-12: a phone stuck on the last building) is
// asked for again beside the slow one (url?try=n: the loader would join a request for the same url),
// up to o.tries asks in all; the first that comes wins. o.timer: {set, clear} (a test gives its own).
// o.urlOf(url): the name it is asked under (render.js: the stamped one, stamped-url.js).

const MB = 1024 * 1024;
const mbOf = (bytes) => (bytes / MB).toFixed(1);

const WALL = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) };
const tryUrl = (url, n) => (n === 1 ? url : url + (url.includes("?") ? "&" : "?") + "try=" + n);

/** One model: asked again while it stalls; resolves with the first that comes, fails when all failed. */
function fetchModel(loader, url, onBytes, { stallMs = 0, tries = 1, timer = WALL }) {
  return new Promise((ok, fail) => {
    let asked = 0, live = 0, over = false, idle = null;
    const quiet = () => { timer.clear(idle); idle = stallMs > 0 && asked < tries ? timer.set(ask, stallMs) : null; };
    const end = (f, v) => { if (over) return; over = true; timer.clear(idle); f(v); };
    function ask() {
      if (over) return;
      asked++; live++;
      loader.loadAsync(tryUrl(url, asked), (e) => { if (!over){ onBytes(e.loaded); quiet(); } })
        .then((g) => end(ok, g), (e) => { live--; if (live === 0) (asked < tries ? ask() : end(fail, e)); });
      quiet();
    }
    ask();
  });
}

/** loader: anything with loadAsync(url, onProgress) — render.js gives a GLTFLoader; o: {stallMs, tries, timer}. */
export function createModelLoads(loader, o = {}) {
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
      return fetchModel(loader, o.urlOf ? o.urlOf(url) : url, (b) => { file.bytes = Math.max(file.bytes, b); tell(); }, o)
        .finally(() => { file.done = true; tell(); });
    },
    /** f({done, all, mb, items:[{name, done, all, mb}]}) now and on every change; returns stop. */
    watch(f) { subs.add(f); f(state()); return () => subs.delete(f); },
  };
}
