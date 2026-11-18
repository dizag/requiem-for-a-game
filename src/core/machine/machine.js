// machine.js — the state machine over the loaded layer tables.
//
// value(layer, obj, prop, world, subject, seed): walk the layer for the
//   subject's active states and fold the calls through the methods,
//   acc = fn(acc, env, ...args), starting from undefined.
// calls(event, a, b, ctx): the calls interaction[event][a][b] matches by the
//   fixed dimensions (keys from ctx; none matched: []), without running them.
// fire(event, a, b, world, ctx = {}): those calls, run in order with
//   env = {world, event, a, b, ctx}; returns the calls. ctx carries the keys
//   and what the methods act on (the subjects ctx.subj {a, b}, the cell key,
//   the collision pass collector out: see interaction.json's notes).
// rowStates(layer, obj, prop): the states that have a row in the layer at
//   [obj][prop], in layer key order (read only; the seats layer's
//   seatClaimed asks which states could take a seat event, Task 12).
// states(world, subject): the subject's active states (read only). value
//   derives only the states the layer has a row for at [obj][prop] (and what
//   they need): a world timer never derives a ghost's states.
// hash: the tables' hash (loader.js: canonical JSON, sorted keys, plus the
//   state order of every walked layer; numbers are hashed by the caller,
//   plugins.js sessionHash).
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
  const states = (world, subject, names) => deriveStates(loaded.layers.states, checks, world, subject, names);
  const run = (calls, env) =>
    calls.reduce((acc, [m, ...args]) => methods.get(m)(acc, env, ...args), undefined);
  const calls = (event, a, b, ctx = {}) =>
    match(at(at(at(at(loaded.layers, "interaction"), event), a), b), ctx, INTERACTION_DIMS) ?? [];
  const rowStates = (layer, obj, prop) => {
    const rows = loaded.layers[layer] ?? {};
    return Object.keys(rows).filter((s) => at(at(rows[s], obj), prop) !== undefined);
  };
  return Object.freeze({
    hash: loaded.hash,
    states,
    rowStates,
    value(layer, obj, prop, world, subject, seed) {
      const rows = loaded.layers[layer] ?? {};
      const active = states(world, subject, rowStates(layer, obj, prop));
      const calls = walk(rows, active, obj, prop);
      return run(calls, { world, subject, seed });
    },
    calls,
    fire(event, a, b, world, ctx = {}) {
      const found = calls(event, a, b, ctx);
      run(found, { world, event, a, b, ctx });
      return found;
    },
  });
}
