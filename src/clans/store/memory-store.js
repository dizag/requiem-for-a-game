// memory-store.js — the clans store port in memory (tests): load() gives the
// last saved state or null, save(state) keeps a copy. Both are async, like
// every store adapter (localStorage now, a file or Firebase later).
export function memoryClanStore(){
  let kept = null;
  return {
    load: async () => (kept ? structuredClone(kept) : null),
    save: async (s) => { kept = structuredClone(s); },
  };
}
