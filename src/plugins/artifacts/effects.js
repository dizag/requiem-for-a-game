// effects.js — what each kind of artifact does (artifacts spec 2026-11-22
// §6.3, §6.5, plan Task 6). A catalog row names its `effect`; the effect's
// entry has only the parts that apply to it:
//   use(w, h, slot, i) -> bool   the use button: true when something
//                                happened (false: the hero turns back);
//   timed                        its pieces run out by time, only while
//                                selected and on (pack.js tickSlot);
//   absorb(w, h, i, source, amount) -> leftover  takes a hit while selected
//                                and on;
//   speed(slot) -> %             the hero's pace while selected and on.
// A timed slot starts only by hand (follow-up 2026-11-22): its use turns the
// current piece on (pack.js turnOn; already on: nothing happens, the hero
// turns back). Selecting another slot pauses it (it stays on); a fresh
// piece after the current one is used up starts off.
// shield: timed, absorbs a source in its row's `blocks` (one hit breaks at
//   most one piece: the rest goes on to the hero, pack.js absorb);
// speed: timed, its row's speed %;
// dash: use starts a burst of the row's durTicks at the row's speed
//   (dash[id], it runs out even if another slot is selected) and spends 1;
// life: use adds the row's hp up to HERO_HP_MAX and spends 1 (at the max
//   nothing happens);
// jump: use jumps (jump.js) and spends 1 only if it happened (and notes
//   it for the view: w.artFx, outside every hash);
// bombs: use drops a bomb on the hero's cell (fuse.js dropBomb) and spends
//   1; on a bombed cell nothing happens (the hero turns back).
//
// The operations the plugin's rows call (index.js):
//   useSelected(w, h) -> bool   the selected slot's use, false without one;
//   canUse(w, h)                the selected slot has a use;
//   absorbHit(w, h, source, amount) -> leftover;
//   pacePct(w, h) -> %          the larger of the running dash and the
//                               selected slot's speed, base 100;
//   artTick(w)                  per alive hero, in hero order: the selected
//                               timed slot ticks when on, a running dash
//                               counts down
//                               (the entry goes at 0).
// Pure and integer-only: lockstep code, no rnd, no DOM, no time.
"use strict";

import { CATALOG } from "./catalog.js";
import { spendOne, tickSlot, absorb, clampSel, turnOn } from "./pack.js";
import { artOf } from "./layer.js";
import { jumpTarget } from "./jump.js";
import { dropBomb } from "./fuse.js";

export const BASE_PCT = 100;
const rowOf = (slot) => CATALOG.types[slot.type];
const packFor = (w, h) => artOf(w).pack[h.id] ?? [];

// the dash's speed: the fastest row with effect dash (dash[id] keeps ticks
// only)
const DASH_PCT = Math.max(BASE_PCT, ...CATALOG.names
  .filter((n) => CATALOG.types[n].effect === "dash").map((n) => CATALOG.types[n].speed));

// Task 11: the jump's view note w.artFx (sim.js: outside every hash, never
// read by a rule): {jumps: [{id, x0, y0, x1, y1, tick}]}, from (cells), to
// and the tick it happened in. A note stays CATALOG.view.jumpKeepTicks
// ticks (follow-up 2026-11-22: a page that catches up several ticks at
// once still sees it); older notes go when a new one is written.
export const keptJumps = (w) => (w.artFx ? w.artFx.jumps : [])
  .filter((j) => w.tick - j.tick <= CATALOG.view.jumpKeepTicks);
function noteJump(w, h, b){
  const note = { id: h.id, x0: h.x / w.SCALE, y0: h.y / w.SCALE, x1: b.x, y1: b.y, tick: w.tick };
  w.artFx = { jumps: [...keptJumps(w), note] };
}

function jump(w, h, slot, i){
  const b = jumpTarget(w, h);
  if (b === null) return false;
  spendOne(packFor(w, h), i, CATALOG);
  noteJump(w, h, b);
  w.placeHero(h, b.x, b.y, h.h);
  return true;
}

// a timed slot's use: its current piece on (false when it already was)
const switchOn = (w, h, slot, i) => turnOn(packFor(w, h), i);
const isOn = (slot) => slot.on === true;
// by "the slot is on": its row's speed, or the base pace
const PACE = {
  true:  (slot) => rowOf(slot).speed,
  false: () => BASE_PCT,
};

export const EFFECTS = Object.freeze({
  shield: Object.freeze({
    timed: true,
    use: switchOn,
    absorb(w, h, i, source, amount){
      const slot = packFor(w, h)[i];
      return isOn(slot) && rowOf(slot).blocks.includes(source)
        ? absorb(packFor(w, h), i, CATALOG, amount) : amount;
    },
  }),
  speed: Object.freeze({ timed: true, use: switchOn, speed: (slot) => PACE[isOn(slot)](slot) }),
  dash: Object.freeze({
    timed: false,
    use(w, h, slot, i){
      artOf(w).dash[h.id] = rowOf(slot).durTicks;
      spendOne(packFor(w, h), i, CATALOG);
      return true;
    },
  }),
  life: Object.freeze({
    timed: false,
    use(w, h, slot, i){
      const max = w.numbers.HERO_HP_MAX;
      if (h.hp >= max) return false;
      h.hp = Math.min(max, h.hp + rowOf(slot).hp);
      spendOne(packFor(w, h), i, CATALOG);
      return true;
    },
  }),
  jump: Object.freeze({ timed: false, use: jump }),
  bombs: Object.freeze({
    timed: false,
    use(w, h, slot, i){
      if (!dropBomb(w, h)) return false;
      spendOne(packFor(w, h), i, CATALOG);
      return true;
    },
  }),
});

// the selected slot's index and its effect entry; null for an empty pack
function selected(w, h){
  const p = packFor(w, h);
  if (p.length === 0) return null;
  const i = clampSel(p, artOf(w).sel[h.id] ?? 0);
  return { i, slot: p[i], fx: EFFECTS[rowOf(p[i]).effect] };
}

export const canUse = (w, h) => typeof selected(w, h)?.fx.use === "function";

export function useSelected(w, h){
  const s = selected(w, h);
  return s?.fx.use?.(w, h, s.slot, s.i) === true;
}

export function absorbHit(w, h, source, amount){
  const s = selected(w, h);
  return s?.fx.absorb?.(w, h, s.i, source, amount) ?? amount;
}

export function pacePct(w, h){
  const s = selected(w, h);
  const dash = (artOf(w).dash[h.id] ?? 0) > 0 ? DASH_PCT : BASE_PCT;
  return Math.max(BASE_PCT, dash, s?.fx.speed?.(s.slot) ?? BASE_PCT);
}

export function artTick(w){
  const dash = artOf(w).dash;
  for (const h of w.heroes){
    if (!h.alive) continue;
    const s = selected(w, h);
    if (s !== null && s.fx.timed && isOn(s.slot)) tickSlot(packFor(w, h), s.i, CATALOG);
    if ((dash[h.id] ?? 0) > 0) dash[h.id] -= 1;
    if (dash[h.id] === 0) delete dash[h.id];
  }
}
