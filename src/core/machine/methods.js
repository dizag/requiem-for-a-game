// methods.js — the registry of methods the layer tables name.
//
// A layer leaf is a list of calls `[method, ...args]`; each method is a small
// pure function found here by name. Contract: fn(acc, env, ...args) -> acc.
// `acc` is what the walk has built so far (undefined before the first call),
// `env` the world and the subject(s), `args` the numbers the loader resolved
// from config paths. A new method is a new entry; a name is registered once.
"use strict";

import { PERMILLE } from "../units.js";

export function createMethods() {
  const fns = new Map();
  return Object.freeze({
    register(name, fn) {
      if (fns.has(name)) throw new Error("method " + name + " registered twice");
      fns.set(name, fn);
    },
    has: (name) => fns.has(name),
    get: (name) => fns.get(name),
  });
}

// The speed layer's methods (state machine Task 5). The value is
// {pace, k}: pace in ms per cell (smaller = faster), k a ‰ factor on it.
//   set(pace)       the subject's base pace, k = PERMILLE (the whole);
//   step(section)   pace -= floor(progress / every) * by, never below min,
//                   where section = {every, by, min} (a config section the
//                   loader resolved) and progress = dots eaten (dots0 - left);
//   mul(f)          k = k * f / PERMILLE, truncated (‰ * ‰ stays ‰).
const progress = (w) => w.dots0 - w.dots.size;

const BASE = {
  set:  (acc, env, pace) => ({ pace, k: PERMILLE }),
  step: (acc, env, { every, by, min }) =>
    ({ ...acc, pace: Math.max(min, acc.pace - ((progress(env.world) / every) | 0) * by) }),
  mul:  (acc, env, f) => ({ ...acc, k: (acc.k * f / PERMILLE) | 0 }),
};

export function registerBaseMethods(methods) {
  Object.entries(BASE).forEach(([name, fn]) => methods.register(name, fn));
}
