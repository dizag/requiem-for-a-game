// input-keys/bind-index.js — key bindings (the settings port's {action:
// [keys]}) -> a key -> action lookup. Actions are read in `order`; a key bound
// to two actions belongs to the first. The index is rebuilt only when the
// bindings object changes (the store makes a new one on every change).
//   indexOf(bindings, order) -> Map key -> action
//   keyLookup(getBindings, order) -> (key) -> action | null
//   physicalKey(e) -> the Latin letter / digit of the key's place ("KeyW" -> "w",
//     "Digit1" -> "1"), or null; eventAction(lookup, e) -> e.key's action, else
//     the place's (owner 2026-12-12: on a Bulgarian layout W types "в" and only the
//     arrows worked)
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

const PLACE = [[/^Key([A-Z])$/, (m) => m[1].toLowerCase()], [/^Digit([0-9])$/, (m) => m[1]]];
export function physicalKey(e){
  const code = String((e && e.code) || "");
  for (const [re, f] of PLACE){ const m = re.exec(code); if (m) return f(m); }
  return null;
}

export function eventAction(lookup, e){
  const a = lookup(String((e && e.key) || "").toLowerCase());
  if (a !== null) return a;
  const p = physicalKey(e);
  return p === null ? null : lookup(p);
}
