// ownership — mode, conquest state cq, conquered flag, owner seat and the
// player's ghost templates (tpl, empty until Task 10).
// NOTE: cq still holds the tower list (cq.towers, hashed as the taken mask
// in cqSnap). Task 7 moves towers into the towers plugin's own layer.
import { sumOf } from "../hash.js";

const id = "ownership", kind = "EVENT", deps = ["terrain"];
const fields = ["mode", "cq", "conquered", "ownerSeat", "tpl"];
const MODES = ["classic", "conquest"];

function init(w, opts){
  w.layerState.ownership = { mode: opts.mode, cq: null, conquered: false,
                             ownerSeat: null, tpl: [] };
}
function serialize(w){
  const o = w.layerState.ownership;
  return { mo: o.mode, cq: o.cq === null ? null : JSON.parse(JSON.stringify(o.cq)),
           cw: o.conquered, os: o.ownerSeat, tpl: JSON.parse(JSON.stringify(o.tpl)) };
}
// runs before any layer is written: a broken snapshot is refused, not guessed
function check(w, d){
  if (!d || MODES.indexOf(d.mo) < 0)
    throw new Error("mode: непознат режим в снапа " + JSON.stringify(d && d.mo));
  if (d.mo === "conquest"){
    const c = d.cq, st = c && c.start;
    const bad = !c ? "cq"
      : !st ? "cq.start"
      : !(Array.isArray(st.dots) && Array.isArray(st.en) && Array.isArray(st.he) &&
          Array.isArray(st.dq) && Number.isInteger(st.n0)) ? "валиден cq.start"
      : !(Array.isArray(c.towers) && Number.isInteger(c.attempt) &&
          Number.isInteger(c.coolUntil) && Number.isInteger(c.t0) &&
          Number.isInteger(c.coolTicks) && c.coolTicks > 0) ? "валидни cq полета"
      : "";
    if (bad) throw new Error("restore: conquest-снап без " + bad);
  }
  if (!Array.isArray(d.tpl)) throw new Error("restore: ownership без tpl");
}
function restore(w, d){
  const o = w.layerState.ownership;
  o.mode = d.mo;
  o.cq = (d.mo !== "conquest") ? null : JSON.parse(JSON.stringify(d.cq));
  o.conquered = d.cw === true;
  o.ownerSeat = (d.os === undefined) ? null : d.os;
  o.tpl = JSON.parse(JSON.stringify(d.tpl));
}
function checksum(w){ return sumOf(serialize(w)); }

export { id, kind, deps, fields, init, serialize, check, restore, checksum };
