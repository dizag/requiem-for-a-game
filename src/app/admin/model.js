// src/app/admin/model.js — admin page Task 5: what the numbers and relay
// sections show, as plain data. Pure: no DOM, no socket, no time.
//
// numberGroups(config, numbers): one group per first segment of an entry's
// config path (`at`), in config.json key order (base has no entries, so no
// group); inside a group the rows follow the config's key order (two
// entries on one path keep the table's order). `value` is the owner's
// value at the path (config.json units: %, cells, seconds…); `def`, `unit`,
// `min`, `max` are the internal value and its bounds (numbers.js units).
//
// `ownerUnit` is the unit of `value` (from the entry's converter: a
// percentage of the base speed, of a cell, seconds…; a plain entry's value
// is already in the internal unit).
//
// owner 2026-12-13: with `game` (the relay's GameTune info: on, editable,
// saved) a row also has `editable` (a box to type in), `saved` (the owner's
// value the admin saved, or null) and `mark` (the text key under the box:
// saved / read outside the maze, "" = none). gameEdit / gameReset turn the
// boxes into the relay's edit.
//
// relayRows(relay): the relay's live numbers ({t:"admin", ok:true, relay})
// as rows; key = the text key of the label.

import { t } from "../../lang/index.js";

// an entry's converter (numbers.js CONV) -> the unit of its config value
const OWNER_UNIT = {
  speedPct:  () => t("admin.unit.speedPct"),
  pctMil:    () => t("admin.unit.pct"),
  cellPct:   () => t("admin.unit.cellPct"),
  cellsMc:   () => t("admin.unit.cells"),
  cells:     () => t("admin.unit.cells"),
  secTicks:  () => t("admin.unit.sec"),
  secMs:     () => t("admin.unit.sec"),
  plain:     (e) => e.unit,
};
const ownerUnit = (e) => (Object.hasOwn(OWNER_UNIT, e.conv) ? OWNER_UNIT[e.conv] : OWNER_UNIT.plain)(e);

const own = Object.prototype.hasOwnProperty;
const isNode = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function leafPaths(o, pre = ""){
  return Object.keys(o).flatMap((k) =>
    isNode(o[k]) ? leafPaths(o[k], pre + k + ".") : [pre + k]);
}

function valueAt(o, at){
  let n = o;
  for (const k of at.split(".")){
    if (!isNode(n) || !own.call(n, k)) return undefined;
    n = n[k];
  }
  return n;
}

/**
 * @param {Object} config  config.json as loaded
 * @param {Object<string,{at:string,conv:string,unit:string,note:string,min:number,max:number,def:number}>} numbers
 * @returns {{group:string, rows:{name:string,path:string,value:number,ownerUnit:string,def:number,unit:string,note:string,min:number,max:number}[]}[]}
 */
const GAME0 = Object.freeze({ on: false, editable: [], saved: {} });
// the key under a row's box: read outside the maze, saved, or none
const markOf = (inMaze, saved) => (!inMaze ? "admin.numbers.outside" : (saved === null ? "" : "admin.numbers.savedMark"));
function numberGroups(config, numbers, game = GAME0){
  const inMaze = new Set(game.editable || []);
  const savedOf = (name) => (own.call(game.saved || {}, name) ? game.saved[name] : null);
  const rank = new Map(leafPaths(config).map((p, i) => [p, i]));
  const rankOf = (p) => rank.has(p) ? rank.get(p) : Infinity;
  const rows = Object.entries(numbers)
    .map(([name, e]) => ({ name, path: e.at, value: valueAt(config, e.at), ownerUnit: ownerUnit(e), def: e.def,
                           unit: e.unit, note: e.note, min: e.min, max: e.max,
                           editable: !!game.on && inMaze.has(name), saved: savedOf(name),
                           mark: markOf(inMaze.has(name), savedOf(name)) }))
    .sort((a, b) => rankOf(a.path) - rankOf(b.path));
  const groups = new Map(Object.keys(config).map((g) => [g, []]));
  for (const r of rows){
    const g = r.path.split(".")[0];
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  return Array.from(groups, ([group, rs]) => ({ group, rows: rs })).filter((g) => g.rows.length);
}

// the relay's numbers, in the order the page lists them, with their unit
// (RELAY_UNIT: its text, like the game numbers' OWNER_UNIT)
const RELAY_UNIT = {
  ms: () => t("admin.unit.ms"),
};
const RELAY = [
  ["attackCoolMs", "ms"], ["resumeMs", "ms"], ["awayMs", "ms"], ["lagCut", "ms"], ["xcHoldMs", "ms"],
];
const relayUnit = (u) => RELAY_UNIT[u]();

/**
 * @param {{attackCoolMs:number, resumeMs:number, awayMs:number, lagCut:number, xcHoldMs:number}} relay
 * @returns {{key:string, value:number, unit:string}[]}
 */
function relayRows(relay, tune = { on: false, bounds: {}, saved: {} }){
  return RELAY.map(([f, u]) => ({ key: "admin.relay." + f, field: f, value: relay[f], unit: relayUnit(u),
    on: !!tune.on && Object.hasOwn(tune.bounds, f), bounds: tune.bounds[f] || null,
    saved: Object.hasOwn(tune.saved, f) }));
}

/* owner 2026-12-13: the typed boxes -> {nums} | {bad: row}. boxes =
   [{field, text}], rows = relayRows; an empty box is no change, a box that is
   not a whole number in its bounds is the row that is bad */
function numsEdit(boxes, rows){
  const nums = {};
  for (const { field, text } of boxes){
    if (String(text).trim() === "") continue;
    const r = rows.find((x) => x.field === field);
    const v = Number(text);
    if (!r || !r.bounds || !Number.isInteger(v) || v < r.bounds[0] || v > r.bounds[1]) return { bad: r || { field } };
    nums[field] = v;
  }
  return { nums };
}
/* owner 2026-12-13: the game numbers' boxes -> {nums} | {bad: row}. boxes =
   [{name, text}], rows = the numberGroups rows; a box left as it was is no
   change, a box emptied drops its saved value (null), a box that is not a
   number >= 0 is the row that is bad (the relay checks the range) */
function gameEdit(boxes, rows){
  const byName = new Map(rows.map((r) => [r.name, r]));
  const nums = {};
  for (const { name, text } of boxes){
    const r = byName.get(name);
    if (!r || !r.editable) continue;
    const s = String(text).trim(), was = r.saved === null ? "" : String(r.saved);
    if (s === was) continue;
    if (s === ""){ nums[name] = null; continue; }
    const v = Number(s);
    if (!Number.isFinite(v) || v < 0) return { bad: r };
    nums[name] = v;
  }
  return { nums };
}
// every saved game number dropped (null each): the defaults again
const gameReset = (game) => Object.fromEntries(Object.keys((game && game.saved) || {}).map((k) => [k, null]));

// every relay number back to its env / default (null each)
const numsReset = (rows) => Object.fromEntries(rows.filter((r) => r.on).map((r) => [r.field, null]));

// ---- Task 7: the rooms list and watching one room ----
// The controller's watch state: view "list" (the rooms table only) or
// "watch" (one room on the canvas: its code and map); note = the text key
// of why the last watch ended ("" = none).
const WATCH0 = Object.freeze({ view: "list", code: "", map: "", note: "" });

/**
 * What a click on a rooms-list row does: watch the room on its map, or
 * nothing (a row the relay calls unwatchable, or the room already watched).
 * @param {{view:string, code:string}} state
 * @param {{code:string, map:string, watchable:boolean}} row  an adminRow
 * @returns {{action:"watch"|"none", map:string}}
 */
function pickRoom(state, row){
  if (!row) return { action: "none", map: "" };
  const map = String(row.map || "");
  const already = state.view === "watch" && state.code === row.code;
  return { action: row.watchable === true && !already ? "watch" : "none", map };
}

// a refusal key the net reports (status().refused) -> the note's key; a
// watch that ended with no refusal is a room that is gone
const REFUSED_NOTE = {
  "": "admin.roomGone",
  "refused.rules": "admin.refused.rules",
  "refused.admin": "admin.refused.admin",
  "refused.noMap": "admin.refused.noMap",
  "refused.archive": "admin.refused.archive",
  "admin.why.off": "admin.refused.login",
  "admin.why.bad": "admin.refused.login",
  "admin.why.wait": "admin.refused.login",
  "admin.why.busy": "admin.refused.login",
};
const endNote = (status) => {
  const key = String((status && status.refused) || "");
  return Object.hasOwn(REFUSED_NOTE, key) ? REFUSED_NOTE[key] : "admin.refused.other";
};

// the controller's transitions: pick (a row clicked), gone (the watch net
// died: closed or refused; event.status = its status()), fail (this page
// could not watch: event.note = the key, event.params = its values), stop (logout / stop watching)
const WATCH_STEP = {
  pick(s, e){
    const p = pickRoom(s, e.row);
    return p.action === "watch" ? { view: "watch", code: e.row.code, map: p.map, note: "" } : s;
  },
  gone: (s, e) => ({ ...WATCH0, note: endNote(e.status) }),
  fail: (s, e) => ({ ...WATCH0, note: String(e.note || "admin.refused.other"), ...(e.params ? { params: e.params } : {}) }),
  stop: () => WATCH0,
};
/**
 * @param {{view:string, code:string, map:string, note:string}} state
 * @param {{k:"pick"|"gone"|"fail"|"stop", row?:Object, status?:Object, note?:string}} ev
 */
function watchStep(state, ev){
  return ev && Object.hasOwn(WATCH_STEP, ev.k) ? WATCH_STEP[ev.k](state, ev) : state;
}

// one rooms-list row as the table shows it (texts), from an adminRow and
// the watch state. An asleep room has no live seat: its players cell says
// so instead of a bare 0.
const PLAYERS = {
  asleep: () => t("admin.rooms.playersAsleep"),
  running: (r) => t("admin.rooms.playersOf", { n: r.players, N: r.N }),
};
const known = (table, k) => Object.hasOwn(table, k);
// the relay's words (adminRows kind / why) -> their lang keys; a word this
// page does not know shows as it came. The state: running, asleep, and any
// other (relay-admin.cjs STATES' last row, a room not started) = notStarted
const KIND_KEY = { room: "admin.rooms.kind.room", maze: "admin.rooms.kind.maze", owned: "admin.rooms.kind.owned" };
const STATE_KEY = { running: "admin.rooms.state.running", asleep: "admin.rooms.state.asleep" };
// the game mode (adminRow mode): a conquest room, else classic
const MODE_KEY = { conquest: "admin.rooms.mode.conquest" };
const WHY_KEY = { oldPage: "admin.why.oldPage", testRules: "admin.why.testRules",
                  notStarted: "admin.why.notStarted" };
const word = (table, k) => (known(table, k) ? t(table[k]) : String(k || ""));
/**
 * @param {{code:string, map:string, kind:string, players:number, N:number, state:string,
 *          watchable:boolean, why?:string, owner?:string}} r  an adminRow
 * @param {{view:string, code:string}} state
 * @returns {{code:string, map:string, kind:string, mode:string, players:string, state:string, note:string,
 *            watchable:boolean, watching:boolean}}
 */
function roomRow(r, state){
  const watching = state.view === "watch" && state.code === r.code;
  const NOTE = {
    true: () => t(watching ? "admin.rooms.watching" : "admin.rooms.canWatch"),
    false: () => word(WHY_KEY, r.why || "notStarted"),
  };
  return {
    code: r.code,
    map: r.map || t("admin.rooms.mapDefault"),
    kind: word(KIND_KEY, r.kind) + (r.owner ? " · " + t("admin.rooms.owner", { owner: r.owner }) : ""),
    mode: t(known(MODE_KEY, r.mode) ? MODE_KEY[r.mode] : "admin.rooms.mode.classic"),
    players: (known(PLAYERS, r.state) ? PLAYERS[r.state] : PLAYERS.running)(r),
    state: t(known(STATE_KEY, r.state) ? STATE_KEY[r.state] : "admin.rooms.state.notStarted"),
    note: NOTE[r.watchable === true](),
    watchable: r.watchable === true,
    watching,
  };
}

export { numberGroups, relayRows, numsEdit, numsReset, gameEdit, gameReset, WATCH0, pickRoom, watchStep, roomRow };
