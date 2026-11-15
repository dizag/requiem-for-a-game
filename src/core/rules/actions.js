// actions.js — named actions for decision-table rows (spec: B0 Task 4).
// A row's `then` is [[name, params], ...]; run() calls fn(w, ctx, params) for
// each in list order. bindActions checks every name a table uses is
// registered, so a typo fails at compile time, not mid-game.

function createActions(){
  const fns = new Map();
  return {
    register(name, fn){ fns.set(name, fn); },
    has(name){ return fns.has(name); },
    run(w, then, ctx){
      for (const [name, params] of then) {
        const fn = fns.get(name);
        if (!fn) throw new Error("rules: unknown action " + name);
        fn(w, ctx, params);
      }
    },
  };
}

function bindActions(table, actions){
  for (const row of table.rows)
    for (const [name] of row.then)
      if (!actions.has(name)) throw new Error("rules: unknown action " + name + " in " + row.id);
  return table;
}

export { createActions, bindActions };
