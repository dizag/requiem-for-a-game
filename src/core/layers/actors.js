// actors — heroes, ghosts, the ghost release queue and the spawn-cell
// rotation index gsI (undefined until the first fixed-map spawn).
import { sumOf } from "../hash.js";

const id = "actors", kind = "LIVE", deps = ["terrain", "pickups"];
const fields = ["heroes", "ghosts", "spawnQueue", "gsI"];

function init(w, opts){
  w.layerState.actors = { heroes: [], ghosts: [], spawnQueue: opts.spawnQueue || [],
                          gsI: undefined };
}
function serialize(w){
  const a = w.layerState.actors;
  return { he: a.heroes.map(h => ({...h})), gh: a.ghosts.map(g => ({...g})),
           dq: a.spawnQueue.map(q => q.slice()),
           gsI: a.gsI === undefined ? null : a.gsI };
}
function restore(w, json){
  const a = w.layerState.actors;
  a.heroes = json.he.map(h => ({...h}));
  a.ghosts = json.gh.map(g => ({...g}));
  a.spawnQueue = json.dq.map(q => q.slice());
  a.gsI = (json.gsI === null || json.gsI === undefined) ? undefined : json.gsI;
}
function checksum(w){ return sumOf(serialize(w)); }

export { id, kind, deps, fields, init, serialize, restore, checksum };
