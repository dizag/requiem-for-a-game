// tempo — maze tempo (spec 2026-12-06): every maze has one speed percent
// for its heroes and its ghosts. 100 is the normal speed; the relay puts
// the maze's own value in (the map's base x the owner's slider,
// src/config/tempo.js) with the relay-only command below.
// The layer `tempo` {pct, next}:
//   pct   the percent the maze runs at;
//   next  null, or {pct, at}: a change that waits for tick `at` (the
//         countdown every page shows).
// No timer row moves it: pctNow reads pct, next and the tick, so the switch
// happens on the same tick on every device, and a snapshot taken in the
// countdown carries the pending change.
// The speed rows hero.pace / ghost.pace (state tempoOn) multiply the speed
// factor k by the percent; the pace itself (the dots' speed-up) is not
// touched, and the per-state factors (powered, frightened ...) stay on top.
// Command (relay-only, net §6.2 {check, apply}):
//   tempo{pct, at}  a due `next` is folded into pct first; then at <= tick
//     sets pct now (a round that starts or wakes), a later `at` becomes
//     `next` (a newer command replaces a pending one).
// The percent is game state: in the snapshot and the wire hash, never in
// the rules hash (a slider change must not close a portal with "different
// rules").
// Built in the conquest family only (modes ["conquest", "owned"]): classic
// has no layer and hashes as before. Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import { CONV } from "../../config/numbers.js";
import { PERMILLE } from "../../core/units.js";
import { TEMPO_PCT } from "../../config/tempo.js";
import tables from "./tables.json" with { type: "json" };

const st = w => (w.layerState && w.layerState.tempo) || null;
const isInt = Number.isInteger;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const PCT_MIN = 1, PCT_MAX = 1000;      // what a command may carry (the relay keeps the owner's bounds)
const isPct = v => isInt(v) && v >= PCT_MIN;
const isTick = v => isInt(v) && v >= 0;
const isNext = n => n === null || (isObj(n) && isPct(n.pct) && isTick(n.at));
const copyNext = n => (n === null ? null : { pct: n.pct, at: n.at });
const copy = d => ({ pct: d.pct, next: copyNext(d.next) });
// the pending change is due at this tick
const due = (s, tick) => s.next !== null && tick >= s.next.at;
// by "the pending change is due": what a snapshot keeps. A due change is
// written as the percent itself: next.at is a tick of this round, and a
// round rebuilt from the snapshot starts its clock again (rebase) — it
// must not wait for that tick a second time.
const SNAP = {
  true:  s => ({ pct: s.next.pct, next: null }),
  false: s => copy(s),
};

const VALID = Object.freeze([
  d => isObj(d),
  d => isPct(d.pct),
  d => isNext(d.next),
]);

const tempoLayer = {
  id: "tempo", kind: "EVENT", deps: ["actors"], modes: ["conquest", "owned"],
  init(w){ w.layerState.tempo = { pct: TEMPO_PCT, next: null }; },
  serialize(w){ const s = st(w); return SNAP[due(s, w.tick)](s); },
  check(w, d){
    if (!VALID.every(ok => ok(d))) throw new Error("restore: invalid layer tempo");
  },
  restore(w, d){ w.layerState.tempo = copy(d); },
  checksum(w){ return sumOf(tempoLayer.serialize(w)); },
};

// by "the pending change is due": the percent now
const NOW = {
  true:  s => s.next.pct,
  false: s => s.pct,
};
// the percent the maze runs at on this tick (TEMPO_PCT without the layer)
export function pctNow(w){
  const s = st(w);
  return s === null ? TEMPO_PCT : NOW[due(s, w.tick)](s);
}

// speed hero.pace / ghost.pace: k times the maze's tempo (% -> ‰)
const mulTempo = (acc, { world: w }) =>
  ({ ...acc, k: (acc.k * CONV.speedPct(pctNow(w)) / PERMILLE) | 0 });

const isSeat = (w, s) => isInt(s) && s >= 0 && s < w.heroes.length;
// by "the command's tick is still ahead": it waits, or it is the percent now
const PUT = {
  true:  (s, c) => { s.next = { pct: c.pct, at: c.at }; },
  false: (s, c) => { s.pct = c.pct; s.next = null; },
};
const cmds = {
  tempo: {
    check: (w, seat, c) => isSeat(w, seat) && st(w) !== null && !!c
      && isPct(c.pct) && c.pct <= PCT_MAX && isTick(c.at),
    apply(w, seat, c){
      const s = st(w);
      s.pct = pctNow(w); s.next = null;         // a due change is folded in
      PUT[c.at > w.tick](s, c);
    },
  },
};

// the View's entry: the percent now and, in a countdown, the coming one
// with the ticks left; null without the layer
const LEFT_NONE = 0;
const NEXT_VIEW = {
  true:  (s, w) => ({ pct: s.next.pct, left: s.next.at - w.tick }),
  false: () => null,
};
function viewData(w){
  const s = st(w);
  if (s === null) return null;
  const waits = s.next !== null && s.next.at - w.tick > LEFT_NONE;
  return { pct: pctNow(w), next: NEXT_VIEW[waits](s, w) };
}

export default {
  id: "tempo", version: 1,
  layers: [tempoLayer],
  kinds: [],
  templates: [],
  tables,
  methods: { mulTempo },
  // hasTempo: the world has the tempo layer (the state tempoOn)
  checks: { hasTempo: w => st(w) !== null },
  cmds,
  viewData,
};
