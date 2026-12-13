// src/app/lens/store.js — the model of the map lens switches (owner
// 2026-12-13): one on / off per effect of src/config/lens.js, kept in the
// browser's storage as JSON under its own key (a blocked, full or broken
// storage gives the config's defaults). Every change saves and tells the
// subscribers; the drawing never reads it, the lens layers do.
//   createLensStore({storage, key, effects}) -> {names, on(name),
//   set(name, on), subscribe(f) -> unsubscribe}
const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);

/** a saved object (anything JSON.parse gave) -> {name: boolean} for each effect, the default where bad. Pure. */
export function lensOf(saved, effects){
  const s = isObj(saved) ? saved : {};
  const out = {};
  for (const [name, e] of Object.entries(effects)) out[name] = typeof s[name] === "boolean" ? s[name] : !!e.on;
  return Object.freeze(out);
}

/** The effects with on set for those onByLook[look] names (a look with none: as they are). Pure. */
export function effectsForLook(effects, onByLook, look){
  const on = new Set(onByLook?.[look] ?? []);
  return Object.freeze(Object.fromEntries(Object.entries(effects).map(([n, e]) => [n, on.has(n) ? { ...e, on: true } : e])));
}

function load(storage, key, effects){
  try {
    const raw = storage && storage.getItem(key);
    return lensOf(raw ? JSON.parse(raw) : null, effects);
  } catch (e){ return lensOf(null, effects); }
}

export function createLensStore({ storage, key, effects }){
  let state = load(storage, key, effects);
  const subs = new Set();
  const names = Object.freeze(Object.keys(effects));
  return {
    names,
    on: (name) => state[name] === true,
    set(name, on){
      if (!Object.hasOwn(state, name)) return;
      state = lensOf({ ...state, [name]: !!on }, effects);
      try { if (storage) storage.setItem(key, JSON.stringify(state)); } catch (e){}
      for (const f of [...subs]) f(state);
    },
    subscribe(f){ subs.add(f); return () => subs.delete(f); },
  };
}
