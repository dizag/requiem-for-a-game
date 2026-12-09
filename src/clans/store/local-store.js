// local-store.js — the clans store port in the browser (sandbox page): the
// state as JSON under one localStorage key. Same port as memory-store.js:
// async load() -> state | null, async save(state).
export function localClanStore(storage, key){
  return {
    load: async () => {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    },
    save: async (s) => { storage.setItem(key, JSON.stringify(s)); },
  };
}
