// fake-stats.js — the sandbox's stand-in for what the game knows about a
// player: how many packages they delivered (the real count lives with the
// relay's missions, design-economy.md „Мисии“). Kept in localStorage.
//   delivered(id) -> n    add(id)    reset()
export function createFakeStats(storage, key){
  const read = () => JSON.parse(storage.getItem(key) || "{}");
  const delivered = (id) => read()[id] || 0;
  const add = (id) => {
    const all = read();
    all[id] = (all[id] || 0) + 1;
    storage.setItem(key, JSON.stringify(all));
  };
  const reset = () => storage.removeItem(key);
  return { delivered, add, reset };
}
