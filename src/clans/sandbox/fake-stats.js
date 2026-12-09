// fake-stats.js — the sandbox's stand-in for what the game knows about a
// player: how many packages they delivered, and to whose mazes (the clan
// trial). The real counts live with the relay's missions (design-economy.md
// „Мисии“, design-clans.md „Изпитание на клана“). Kept in localStorage.
//   delivered(id) -> n    deliveredTo(id, owners) -> n    add(id, owner?)    reset()
export function createFakeStats(storage, key){
  const toKey = key + ".to";
  const readOf = (k) => () => JSON.parse(storage.getItem(k) || "{}");
  const read = readOf(key), readTo = readOf(toKey);
  const delivered = (id) => read()[id] || 0;
  const deliveredTo = (id, owners) => {
    const to = readTo()[id] || {};
    return owners.reduce((n, o) => n + (Object.hasOwn(to, o) ? to[o] : 0), 0);
  };
  const add = (id, owner = null) => {
    const all = read();
    all[id] = (all[id] || 0) + 1;
    storage.setItem(key, JSON.stringify(all));
    if (!owner || owner === id) return;
    const to = readTo();
    to[id] = { ...to[id], [owner]: ((to[id] || {})[owner] || 0) + 1 };
    storage.setItem(toKey, JSON.stringify(to));
  };
  const reset = () => { storage.removeItem(key); storage.removeItem(toKey); };
  return { delivered, deliveredTo, add, reset };
}
