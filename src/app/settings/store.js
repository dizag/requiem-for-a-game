// src/app/settings/store.js — the player's settings (the model): key
// bindings and sound volumes, kept in the browser's storage as JSON under
// one key (a blocked, full or broken storage just gives the defaults).
// Every change makes a new frozen state, saves it and tells the subscribers.
// The game logic never sees it: the input and audio adapters read it
// through the port (src/ports/settings.js).
//   createSettingsStore({storage, key, defaults: {keys, volumes, slots}})
//   -> {state(), bindings(), volumes(), conflicts(), rebind(action, slot, key),
//       setVolume(group, pct), setMuted(group, on), resetKeys(),
//       resetVolumes(), subscribe(f) -> unsubscribe}
import { sanitize } from "./sanitize.js";
import { conflictsOf } from "./conflicts.js";
import { clampPct } from "./volume.js";

export const SETTINGS_KEY = "pac.settings";

function load(storage, key, defaults){
  try {
    const raw = storage && storage.getItem(key);
    return sanitize(raw ? JSON.parse(raw) : null, defaults);
  } catch (e){ return sanitize(null, defaults); }
}

export function createSettingsStore({ storage, key = SETTINGS_KEY, defaults }){
  let state = load(storage, key, defaults);
  const subs = new Set();
  const commit = (next) => {
    state = sanitize(next, defaults);
    try { if (storage) storage.setItem(key, JSON.stringify(state)); } catch (e){}
    for (const f of [...subs]) f(state);
  };
  const withKeys = (keys) => commit({ ...state, keys });
  const withVolume = (group, patch) => {
    if (!Object.hasOwn(state.volumes, group)) return;
    commit({ ...state, volumes: { ...state.volumes, [group]: { ...state.volumes[group], ...patch } } });
  };
  return {
    state: () => state,
    bindings: () => state.keys,
    volumes: () => state.volumes,
    conflicts: () => conflictsOf(state.keys),
    rebind(action, slot, k){
      if (!Object.hasOwn(state.keys, action) || !(slot >= 0 && slot < defaults.slots)) return;
      const row = [...state.keys[action]];
      row[slot] = String(k || "").toLowerCase();
      withKeys({ ...state.keys, [action]: row });
    },
    setVolume: (group, pct) => withVolume(group, { pct: clampPct(pct) }),
    setMuted: (group, on) => withVolume(group, { muted: !!on }),
    resetKeys: () => withKeys(null),
    resetVolumes: () => commit({ ...state, volumes: null }),
    subscribe(f){ subs.add(f); return () => subs.delete(f); },
  };
}
