// plugins.js — the plugin loader (spec §11, B0 Task 7).
// A plugin: {id, version, dims, layers, kinds, rules, actions, guards,
// templates, hooks, view}. `guards` (optional, B0 T8): {name: (w, ctx) ->
// boolean}, pure predicates a row names in its `guard` field (ruling R2). loadPlugins(list) merges a list, in its fixed order, with the
// base game into one bundle:
//   {dims, layers, kinds, rows, actions, guards, templates, hooks:{name:[fn...]},
//    ids:["towers@1",...], table}
// rows = base rows then each plugin's rows; table = compileTable(rows, dims)
// bound to `actions` (base actions + every plugin's). A bundle is built per
// call, so every world owns its own table and action registry: nothing a
// world's plugins add can reach another world.
// Throws: the same plugin id twice ("plugin twice: <id>"), an overlapping
// row ("rules overlap: …", T4), an action name used twice ("rules: action
// twice: …"), a guard name used twice ("rules: guard twice: …") or a row
// naming an unregistered guard ("rules: unknown guard <name> in <rowId>"), a dim or kind added twice, or an unknown hook name.
//
// Hooks (each name -> fns in list order; how the core combines them):
//   onCreate(w)       conquest/classic world built, before dots0 is taken
//   onReset(w)        conquest attempt reset (where the old tower reset was)
//   winCheck(w)       conquest win = every dot gone AND every winCheck true
//   legacyHash(w)     the value cqSnap prints after "|Q" (none = 0; several
//                     are joined by ":" — only towers has one today)
//   kindAt(w, key)    refines the kind of an energizer cell (first defined
//                     answer wins; none = "energizer"). Also keeps random
//                     energizers off such cells.
//   energReserved(w)  energizers the plugin keeps in w.energ that do not
//                     count toward the random-energizer cap (summed)
//   onOwned(w)        B0 T9: createWorld({owned:true}) puts the plugin's
//                     state into its after-win shape (towers: all taken),
//                     at the end of creation; no w.rnd() draw allowed
// kindAt/energReserved are not in spec §11's list: they are the two places
// the old core read towers outside the take/reset/win/hash (spawnEnerg and the
// enterCell kind), kept generic so the core never names a plugin.
// A layer may carry `modes: [...]`: the world builds it only in those modes
// (towers: conquest only, so classic stays bit-identical).
// `view` is adapter-side: the core never imports it.
import { fnv1a } from "./hash.js";
import { compileTable } from "./rules/table.js";
import { createActions, bindActions, createGuards } from "./rules/actions.js";
import { BASE_DIMS, BASE_ROWS, registerBaseActions, registerBaseGuards } from "./rules/base-rules.js";

const HOOKS = ["onCreate", "onReset", "winCheck", "legacyHash", "kindAt", "energReserved",
               "onOwned"];

function loadPlugins(list){
  const ids = [], seen = new Set();
  const dims = [...BASE_DIMS], layers = [], kinds = [], rows = [...BASE_ROWS];
  const templates = [];
  const hooks = Object.fromEntries(HOOKS.map(h => [h, []]));
  const actions = createActions();
  registerBaseActions(actions);
  const guards = createGuards();
  registerBaseGuards(guards);
  for (const p of list){
    if (seen.has(p.id)) throw new Error("plugin twice: " + p.id);
    seen.add(p.id);
    ids.push(p.id + "@" + p.version);
    for (const d of (p.dims || [])){
      if (dims.indexOf(d) >= 0) throw new Error("plugin " + p.id + ": dim twice: " + d);
      dims.push(d);
    }
    for (const k of (p.kinds || [])){
      if (kinds.indexOf(k) >= 0) throw new Error("plugin " + p.id + ": kind twice: " + k);
      kinds.push(k);
    }
    layers.push(...(p.layers || []));
    rows.push(...(p.rules || []));
    templates.push(...(p.templates || []));
    for (const [name, fn] of Object.entries(p.actions || {})) actions.register(name, fn);
    for (const [name, fn] of Object.entries(p.guards || {})) guards.register(name, fn);
    for (const [name, fn] of Object.entries(p.hooks || {})){
      if (!hooks[name]) throw new Error("plugin " + p.id + ": unknown hook " + name);
      hooks[name].push(fn);
    }
  }
  const table = bindActions(compileTable(rows, dims, guards), actions);
  for (const h of HOOKS) Object.freeze(hooks[h]);
  return Object.freeze({
    dims: Object.freeze(dims), layers: Object.freeze(layers), kinds: Object.freeze(kinds),
    rows: Object.freeze(rows), actions, guards, templates: Object.freeze(templates),
    hooks: Object.freeze(hooks), ids: Object.freeze(ids), table,
  });
}

// the session's rules identity: the table hash plus the plugin list/versions
function sessionHash(bundle){
  return fnv1a(bundle.table.hash + "|" + bundle.ids.join(","));
}

export { loadPlugins, sessionHash, HOOKS };
