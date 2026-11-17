// machine.js — the state machine over the loaded layer tables.
//
// value(layer, obj, prop, world, subject, seed): walk the layer for the
//   subject's active states and fold the calls through the methods,
//   acc = fn(acc, env, ...args), starting from undefined.
// fire(event, a, b, world, ctx): match interaction[event][a][b] by the fixed
//   dimensions (keys from ctx), run each call the same way; returns the calls.
// hash: the tables' hash, key order included (numbers are hashed by the caller).
//
// Active states come from the states layer; deriving them is the next task
// (states.js), so until then only "default" is active.
"use strict";

import { DEFAULTS } from "../../config/numbers.js";
import { loadLayers, numbersAt } from "./loader.js";
import { walk, match, INTERACTION_DIMS } from "./lookup.js";
import { at } from "./util.js";

const BUNDLE = "bundle";
const activeStates = () => [];

export function createMachine({ layers, methods, checks }, numbers = DEFAULTS) {
  const loaded = loadLayers([{ id: BUNDLE, layers }], numbersAt(numbers), { methods, checks });
  const run = (calls, env) =>
    calls.reduce((acc, [m, ...args]) => methods.get(m)(acc, env, ...args), undefined);
  return Object.freeze({
    hash: loaded.hash,
    value(layer, obj, prop, world, subject, seed) {
      const calls = walk(loaded.layers[layer], activeStates(world, subject), obj, prop);
      return run(calls, { world, subject, seed });
    },
    fire(event, a, b, world, ctx) {
      const calls = match(at(at(at(at(loaded.layers, "interaction"), event), a), b), ctx, INTERACTION_DIMS) ?? [];
      run(calls, { world, a, b, ctx });
      return calls;
    },
  });
}
