// plugins.js — the plugin loader (spec §11, B0 Task 7).
// A plugin: {id, version, dims, layers, kinds, rules, actions, guards,
// templates, hooks, cmds, view}. `guards` (optional, B0 T8): {name: (w, ctx) ->
// boolean}, pure predicates a row names in its `guard` field (ruling R2). loadPlugins(list) merges a list, in its fixed order, with the
// base game into one bundle:
//   {dims, layers, kinds, rows, actions, guards, templates, hooks:{name:[fn...]},
//    cmds:{k:{check, apply}}, mods:["stealth",...], ids:["towers@1",...], table}
// rows = each plugin's rows (none since state machine Task 6); table =
// compileTable(rows, dims) bound to `actions` (every plugin's); machine = the machine
// tables, methods and checks (see "Machine tables" below). A bundle is built per
// call, so every world owns its own table and action registry: nothing a
// world's plugins add can reach another world.
// Throws: the same plugin id twice ("plugin twice: <id>"), an overlapping
// row ("rules overlap: …", T4), an action name used twice ("rules: action
// twice: …"), a guard name used twice ("rules: guard twice: …") or a row
// naming an unregistered guard ("rules: unknown guard <name> in <rowId>"), a dim or kind added twice, or an unknown hook name.
// Commands (net protocol §6.2): a plugin's `cmds` is {k: {check(w, seat, c)
// -> boolean, apply(w, seat, c)}}. All plugins' cmds merge into the frozen
// bundle.cmds, which w.applyCmd(seat, c) dispatches on c.k; the rights
// (owner seat etc.) live in check. A key twice throws ("plugin <id>: cmd
// twice: <k>"); an entry without both functions throws too.
//
// Hooks (each name -> fns in list order; how the core combines them):
//   onCreate(w)       conquest/classic world built, before dots0 is taken
//   onReset(w)        conquest attempt reset (where the old tower reset was)
//   winCheck(w)       conquest win = every dot gone AND every winCheck true
//   legacyHash(w)     the value cqSnap prints after "|Q" (none = 0; several
//                     are joined by ":" — only towers has one today)
//   kindAt(w, key)    refines the kind of an energizer cell (first defined
//                     answer wins; none = "energizer"). Also keeps random
//                     energizers off such cells. Siege Task 13: a claimed
//                     cell fires its enterCell on every pass, energizer
//                     there or not (the plugin's row decides).
//   energReserved(w)  energizers the plugin keeps in w.energ that do not
//                     count toward the random-energizer cap (summed)
//   onOwned(w)        B0 T9: createWorld({owned:true}) puts the plugin's
//                     state into its after-win shape (towers: all taken),
//                     at the end of creation; no w.rnd() draw allowed
//   ghostTarget(w, g) B0 T10: in owned, for a ghost with a template
//                     (w.tpl[g.ci] != null): the cell key (x*1000+y) the
//                     ghost heads for, or null/undefined = no opinion (first
//                     answer wins; none = the owned random walk). An adjacent
//                     cell is taken as the next step (reverse allowed); any
//                     other cell is steered to by BFS. May draw w.rnd().
//                     Ghost types T1: -1 = "stay on this cell" (the ghost
//                     rests TICK_MS and decides again after it).
//   ghostTags(w, g)   ghost modifiers T3: in owned, for a templated ghost, a
//                     list of tag strings (or null = none). w.ghostTags(g) is
//                     the union of every plugin's list, in plugin order, no
//                     repeats; src/core/visibility.js reads the tags (e.g.
//                     "stealth") to decide who sees the ghost where. Pure, no
//                     w.rnd().
//   onSeatIn / onSeatOut / onSeatAway / onSeatBack (w, seat, ev)
//                     net protocol §6.1: w.applySys(seat, ev) runs the hook
//                     of ev.k ("in"/"out"/"away"/"back") in list order; the
//                     first that returns true handles the event. None = the
//                     core's default (in/back: alive, out/away: off the
//                     scene; moving=false either way).
//
// Templates (B0 T10): a plugin's `templates` are {kind, check(w, c) -> why |
// null, make(c) -> params, valid(w, params) -> why | null, gTpl(params) ->
// touch dim value}. valid() vets stored params when a snapshot is restored
// (ownership check, before any write); a template without it is refused. The
// {k:"tpl"} command (ghost-patrol's cmds) finds the template by c.kind via
// w.templateOf (unknown = refused); a kind added twice throws ("template twice").
// kindAt/energReserved are not in spec §11's list: they are the two places
// the old core read towers outside the take/reset/win/hash (spawnEnerg and the
// enterCell kind), kept generic so the core never names a plugin.
// Layers (net §6.3): a plugin layer needs `checksum(w)` (folded into
// w.wireHash) or an explicit `checksum: null` (kept out of layerSums and the
// wire hash; say why in a comment); anything else throws ("plugin <id>:
// layer <lid> needs checksum (or checksum: null)").
// A layer may carry `modes: [...]`: the world builds it only in those modes
// (towers: conquest only, so classic stays bit-identical). A conquest world
// also builds the layers of "owned" (it turns owned at runtime via own).
// onEnterOwned(w): fired at the end of w.enterOwned (own and owned:true).
// onTick(w): Siege Task 13, at the start of every play tick (w.tick is the
// tick being stepped), before the energizer schedule and the input; pure,
// no w.rnd() draw. A plugin keeps its timers in its layer.
// noFright(w): Siege Task 15 (spec §7.1), every substep where the core sets
// the world-wide fright w.frt (any alive hero on pow): any true = no fright
// this substep (w.frt stays false). Siege: true in owned, where the table
// decides per hero instead. Pure, no w.rnd() draw.
// onHeroDie(w, h): Siege Task 16, in killCheck for each hero the table killed
// (a ghost or a powered hero; h.alive already false), in victim order,
// before the end check. Pure, no w.rnd() draw. Siege: a dead attacker's
// counter goes to 0 and its flags to -1.
// ghostOrder(w, g) -> cellKey | -1 | -2 | null: ambush-pincer Task 1, the
// controller's order inbox. Asked in owned mode for every ghost that is not
// eaten, before the template (src/config/decisions/ghost-control.json gives
// the order of the sources). The first non-null answer wins: a cell key =
// steer there; -1 = stay this tick (as ghostTarget's -1); -2 = roam (the
// random-walk step, the template is skipped); null = no order. An ordered
// ghost has the normal speed (the hunt and rush states need "!ordered"). Pure,
// no state change, no w.rnd() draw: the core may ask it twice per decision.
// onTplSet(w, ghost): fired by w.tplSet after the owner's template for that
// ghost changed (set or cleared). Not on a snapshot restore.
// Mods (ghost modifiers Task 1): a plugin's `mods` is a list of modifier names
// (ghost-mods: ["stealth","rush"]); all of them, in list order, form the frozen
// bundle.mods. w.templateValid refuses a restored template entry whose own
// `mod` key is not one of them ("bad mod"). A name twice throws ("mod twice").
// Machine tables (state machine Task 5): a plugin's `tables` is
// {layerName: {...}} — rows it adds to the machine's layers (e.g. ghost-hunt:
// states.hunt and speed.hunt; siege and towers: interaction rows); `methods` {name: fn(acc, env, ...args)} and
// `checks` {name: fn(world, obj) -> bool} are what those rows name. They are
// collected, base first and then in list order, into the frozen
// bundle.machine = {sources: [{id, layers}], methods, checks}; sim.js builds
// one machine per world from it with the world's numbers. loadPlugins loads
// the tables once with the default numbers, so a leaf given twice, a
// condition naming a state or check nobody provides (ghost-hunt's "!rush"
// without ghost-mods) or an unknown method is an error at load, named with
// the contributors. (`layers` stays the net snapshot layers above.)
// `view` is adapter-side: the core never imports it.
import { fnv1a } from "./hash.js";
import { compileTable } from "./rules/table.js";
import { createActions, bindActions, createGuards } from "./rules/actions.js";
import { BASE_TABLES } from "../config/layers/index.js";
import { createMethods, registerBaseMethods } from "./machine/methods.js";
import { createChecks, registerBaseChecks } from "./machine/states.js";
import { createMachine } from "./machine/machine.js";

const BASE_ID = "base";
// The old when/then table (rules/table.js) has no base rows since state
// machine Task 6: what a collision or a cell entry does is the machine's
// interaction layer (src/config/layers/interaction.json, the plugins'
// `tables`). Its key dims stay for the plugins that still declare dims and
// empty rules; Task 16 removes the table.
const BASE_DIMS = ["event", "a", "b"];

const HOOKS = ["onCreate", "onReset", "winCheck", "legacyHash", "kindAt", "energReserved",
               "onOwned", "ghostTarget", "ghostTags", "onSeatIn", "onSeatOut", "onSeatAway", "onSeatBack",
               "onEnterOwned", "onTick", "noFright", "onHeroDie", "ghostOrder", "onTplSet"];

function loadPlugins(list){
  const ids = [], seen = new Set();
  const dims = [...BASE_DIMS], layers = [], kinds = [], rows = [];
  const templates = [];
  const mods = [];
  const cmds = Object.create(null);
  const hooks = Object.fromEntries(HOOKS.map(h => [h, []]));
  const actions = createActions();
  const guards = createGuards();
  const sources = [{ id: BASE_ID, layers: BASE_TABLES }];
  const methods = createMethods();
  registerBaseMethods(methods);
  const checks = createChecks();
  registerBaseChecks(checks);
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
    for (const l of (p.layers || [])){
      // net §6.3: a plugin layer is folded into w.wireHash by its checksum;
      // one that must stay out says so with `checksum: null`
      if (l.checksum !== null && typeof l.checksum !== "function")
        throw new Error("plugin " + p.id + ": layer " + l.id + " needs checksum (or checksum: null)");
      layers.push(l);
    }
    rows.push(...(p.rules || []));
    for (const t of (p.templates || [])){
      if (templates.some(q => q.kind === t.kind))
        throw new Error("plugin " + p.id + ": template twice: " + t.kind);
      templates.push(t);
    }
    for (const m of (p.mods || [])){
      if (mods.indexOf(m) >= 0) throw new Error("plugin " + p.id + ": mod twice: " + m);
      mods.push(m);
    }
    for (const [name, fn] of Object.entries(p.actions || {})) actions.register(name, fn);
    for (const [name, fn] of Object.entries(p.guards || {})) guards.register(name, fn);
    for (const [k, d] of Object.entries(p.cmds || {})){
      if (Object.hasOwn(cmds, k)) throw new Error("plugin " + p.id + ": cmd twice: " + k);
      if (!d || typeof d.check !== "function" || typeof d.apply !== "function")
        throw new Error("plugin " + p.id + ": cmd " + k + " needs check and apply");
      cmds[k] = Object.freeze({ check: d.check, apply: d.apply });
    }
    if (p.tables) sources.push({ id: p.id, layers: p.tables });
    for (const [name, fn] of Object.entries(p.methods || {})) methods.register(name, fn);
    for (const [name, fn] of Object.entries(p.checks || {})) checks.register(name, fn);
    for (const [name, fn] of Object.entries(p.hooks || {})){
      if (!hooks[name]) throw new Error("plugin " + p.id + ": unknown hook " + name);
      hooks[name].push(fn);
    }
  }
  const table = bindActions(compileTable(rows, dims, guards), actions);
  for (const h of HOOKS) Object.freeze(hooks[h]);
  const machine = Object.freeze({ sources: Object.freeze(sources), methods, checks });
  try { createMachine(machine); }
  catch (e) { throw new Error("machine (" + sources.map(s => s.id).join(", ") + "): " + e.message); }
  return Object.freeze({
    dims: Object.freeze(dims), layers: Object.freeze(layers), kinds: Object.freeze(kinds),
    rows: Object.freeze(rows), actions, guards, templates: Object.freeze(templates),
    mods: Object.freeze(mods),
    hooks: Object.freeze(hooks), cmds: Object.freeze(cmds), ids: Object.freeze(ids), table,
    machine,
  });
}

// the session's rules identity: the table hash, the plugin list/versions and
// the sorted command keys
function sessionHash(bundle){
  return fnv1a(bundle.table.hash + "|" + bundle.ids.join(",") + "|" +
               Object.keys(bundle.cmds).sort().join(","));
}

export { loadPlugins, sessionHash, HOOKS };
