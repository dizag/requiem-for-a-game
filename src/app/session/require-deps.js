// src/app/session/require-deps.js — a class's required constructor deps,
// checked when it is built (final review I2): a missing one fails at page
// start, not when a method first runs. fns must be functions; objs must be
// there (not null / undefined).
export function requireDeps(owner, deps, { fns = [], objs = [] }){
  for (const n of fns)
    if (typeof deps[n] !== "function") throw new Error(owner + " needs " + n + " (a function)");
  for (const n of objs)
    if (deps[n] == null) throw new Error(owner + " needs " + n);
}
