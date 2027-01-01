// spawn-shield — owner 2026-11-29: every time a hero appears in a maze (the
// first entry, a re-entry after death, a respawn, an attempt reset; own,
// foreign or transit), it is shielded for SPAWN_SHIELD (spawn.shield, 3 s).
// A shielded hero is "on" in the interaction key shield, so the shield's
// collide rows (mission, siege) let it pass ghosts and other heroes both
// ways, and hurtHero (bombs, shots) spares it. The page draws it blinking
// and see-through.
// The layer `spawn` {until: {[heroId]: endTick}, was: {[heroId]: 1}}:
//   was    1 = the hero was alive at the last tick start (no entry = not);
//   until  the tick the hero's spawn shield ends.
// spawnMark (the timers row world.tick, state spawnClock) at the start of
// each play tick: a hero alive now and not before gets until = tick +
// SPAWN_SHIELD and was 1; a dead hero loses was. Between the hero's coming
// alive and the next mark the shield is already on (util.js spawnOn: alive
// and not was), so the tick it appears on is covered too.
// onReset (a conquest attempt reset, after the cool where no play timers
// run): was is cleared, so everyone back at the start is shielded again.
// Built in the conquest family only (modes ["conquest", "owned"]): classic
// has no layer and hashes as before. Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.spawn) || null;
const WAS = 1;
const isInt = Number.isInteger;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const byHero = (o, ok) => isObj(o) && Object.entries(o).every(([id, v]) => isInt(Number(id)) && Number(id) >= 0 && ok(v));
const copy = d => ({ until: Object.assign({}, d.until), was: Object.assign({}, d.was) });
// sorted keys: the snapshot and the hash do not depend on insertion order
const sorted = o => Object.fromEntries(Object.keys(o).sort((a, b) => a - b).map(k => [k, o[k]]));

const VALID = Object.freeze([
  d => isObj(d),
  d => byHero(d.until, v => isInt(v) && v >= 0),
  d => byHero(d.was, v => v === WAS),
]);

const spawnLayer = {
  id: "spawn", kind: "EVENT", deps: ["actors"], modes: ["conquest", "owned"],
  init(w){ w.layerState.spawn = { until: {}, was: {} }; },
  serialize(w){ const s = st(w); return { until: sorted(s.until), was: sorted(s.was) }; },
  check(w, d){
    if (!VALID.every(ok => ok(d))) throw new Error("restore: invalid layer spawn");
  },
  restore(w, d){ w.layerState.spawn = copy(d); },
  checksum(w){ return sumOf(spawnLayer.serialize(w)); },
};

// one hero at the tick start, by its state: born (alive, not was), living
// (alive, was) or dead
const MARK = {
  born:   (s, h, w) => { s.until[h.id] = w.tick + w.numbers.SPAWN_SHIELD; s.was[h.id] = WAS; },
  living: () => {},
  dead:   (s, h) => { delete s.was[h.id]; },
};
// a hero held in a portal (rest > 0) is not in the maze yet: its shield
// starts when it comes out
const heroState = (s, h) => (!h.alive || h.rest > 0 ? "dead" : (s.was[h.id] === WAS ? "living" : "born"));

function spawnMark(acc, { world: w }){
  const s = st(w);
  for (const h of w.heroes) MARK[heroState(s, h)](s, h, w);
  return acc;
}

function onReset(w){
  const s = st(w);
  if (s) s.was = {};
}

export default {
  id: "spawn-shield", version: 1,
  layers: [spawnLayer],
  kinds: [],
  templates: [],
  hooks: { onReset },
  tables,
  methods: { spawnMark },
  // hasSpawn: the world has the spawn layer (the state spawnClock)
  checks: { hasSpawn: w => st(w) !== null },
};
