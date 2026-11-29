// src/adapters/hud-dom/command-orders.js — what each press of the COMMAND
// (ghost control) panel does, no DOM (spec 2026-11-29-command-panel-design,
// "Behaviour"): there is no APPLY button, so every press returns at once the
// {k:"cmd", c} intents it sends ([] when there is nothing to send).
// State S = {ghost, type, onDetect, mod, region, route, home, range}.
// memo = {ghost: {type, onDetect}} — the last order the panel sent per ghost;
// it covers HUNT (no View entry) and onDetect (not in the View). Every sending press takes it (optional).
import { DEFAULTS } from "../../config/numbers.js";
import { CMD_RANGE_MIN, CMD_RANGE_MAX, applyIntents, modInView, cellAt,
         isWall, addPoint, regionOf } from "./command-panel-rules.js";

const { CMD_RANGE_DEF, GUARD_HALF, PANEL_SYNC } = DEFAULTS;

/** a detect range kept inside CMD_RANGE_MIN..CMD_RANGE_MAX (the plugins
 *  reject any other) */
function clampRange(r){
  return Math.max(CMD_RANGE_MIN, Math.min(CMD_RANGE_MAX, Math.round(+r) || CMD_RANGE_MIN));
}

/** a fresh panel state: no ghost, no type, passive, no modifier, no points */
function newState(){
  return { ghost: -1, type: null, onDetect: "passive", mod: "none",
           region: null, route: [], home: null, range: clampRange(CMD_RANGE_DEF) };
}

/** the points of a state emptied */
function clearPoints(S){ S.region = null; S.route = []; S.home = null; }

// the plugins whose View entry holds an order -> the panel's type and how
// the entry's points fill the order (first one with the ghost wins)
const ORDER_VIEWS = [
  { plugin: "ghost-patrol", type: "guard",  fill: (o, e) => { o.region = e.region.slice(); } },
  { plugin: "ghost-route",  type: "patrol", fill: (o, e) => { o.route = e.route.map(p => [p[0], p[1]]); } },
  { plugin: "ghost-ambush", type: "ambush", fill: (o, e) => { o.home = [e.home[0], e.home[1]]; } },
];

/** ghost g's order as the View shows it -> {type, region, route, home, mod};
 *  type null when no order plugin has the ghost */
function orderInView(view, g){
  const o = { type: null, region: null, route: [], home: null, mod: modInView(view, g) };
  const plugins = (view && view.plugins) || {};
  for (const v of ORDER_VIEWS){
    const d = plugins[v.plugin];
    const e = d && Array.isArray(d.ghosts) ? d.ghosts.find(x => x.ghost === g) : null;
    if (!e) continue;
    o.type = v.type; v.fill(o, e);
    return o;
  }
  return o;
}

/** what the state sends now (applyIntents: tpl, then mod); records in memo
 *  the type and onDetect of a tpl it sends */
function send(S, memo){
  const out = applyIntents(S);
  if (memo && out.some(i => i.c.k === "tpl")) memo[S.ghost] = { type: S.type, onDetect: S.onDetect };
  return out;
}

/** pick ghost g and load its order from the View, else memo[g]'s type;
 *  onDetect from memo[g], else passive */
function pressGhost(S, view, g, memo){
  const o = orderInView(view, g);
  const m = (memo && memo[g]) || null;
  S.ghost = g;
  S.type = o.type || (m && m.type) || null;
  S.onDetect = m && m.onDetect === "aggressive" ? "aggressive" : "passive";
  S.region = o.region; S.route = o.route; S.home = o.home; S.mod = o.mod;
  return [];
}

// the types sent the moment they are pressed (they need no points)
const SEND_ON_PRESS = { hunt: true };

/** set the type, empty the points; HUNT is sent at once */
function pressType(S, type, memo){
  if (S.ghost < 0) return [];
  S.type = type; clearPoints(S);
  return Object.hasOwn(SEND_ON_PRESS, type) ? send(S, memo) : [];
}

// the types whose order carries onDetect
const DETECT_TYPES = { guard: true, patrol: true };

/** set onDetect ("passive" | "aggressive"); re-sends a GUARD / PATROL order */
function pressDetect(S, v, memo){
  if (S.ghost < 0) return [];
  S.onDetect = v === "aggressive" ? "aggressive" : "passive";
  return Object.hasOwn(DETECT_TYPES, S.type) ? send(S, memo) : [];
}

// the modifiers a press toggles (MODS minus none)
const MOD = { stealth: true, rush: true };

/** toggle modifier m: the lit one pressed again is none; re-sends the order */
function pressMod(S, m, memo){
  if (S.ghost < 0 || !Object.hasOwn(MOD, m)) return [];
  S.mod = S.mod === m ? "none" : m;
  return send(S, memo);
}

// a tap on an open cell of the plan, per type; other types ignore it
const TAP = {
  patrol: (S, view, c) => { S.route = addPoint(S.route, c); },
  ambush: (S, view, c) => { S.home = c; },
  guard: (S, view, c) => {
    S.region = regionOf(view, [c[0] - GUARD_HALF, c[1] - GUARD_HALF],
                              [c[0] + GUARD_HALF, c[1] + GUARD_HALF]);
  },
};

/** a tap on the plan's cell: the type's TAP, then the order if complete;
 *  a wall cell adds nothing */
function tapCell(S, view, cell, memo){
  if (S.ghost < 0 || !Object.hasOwn(TAP, S.type)) return [];
  const c = cellAt(view, cell);
  if (isWall(view, c)) return [];
  TAP[S.type](S, view, c);
  return send(S, memo);
}

/** CLEAR: tplClear for the picked ghost, its points emptied */
function pressClear(S, memo){
  if (S.ghost < 0) return [];
  clearPoints(S);
  if (memo) delete memo[S.ghost];
  return [{ k: "cmd", c: { k: "tplClear", ghost: S.ghost } }];
}

/** M3: true when the state's order is complete (it sends a tpl): the
 *  modifiers only take effect then, so the panel dims them before */
function orderReady(S){ return applyIntents(S).length > 0; }

/** M2: the tick from which the View may overwrite a ghost's order after a
 *  send the loop accepted (r: the stamped tick, else the View's own tick) */
function settleTick(r, viewTick){ return (typeof r === "number" ? r : viewTick) + PANEL_SYNC; }

/** review m3: the settle ticks are dropped when the View's tick goes back
 *  (a hydrate or reset to an earlier tick), else a ghost could wait for a
 *  tick the clock no longer reaches. Returns the tick to remember. */
function rewindSettle(settle, lastTick, tick){
  if (typeof tick === "number" && typeof lastTick === "number" && tick < lastTick) settle.clear();
  return typeof tick === "number" ? tick : lastTick;
}

/** halfway through an order: a type lit but not complete, or no type and a
 *  modifier lit (it goes out with the order once that completes) */
const editing = (S) => (S.type ? !orderReady(S) : S.mod !== "none");

/** M2: the picked ghost's order (type, points, mod) re-read from the View,
 *  so a refused order or one changed elsewhere (a second tab, the
 *  commander) shows; onDetect stays (the View has none). Only while nothing
 *  waits for the ghost (waiting), from its settle tick (settleAt, from
 *  settleTick; none = at once) and when the panel is not halfway through
 *  an order (editing). HUNT has no View entry, so a lit HUNT stays; a
 *  ghost with no order loses its type. True when it ran. */
function syncFromView(S, view, waiting, settleAt){
  const settled = !waiting && view && view.tick >= (settleAt ?? -Infinity);
  if (S.ghost < 0 || !settled || editing(S)) return false;
  const o = orderInView(view, S.ghost);
  S.type = o.type || (S.type === "hunt" ? "hunt" : null);
  S.region = o.region; S.route = o.route; S.home = o.home; S.mod = o.mod;
  return true;
}

export { clampRange, newState, orderInView, pressGhost, pressType, pressDetect,
         pressMod, tapCell, pressClear, DETECT_TYPES, orderReady, settleTick, rewindSettle,
         syncFromView };
