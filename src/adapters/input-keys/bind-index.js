// input-keys/bind-index.js — key bindings (the settings port's {action:
// [keys]}) -> a key -> action lookup. Actions are read in `order`; a key bound
// to two actions belongs to the first. The index is rebuilt only when the
// bindings object changes (the store makes a new one on every change).
//   indexOf(bindings, order) -> Map key -> action
//   keyLookup(getBindings, order) -> (key) -> action | null
export function indexOf(bindings, order){
  const m = new Map();
  for (const a of order)
    for (const k of (bindings && bindings[a]) || []) if (k && !m.has(k)) m.set(k, a);
  return m;
}

export function keyLookup(getBindings, order){
  let seen, map = new Map();
  return (key) => {
    const b = getBindings();
    if (b !== seen){ seen = b; map = indexOf(b, order); }
    return map.has(key) ? map.get(key) : null;
  };
}
