// effects — world tempo ct (ms per cell) and the fright/scatter flags.
// frt/sct are recomputed every substep from hero pow and the attempt tick
// (the timers themselves are h.pow and w.tick); they travel anyway, so a
// restored world is equal before its first substep too.
import { sumOf } from "../hash.js";

const id = "effects", kind = "LIVE", deps = ["actors"];
const fields = ["ct", "frt", "sct"];

function init(w, opts){
  w.layerState.effects = { ct: opts.ct, frt: false, sct: false };
}
function serialize(w){
  const e = w.layerState.effects;
  return { ct: e.ct, frt: !!e.frt, sct: !!e.sct };
}
function restore(w, json){
  const e = w.layerState.effects;
  e.ct = json.ct; e.frt = json.frt; e.sct = json.sct;
}
function checksum(w){ return sumOf(serialize(w)); }

export { id, kind, deps, fields, init, serialize, restore, checksum };
