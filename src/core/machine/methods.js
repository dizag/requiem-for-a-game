// methods.js — the registry of methods the layer tables name.
//
// A layer leaf is a list of calls `[method, ...args]`; each method is a small
// pure function found here by name. Contract: fn(acc, env, ...args) -> acc.
// `acc` is what the walk has built so far (undefined before the first call),
// `env` the world and the subject(s), `args` the numbers the loader resolved
// from config paths. A new method is a new entry; a name is registered once.
"use strict";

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
