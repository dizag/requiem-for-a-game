// lookup.js — the two ways a layer table is read, both by direct key lookup.
//
// walk:  layer[state][obj][prop] for "default", then for each active state in
//        the order of the layer's own keys (that order is part of the table).
// match: a nested table addressed by fixed dimensions; on every level the
//        specific key is tried before "*", and an earlier dimension decides
//        before a later one. A specific branch with no leaf below falls back
//        to "*" on that level. A dimension missing from `keys` tries only "*".
//        A key may be a list of candidates, most specific first (a subject's
//        states, e.g. ["powered", "alive"]): each is tried in turn, then "*".
"use strict";

import { DEFAULT, at } from "./util.js";

export const INTERACTION_DIMS = Object.freeze(["mode", "rel", "shield", "aState", "bState", "tpl"]);

const ANY = "*";

export function walk(layer, activeStates, obj, prop) {
  const active = new Set(activeStates);
  const states = [DEFAULT, ...Object.keys(layer ?? {}).filter((s) => s !== DEFAULT && active.has(s))];
  return states.flatMap((s) => at(at(at(layer, s), obj), prop) ?? []);
}

function matchFrom(node, keys, dims, i) {
  if (node === undefined || i === dims.length) return node;
  for (const key of [...[].concat(keys[dims[i]] ?? []), ANY]) {
    const leaf = matchFrom(at(node, key), keys, dims, i + 1);
    if (leaf !== undefined) return leaf;
  }
  return undefined;
}

export function match(table, keys, dims) {
  return matchFrom(table, keys, dims, 0);
}
