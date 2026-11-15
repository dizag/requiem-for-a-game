// ownership — mode, conquest state cq, conquered flag, owner seat and the
// player's ghost templates (tpl: one entry per ghost index, null = no
// template; filled with nulls on own and for every ghost spawned in owned;
// an entry is a plugin template's params, e.g. ghost-patrol's
// {kind, region, onDetect, range, tgt} — B0 T10).
// Modes: "classic"; "conquest"; "owned" (B0 T9: a won conquest maze turned
// calm by the owner's {k:"own"}, or built by createWorld({owned:true})).
// ownerSeat: null in classic, 0 (the creator's seat) in conquest and owned.
// Mode families: classic | conquest+owned. A world is built in one family
// (o.built, not serialized); conquest -> owned is a legal runtime change, so
// a snapshot in either conquest-family mode restores into a conquest-built
// world, and a snapshot from the other family is refused before any write.
// Towers are not here: since Task 7 they live in the towers plugin's own
// layer (src/plugins/towers); cqSnap gets their mask from its legacyHash.
import { sumOf } from "../hash.js";

const id = "ownership", kind = "EVENT", deps = ["terrain"];
const fields = ["mode", "cq", "conquered", "ownerSeat", "tpl"];
const MODES = ["classic", "conquest", "owned"];
const family = m => (m === "classic" ? "classic" : "conquest");

function init(w, opts){
  const o = { mode: opts.mode, cq: null, conquered: false,
              ownerSeat: opts.mode === "classic" ? null : 0, tpl: [] };
  // the mode the world was built in (its layer set and plugins follow it);
  // non-enumerable and outside serialize: a property of this world, not state
  Object.defineProperty(o, "built", { value: opts.mode });
  w.layerState.ownership = o;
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
  const built = w.layerState.ownership.built;
  if (family(d.mo) !== family(built))
    throw new Error("restore: снап в режим " + d.mo + " не пасва на свят, построен в режим " +
                    built);
  if (d.mo !== "classic"){
    const c = d.cq, st = c && c.start;
    const bad = !c ? "cq"
      : !st ? "cq.start"
      : !(Array.isArray(st.dots) && Array.isArray(st.en) && Array.isArray(st.he) &&
          Array.isArray(st.dq) && Number.isInteger(st.n0)) ? "валиден cq.start"
      : !(Number.isInteger(c.attempt) &&
          Number.isInteger(c.coolUntil) && Number.isInteger(c.t0) &&
          Number.isInteger(c.coolTicks) && c.coolTicks > 0) ? "валидни cq полета"
      : "";
    if (bad) throw new Error("restore: " + d.mo + "-снап без " + bad);
  }
  // B0 T10: outside classic the owner seat is an integer (0 = the creator)
  if (d.mo !== "classic" && !Number.isInteger(d.os))
    throw new Error("restore: " + d.mo + "-снап без цяло os");
  if (!Array.isArray(d.tpl) || !d.tpl.every(t => t === null || (t && typeof t === "object")))
    throw new Error("restore: ownership без tpl");
}
function restore(w, d){
  const o = w.layerState.ownership;
  o.mode = d.mo;
  o.cq = (d.mo === "classic") ? null : JSON.parse(JSON.stringify(d.cq));
  o.conquered = d.cw === true;
  o.ownerSeat = (d.os === undefined) ? null : d.os;
  o.tpl = JSON.parse(JSON.stringify(d.tpl));
}
function checksum(w){ return sumOf(serialize(w)); }

export { id, kind, deps, fields, init, serialize, check, restore, checksum };
