// pickups — dots, energizers (key = x*1000+y) and the start dot count.
// Set insertion order is state: tickHash walks w.dots in that order, so it
// travels as an array and is rebuilt in the same order.
import { sumOf } from "../hash.js";

const id = "pickups", kind = "LIVE", deps = ["terrain"];
const fields = ["dots", "energ", "dots0"];

function init(w){
  w.layerState.pickups = { dots: new Set(), energ: new Set(), dots0: 0 };
}
function serialize(w){
  const p = w.layerState.pickups;
  return { dots: [...p.dots], en: [...p.energ], d0: p.dots0 };
}
function restore(w, json){
  const p = w.layerState.pickups;
  p.dots = new Set(json.dots); p.energ = new Set(json.en); p.dots0 = json.d0;
}
function checksum(w){ return sumOf(serialize(w)); }

export { id, kind, deps, fields, init, serialize, restore, checksum };
