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
function numberGroups(config, numbers){
  const rank = new Map(leafPaths(config).map((p, i) => [p, i]));
  const rankOf = (p) => rank.has(p) ? rank.get(p) : Infinity;
  const rows = Object.entries(numbers)
    .map(([name, e]) => ({ name, path: e.at, value: valueAt(config, e.at), ownerUnit: ownerUnit(e), def: e.def,
                           unit: e.unit, note: e.note, min: e.min, max: e.max }))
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
const RELAY = [
  ["attackCoolMs", "ms"], ["resumeMs", "ms"], ["awayMs", "ms"], ["lagCut", "ms"], ["xcHoldMs", "ms"],
];

/**
 * @param {{attackCoolMs:number, resumeMs:number, awayMs:number, lagCut:number, xcHoldMs:number}} relay
 * @returns {{key:string, value:number, unit:string}[]}
 */
function relayRows(relay){
  return RELAY.map(([f, unit]) => ({ key: "admin.relay." + f, value: relay[f], unit }));
}

export { numberGroups, relayRows };
