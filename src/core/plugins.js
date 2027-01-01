// plugins.js — the plugin loader (spec §11, B0 Task 7).
// A plugin: {id, version, layers, kinds, templates, mods, hooks, cmds,
// tables, methods, checks, view}. loadPlugins(list) merges a list, in its
// fixed order, with the base game into one frozen bundle:
//   {layers, kinds, templates, mods:["stealth",...], hooks:{name:[fn...]},
//    cmds:{k:{check, apply}}, ids:["towers@1",...], machine}
// machine = the machine tables, methods and checks (see "Machine tables"
// below). A bundle is built per call, so every world owns its own machine:
// nothing a world's plugins add can reach another world.
// State machine Task 16: the old when/then table (rules/, its actions and
// guards) and the old decision helper are gone; a plugin that still carries
// one of the old keys rules, dims, actions or guards throws ("plugin <id>:
// key "<k>" removed (state machine)"), so a stale plugin is never loaded
// half-read. Every decision is a row of a machine layer
// (src/config/layers/ and the plugins' `tables`).
// Throws: an old key (above), the same plugin id twice ("plugin twice: <id>"), a kind added
// twice, or an unknown hook name (a deciding hook is no hook: test-b0/
// boundary.test.mjs keeps the list).
// Commands (net protocol §6.2): a plugin's `cmds` is {k: {check(w, seat, c)
// -> boolean, apply(w, seat, c)}}. All plugins' cmds merge into the frozen
// bundle.cmds, which w.applyCmd(seat, c) dispatches on c.k; the rights
// (owner seat etc.) live in check. A key twice throws ("plugin <id>: cmd
// twice: <k>") unless both entries say `shared: true` (artifacts Task 9:
// kit / give, each plugin reads its own fields): then they merge, every
// check must allow it and the applies run in plugin order. An entry
// without both functions throws too.
//
// Hooks (each name -> fns in list order; how the core combines them). Only
// life and data hooks, none decides:
//   onCreate(w)       conquest/classic world built, before dots0 is taken
//   onReset(w)        conquest attempt reset (where the old tower reset was)
//   legacyHash(w)     the value cqSnap prints after "|Q" (none = 0; several
//                     are joined by ":" — only towers has one today)
//   onOwned(w)        B0 T9: createWorld({owned:true}) puts the plugin's
//                     state into its after-win shape (towers: all taken),
//                     at the end of creation; no w.rnd() draw allowed
// A ghost's tags (ghost modifiers T3; the hook ghostTags until state
// machine Task 16) are rows of the layer ghostTemplate at ghost.tags, keyed
// by the plugin's own states (ghost-mods: modTagged): each row's method adds
// its tags to the list. w.ghostTags(g) (owned, templated ghost only) is that
// list without repeats, in plugin order; src/core/visibility.js reads the
// tags (e.g. "stealth") to decide who sees the ghost where.
//
// Templates (B0 T10): a plugin's `templates` are {kind, check(w, c) -> why |
// null, make(c) -> params, valid(w, params) -> why | null, gTpl(params) ->
// the interaction layer's tpl key}. valid() vets stored params when a snapshot is restored
// (ownership check, before any write); a template without it is refused. The
// {k:"tpl"} command (ghost-patrol's cmds) finds the template by c.kind via
// w.templateOf (unknown = refused); a kind added twice throws ("template twice").
// The old hooks kindAt / energReserved (state machine Task 10) are rows of
// the machine's spawn layer: cell.kind (a claimed cell's kind: it fires its
// enterCell on every pass and gets no random energizer) and world.reserved
// (energizers kept in w.energ outside the random cap, summed), each under a
// state of the plugin's own (towers: towerCell, towersStand). The old hook
// winCheck (state machine Task 11) is the goals layer's world.pending: a
// plugin's open goals, summed (towers: its untaken towers); conquest is won
// when every dot is gone and none is pending. The old hooks onSeatIn /
// onSeatOut / onSeatAway / onSeatBack (state machine Task 12) are rows of
// the machine's seats layer: a plugin's state takes a seat event with a
// hero[kind] row (what it does; while its state holds the core's row
// seatFree does not apply), kind in|out|away|back (siege: siegeIn,
// siegeOut, siegeAway, siegeBack).
// Layers (net §6.3): a plugin layer needs `checksum(w)` (folded into
// w.wireHash) or an explicit `checksum: null` (kept out of layerSums and the
// wire hash; say why in a comment); anything else throws ("plugin <id>:
// layer <lid> needs checksum (or checksum: null)").
// A layer may carry `modes: [...]`: the world builds it only in those modes
// (towers: conquest only, so classic stays bit-identical). A conquest world
// also builds the layers of "owned" (it turns owned at runtime via own).
// onEnterOwned(w): fired at the end of w.enterOwned (own and owned:true).
// A plugin's per-tick timers (Siege Task 13; were the hook onTick until
// state machine Task 9) are rows of the machine's timers layer under
// world.tick, keyed by the plugin's own states: they run at the start of
// every play tick (w.tick is the tick being stepped), before the energizer
// schedule and the input, in plugin order; pure, no w.rnd() draw. A plugin
// keeps its timers in its layer.
// The world-wide fright held off (Siege Task 15, spec §7.1; the hook noFright
// until state machine Task 16) is a row of the timers layer at world.hold
// under a plugin's own state (siege: siegeCalm, in owned, where the table
// decides per hero instead): the check frightHeld (machine/timers.js) is
// true when any such row holds, and the state panicOn wants it false.
// onHeroDie(w, h): Siege Task 16, in w.killHeroes for each hero that really
// died (a ghost, a powered hero, a bomb; h.alive already false), in victim
// order, before the end check. Pure; it runs on every peer in the same
// order, so a w.rnd() draw is lockstep-safe (artifacts T8: scatterPack
// shuffles the dropped piles). Siege: a dead attacker's counter goes to 0
// and its flags to -1.
// onEnd(w): artifacts Task 9, at the end of a play tick that left "play"
// (the run won / over / a conquest attempt cooling), once, in plugin order;
// pure, after every death and end check of that tick. Artifacts: the packs
// the tick changed are told before the world stops.
// upgradeSnap(d, w) -> d: artifacts Task 10 (spec §6.11), a data hook run
// by w.restore on the parsed snapshot after its seed check and before its
// format (SNAP_V) check, in plugin order, each on the last one's result.
// Pure: it returns a snapshot (the same object when it has nothing to do)
// and never changes its input or w. Artifacts: a SNAP_V 2 snap's bombs
// layer becomes the artifacts layer (plugins/artifacts/upgrade.js).
// A ghost's order and template (state machine Task 8) are no hooks: a
// plugin adds rows to the layers ghostOrder (the order: a cell key, -1 = stay,
// -2 = roam) and ghostTemplate (the template's aim and target), keyed by its
// own states; the core's ghostBehavior layer reads them (machine/ghost-aim.js).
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
// Hunts: a plugin whose state leads a ghost (obeying, templated) says through
// `hunts` {state: fn(w, g) -> bool} whether that is after a hero; only the
// View asks (src/core/hunts.js). Read from the plugin itself, in no hash.
// `view` is adapter-side: the core never imports it.
import { fnv1a, canon } from "./hash.js";
import { DEFAULTS } from "../config/numbers.js";
import { BASE_TABLES } from "../config/layers/index.js";
import { createMethods, registerBaseMethods } from "./machine/methods.js";
import { createChecks, registerBaseChecks } from "./machine/states.js";
import { createMachine } from "./machine/machine.js";

const BASE_ID = "base";
// the keys of the old when/then table (state machine Task 16): refused
const REMOVED = Object.freeze(["rules", "actions", "guards", "dims"]);
function refuseRemoved(p){
  const k = REMOVED.find(r => Object.hasOwn(p, r));
  if (k !== undefined) throw new Error("plugin " + p.id + ': key "' + k + '" removed (state machine)');
}

// Life and data hooks only: none decides (spec „Решаващите куки изчезват“).
const HOOKS = ["onCreate", "onReset", "legacyHash",
               "onOwned", "onEnterOwned", "onTplSet", "onHeroDie", "onEnd", "upgradeSnap"];

// one command entry; `shared` (artifacts Task 9) lets a later plugin's
// shared entry of the same key join it (mergeCmd)
const cmdEntry = (d) => Object.freeze({ check: d.check, apply: d.apply, shared: d.shared === true });
// two shared entries: every check must allow it, the applies run in order
const mergeCmd = (a, b) => Object.freeze({
  check: (w, seat, c) => a.check(w, seat, c) && b.check(w, seat, c),
  apply: (w, seat, c) => { a.apply(w, seat, c); b.apply(w, seat, c); },
  shared: true,
});

function loadPlugins(list){
  const ids = [], seen = new Set();
  const layers = [], kinds = [];
  const templates = [];
  const mods = [];
  const cmds = Object.create(null);
  const hooks = Object.fromEntries(HOOKS.map(h => [h, []]));
  const sources = [{ id: BASE_ID, layers: BASE_TABLES }];
  const methods = createMethods();
  registerBaseMethods(methods);
  const checks = createChecks();
  registerBaseChecks(checks);
  for (const p of list){
    refuseRemoved(p);
    if (seen.has(p.id)) throw new Error("plugin twice: " + p.id);
    seen.add(p.id);
    ids.push(p.id + "@" + p.version);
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
    for (const t of (p.templates || [])){
      if (templates.some(q => q.kind === t.kind))
        throw new Error("plugin " + p.id + ": template twice: " + t.kind);
      templates.push(t);
    }
    for (const m of (p.mods || [])){
      if (mods.indexOf(m) >= 0) throw new Error("plugin " + p.id + ": mod twice: " + m);
      mods.push(m);
    }
    for (const [k, d] of Object.entries(p.cmds || {})){
      if (Object.hasOwn(cmds, k) && !(cmds[k].shared && d && d.shared === true))
        throw new Error("plugin " + p.id + ": cmd twice: " + k);
      if (!d || typeof d.check !== "function" || typeof d.apply !== "function")
        throw new Error("plugin " + p.id + ": cmd " + k + " needs check and apply");
      cmds[k] = Object.hasOwn(cmds, k) ? mergeCmd(cmds[k], d) : cmdEntry(d);
    }
    if (p.tables) sources.push({ id: p.id, layers: p.tables });
    for (const [name, fn] of Object.entries(p.methods || {})) methods.register(name, fn);
    for (const [name, fn] of Object.entries(p.checks || {})) checks.register(name, fn);
    for (const [name, fn] of Object.entries(p.hooks || {})){
      if (!hooks[name]) throw new Error("plugin " + p.id + ": unknown hook " + name);
      hooks[name].push(fn);
    }
  }
  for (const h of HOOKS) Object.freeze(hooks[h]);
  const machine = Object.freeze({ sources: Object.freeze(sources), methods, checks });
  try { createMachine(machine); }
  catch (e) { throw new Error("machine (" + sources.map(s => s.id).join(", ") + "): " + e.message); }
  return Object.freeze({
    layers: Object.freeze(layers), kinds: Object.freeze(kinds),
    templates: Object.freeze(templates), mods: Object.freeze(mods),
    hooks: Object.freeze(hooks), cmds: Object.freeze(cmds), ids: Object.freeze(ids),
    machine,
  });
}

// The session's rules identity (state machine Task 17): the machine tables'
// hash (every layer of the base and the plugins, machine.js hash), the
// numbers' hash (canonical JSON, so their key order does not count), the
// plugin list/versions and the sorted command keys. `numbers` are the
// world's flat numbers; the page (src/app/main.js) and the relay
// (net-server.js rulesHexOf) both pass DEFAULTS, the numbers of config.json
// that every room starts from. A room's worldOpts.numbers overrides travel
// with worldOpts to every player and are checked there, not here: the rules
// id is fixed before a room exists. Task 17 drops the old empty rules hash
// (LEGACY_RULES = fnv1a(canon([]))) kept by Task 16: it only held the id at
// its old value, and this hash changes it on purpose.
function sessionHash(bundle, numbers = DEFAULTS){
  return fnv1a(createMachine(bundle.machine, numbers).hash + "|" + fnv1a(canon(numbers)) + "|" +
               bundle.ids.join(",") + "|" + Object.keys(bundle.cmds).sort().join(","));
}

export { loadPlugins, sessionHash, HOOKS };
