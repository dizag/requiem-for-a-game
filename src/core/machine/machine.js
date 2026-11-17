// machine.js — the state machine over the loaded layer tables.
//
// value(layer, obj, prop, world, subject, seed): walk the layer for the
//   subject's active states and fold the calls through the methods,
//   acc = fn(acc, env, ...args), starting from undefined.
// fire(event, a, b, world, ctx): match interaction[event][a][b] by the fixed
//   dimensions (keys from ctx), run each call the same way; returns the calls.
// states(world, subject): the subject's active states (read only).
// hash: the tables' hash, key order included (numbers are hashed by the caller).
// The tables come as `layers` (one source) or `sources` ([{id, layers}], base
// first, then each plugin's contribution; see plugins.js bundle.machine).
//
// Active states come from the states layer, derived on every read from the
// world and the subject (states.js deriveStates with `checks`); none stored.
"use strict";

import { DEFAULTS } from "../../config/numbers.js";
import { loadLayers, numbersAt } from "./loader.js";
import { walk, match, INTERACTION_DIMS } from "./lookup.js";
import { deriveStates } from "./states.js";
import { at } from "./util.js";

const BUNDLE = "bundle";

export function createMachine({ layers, sources, methods, checks }, numbers = DEFAULTS) {
  const loaded = loadLayers(sources ?? [{ id: BUNDLE, layers }], numbersAt(numbers), { methods, checks });
  const states = (world, subject) => deriveStates(loaded.layers.states, checks, world, subject);
  const run = (calls, env) =>
    calls.reduce((acc, [m, ...args]) => methods.get(m)(acc, env, ...args), undefined);
  return Object.freeze({
    hash: loaded.hash,
    states,
    value(layer, obj, prop, world, subject, seed) {
      const active = states(world, subject);
      const calls = walk(loaded.layers[layer], active, obj, prop);
      return run(calls, { world, subject, seed });
    },
    fire(event, a, b, world, ctx) {
      const calls = match(at(at(at(at(loaded.layers, "interaction"), event), a), b), ctx, INTERACTION_DIMS) ?? [];
      run(calls, { world, a, b, ctx });
      return calls;
    },
  });
}
