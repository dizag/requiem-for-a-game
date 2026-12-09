// fake-wallet.js — the sandbox's stand-in for the players' wallets (the real
// ones live with the relay, design-economy.md). Points per player id, kept in
// localStorage; a player seen the first time gets `start` points.
//   balance(id) -> points    move(id, delta, why)    reset()
export function createFakeWallet(storage, key, start){
  const read = () => JSON.parse(storage.getItem(key) || "{}");
  const write = (all) => storage.setItem(key, JSON.stringify(all));
  const balance = (id) => {
    const all = read();
    return id in all ? all[id] : start;
  };
  const move = (id, delta) => {
    const all = read();
    all[id] = balance(id) + delta;
    write(all);
  };
  const reset = () => storage.removeItem(key);
  return { balance, move, reset };
}
