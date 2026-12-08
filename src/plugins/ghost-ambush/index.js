// ghost-ambush — AMBUSH (ambush-pincer Task 4): a visible commander. In an
// owned maze the owner gives a ghost the template kind "ghost.ambush"
// through ghost-patrol's {k:"tpl"} command: {k:"tpl", ghost,
// kind:"ghost.ambush", home:[x,y]} (why "bad home": not an integer pair
// inside the maze, not open, or not in w.reach). Stored entry
// {kind, home, restUntil}: restUntil = -1 at make; the ghost cannot set off
// an ambush while w.tick < restUntil.
// Home (the layer ghostTemplate, asked only when the ghost has no order;
// states homeEdge / homeFar in ./tables.json, logic in ./rules.js): within
// GHOST_ROAM BFS steps of home -> null (the core's random walk); one step
// past that ring -> straight back in; farther -> the home cell. It never
// stands still and is never hidden.
// Each tick (the timers layer's row world.tick under the state ambushClock,
// owned only; state machine Task 9, was the hook onTick; ghost-orders'
// ordersPrune runs first, as STD_PLUGINS orders them: plugin rows merge in
// that order), the layers ambushEvent and ambushTrigger in
// ./tables.json (state machine Task 8), logic in ./rules.js:
//   1. every live "ambush" / "flee" event (ascending id): the hero dead or no
//      members left -> end (ghost-orders never ends an event: the sender
//      does, so every end is seen here); ambush + hero powered -> end and the same members
//      flee from it (a "flee" event); flee + hero no longer powered -> end;
//      the hero farther than AMBUSH_ESCAPE from every member -> end. Every end
//      starts the commander's rest (restUntil = w.tick + AMBUSH_REST).
//   2. every AMBUSH ghost (ascending index) that is not eaten, with an
//      intruder (nearestIntruder) within AMBUSH_RANGE; its current event
//      kind (its order's event or a live event it leads) decides what may
//      take it — flee beats ambush (owner ruling 2026-11-18): powered
//      intruder, the ghost free or in an ambush (resting or not) -> a
//      "flee" event for the joiners and the rest starts (ghosts mid-ambush
//      switch to flee; the emptied ambush ends next tick by evEmpty), or it
//      joins the live flee on that hero; unpowered, the ghost free -> it
//      joins the live ambush on that hero, waits while an ambush on another
//      hero runs, else (not resting, the nearest such ghost to the hero,
//      ties by index) an "ambush" event: the joiners (every
//      non-eaten ghost, however far, plus the commander) get the
//      pincer's orders (./pincer.js: the commander chases, the others hold
//      FRONT, BACK, the other exits — the layer pincer —, any left over chase).
//      Every living ghost joins the commander's event, so another AMBUSH
//      ghost starts no second event of that kind (see ./rules.js).
// The owner's template (patrol, route ...) is never overwritten: the event's
// order rides beside it in ghost-orders' slot, and the template rules again
// when the event lets the ghost go (see ./rules.js).
// Events and orders live in ghost-orders' layer (used only through its API);
// the commander's only state, restUntil, rides in its entry. No w.rnd() draw.
// The one layer is the bait radar's (below): it is in every world's wireHash,
// so a world with no AMBUSH ghost no longer hashes as before ghost command.
// The bait radar (./radar.js, layer radar {restUntil}; kind "bait" events,
// ended in ./rules.js like the ambush): tickRadar runs after the events.
// Touch: dim gTpl "ambush" (the general siege rows decide).
// View: viewData -> the home for the owner's panel (view.js).
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { mergeUnique } from "../../core/machine/util.js";
import { reachableCell } from "../ghost-patrol/index.js";
import { KIND, tickAmbush, CHECKS, METHODS } from "./rules.js";
import { radarLayer, tickRadar } from "./radar.js";
import tables from "./tables.json" with { type: "json" };

const isInt = Number.isInteger;

// the command's own check (shared with valid): the home cell
function check(w, c){
  const h = c.home;
  if (!Array.isArray(h) || h.length !== 2 || !isInt(h[0]) || !isInt(h[1]) ||
      h[0] < 0 || h[0] >= w.COLS || h[1] < 0 || h[1] >= w.ROWS || !reachableCell(w, h[0], h[1]))
    return "bad home";
  return null;
}

// stored params from a snapshot: the home check plus restUntil >= -1
function valid(w, p){
  if (p.kind !== KIND) return "bad kind";
  const why = check(w, p);
  if (why) return why;
  if (!isInt(p.restUntil) || p.restUntil < -1) return "bad restUntil";
  return null;
}

function make(c){
  return { kind: KIND, home: c.home.slice(), restUntil: -1 };
}

// the timers row (./tables.json, state ambushClock: owned)
function ambushTick(acc, { world: w }){
  tickAmbush(w);
  tickRadar(w);
  return acc;
}

// ghost types Task 5: the plugin's entry in the View (src/core/view.js), as
// ghost-patrol's: the ghosts with an ambush template, their home and colour
// index; show = the owner's command panel is open (extras.panelOpen), and
// view.js marks the homes only then. No ambush ghost -> no entry (null).
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (!p || p.kind !== KIND) continue;
    ghosts.push({ ghost: i, ci: i, home: p.home.slice() });   // tpl key = g.ci
  }
  if (!ghosts.length) return null;
  return { show: !!(extras && extras.panelOpen), ghosts };
}

// the page's restore (hook upgradeSnap): a conquest snap of before the radar
// gets {restUntil:-1}; a snap without the orders layer (classic) is left alone
const addRadar = (d) => (d && d.layers && d.layers.orders && !d.layers.radar
  ? { ...d, layers: { ...d.layers, radar: { restUntil: -1 } } } : d);

const template = {
  kind: KIND, check, make, valid,
  gTpl: () => "ambush",
};

export default {
  id: "ghost-ambush", version: 1,
  layers: [radarLayer],
  kinds: [],
  templates: [template],
  hooks: { upgradeSnap: addRadar },
  tables,
  methods: mergeUnique("method", METHODS, { ambushTick }),
  checks: CHECKS,
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};
