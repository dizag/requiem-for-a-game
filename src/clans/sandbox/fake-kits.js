// fake-kits.js — the sandbox's stand-in for the players' backpacks (the real
// ones live with the relay, KitBook; design-clans.md, owner decision 7).
// Per player id {type: count}, kept in localStorage; a player seen the first
// time starts with `start` ([{type, count}]). No wear, no caps, never in a
// maze: the desk's kits port (src/clans/host/clan-desk.js), made up.
//   pieceOf(id, type)  fits(id, type)  busy(id)  held(id)  give(id, type)
//   take(id, piece)    reset()
export function createFakeKits(storage, key, start){
  const startOf = () => Object.fromEntries(start.map((s) => [s.type, s.count]));
  const read = () => JSON.parse(storage.getItem(key) || "{}");
  const packOf = (id) => read()[id] || startOf();
  const write = (id, pack) => storage.setItem(key, JSON.stringify({ ...read(), [id]: pack }));
  const add = (id, type, d) => {
    const pack = packOf(id);
    pack[type] = (pack[type] || 0) + d;
    if (pack[type] <= 0) delete pack[type];
    write(id, pack);
  };
  return {
    pieceOf: (id, type) => (packOf(id)[type] > 0 ? { type, left: null, hp: null } : null),
    fits: () => true,
    busy: () => false,
    held: (id) => Object.entries(packOf(id)).map(([type, count]) => ({ type, count })),
    give: (id, type) => add(id, type, -1),
    take: (id, piece) => add(id, piece.type, 1),
    reset: () => storage.removeItem(key),
  };
}
