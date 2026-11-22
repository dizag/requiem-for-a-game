// fuse.js — the bombs of the artifacts layer (artifacts plan Task 7; moved
// from the bombs plugin, bombs spec 2026-11-18 Tasks 3-5): the drop, the
// fuse, the blast and what the flames hit. The state is the artifacts
// layer's bombs [{id, key, fuse, by}], flames [{id, key, left, by}], hit
// {[bombId]: heroId[]} and nextBomb (layer.js).
//   dropBomb(w, h) -> bool: no bomb on the hero's cell: a bomb {id: nextBomb,
// key: the hero's cell, fuse: bombs.fuse, by: hero id}, true; a bombed cell:
// nothing, false. EFFECTS.bombs.use spends the piece (effects.js).
//   The timers row world.tick (artsOn, play ticks only) runs burnDown,
// fuseDown, detonate, flameHits in that sequence. A due bomb burns its cross
// (blast.js); a bomb on a burning cell of it blows in the same tick
// (breadth-first in placement order); a cell hit again restarts at
// bombs.flame and takes the later bomb's id and by.
//   The hits (spec §6.5): a hero (alive, not in its entry shield) is hurt
// once per bomb: w.hurtHero(h, BOMB_SHIELD_DAMAGE, "bomb", marker),
// recorded in hit[bomb id]. detonate hurts the heroes in each fresh cross,
// bomb by bomb in blow order (a chain's bombs hurt separately, even where a
// later bomb took the cell's flame); flameHits then hurts a hero standing
// on a flame whose bomb has not hurt it yet (walking into a flame still
// burning), and sends a ghost (not eyes, not on a nest cell) on a burning
// cell home as eyes, no score. hit[id] goes when that bomb's last flame is
// out (or was taken by a later bomb).
//   clearBombs(w): bombs, flames and hits gone (a failed attempt, the maze
// owned); the packs stay (spec §6.12).
// Pure: no DOM, no Math.random, no time.
"use strict";

import { cellKey, keyOf, shieldOn } from "../../core/machine/util.js";
import { blastCells } from "./blast.js";
import { artOf } from "./layer.js";

// a play tick burns one tick of every fuse and every flame
const ONE_TICK = 1;
// a fuse at LIT blows up this tick; a flame at OUT is gone
const LIT = 0;
const OUT = 0;
const isDue = b => b.fuse <= LIT;
const NONE = 0;

// a bomb lies on the hero's cell
const cellBombed = (w, h) => artOf(w).bombs.some(b => b.key === cellKey(h));

// by "the cell is free of bombs": a drop, or nothing
const DROP = {
  true: (w, h) => {
    const s = artOf(w);
    s.bombs.push({ id: s.nextBomb, key: cellKey(h), fuse: w.numbers.BOMB_FUSE, by: h.id });
    s.nextBomb += 1;
    return true;
  },
  false: () => false,
};
const dropBomb = (w, h) => DROP[!cellBombed(w, h)](w, h);

// a flame on `key` at full time taken by bomb b: a cell already burning
// restarts and takes the later bomb's id and by; `flames` indexes the list
function light(s, flames, key, b, full){
  const f = flames.get(key) ?? addFlame(s, flames, key);
  f.id = b.id;
  f.left = full;
  f.by = b.by;
}
// a new entry on the list (light fills id, left and by)
function addFlame(s, flames, key){
  const f = { id: NONE, key };
  s.flames.push(f);
  flames.set(key, f);
  return f;
}
// bomb b blows: its cross burns and every bomb still lying on a burning cell
// of it is lit (fuse LIT): it blows in the next round of the same tick
function blow(w, s, flames, b){
  const cells = blastCells(w, b.key, w.numbers.BOMB_RANGE);
  cells.forEach(k => light(s, flames, k, b, w.numbers.BOMB_FLAME));
  const hit = new Set(cells);
  s.bombs.forEach(o => { o.fuse = hit.has(o.key) ? LIT : o.fuse; });
  return hit;
}
// a bomb with no flame left forgets whom it hit
function pruneHit(s){
  const live = new Set(s.flames.map(f => f.id));
  Object.keys(s.hit).filter(id => !live.has(Number(id))).forEach(id => { delete s.hit[id]; });
}

// the death marker of a flame's victim: the dropper's seat number from 1,
// or its own bomb (dispatch on dropper === victim)
const SEAT_FROM_ONE = 1;
const BOMB_BY = {
  false: (by) => ({ key: "by.bomb", n: by + SEAT_FROM_ONE }),
  true:  () => ({ key: "by.ownBomb" }),
};
const markOf = (by, h) => BOMB_BY[by === h.id](by);

// every flame one tick less; one at OUT is gone (a flame lit this tick is
// not burnt down in it: detonate comes later)
function burnDown(w){
  const s = artOf(w);
  s.flames.forEach(f => { f.left -= ONE_TICK; });
  s.flames = s.flames.filter(f => f.left > OUT);
  pruneHit(s);
}
// every bomb's fuse one tick less (never below LIT)
function fuseDown(w){
  artOf(w).bombs.forEach(b => { b.fuse = Math.max(b.fuse - ONE_TICK, LIT); });
}
// breadth-first in placement order: a round takes the due bombs off the list
// and blows them in list order; a bomb their flames reach blows in the next
// round; the tick ends when none is due
function detonate(w){
  const s = artOf(w);
  const flames = new Map(s.flames.map(f => [f.key, f]));
  const blasts = [];
  for (let due = s.bombs.filter(isDue); due.length > NONE; due = s.bombs.filter(isDue)){
    s.bombs = s.bombs.filter(b => !isDue(b));
    due.forEach(b => blasts.push({ b, cells: blow(w, s, flames, b) }));
  }
  blasts.forEach(({ b, cells }) => hurtAll(w, s, b, (h) => cells.has(cellKey(h))));
  pruneHit(s);
}
// bomb `id` already hurt hero h (reading makes no entry)
const hurtBefore = (s, id, h) => (s.hit[id] ?? []).includes(h.id);
// bomb `id` hurt hero h (the entry is made on the first hit)
function markHit(s, id, h){
  s.hit[id] = s.hit[id] ?? [];
  s.hit[id].push(h.id);
}
// bomb b ({id, by}: a bomb, or a flame of it) hurts every alive hero `on`
// it (not in its entry shield) that it has not hurt yet, in hero order
function hurtAll(w, s, b, on){
  w.heroes.filter(h => h.alive && !shieldOn(w, h) && on(h) && !hurtBefore(s, b.id, h))
    .forEach(h => {
      markHit(s, b.id, h);
      w.hurtHero(h, w.numbers.BOMB_SHIELD_DAMAGE, "bomb", markOf(b.by, h));
    });
}
// who stands on a burning cell (the actor's rounded cell), after detonate:
// ghosts go home, heroes not yet hurt by that flame's bomb are hurt
function flameHits(w){
  const s = artOf(w);
  const burning = new Map(s.flames.map(f => [f.key, f]));
  const nest = new Set(w.gsawns.map(([x, y]) => keyOf(x, y)));
  w.ghosts.filter(g => !g.eaten && !nest.has(cellKey(g)) && burning.has(cellKey(g)))
    .forEach(g => w.machine.value("spawn", "ghost", "repel", w, g));
  [...s.flames].forEach(f => hurtAll(w, s, f, (h) => cellKey(h) === f.key));
}

// bombs, flames and hits gone; the packs stay
function clearBombs(w){
  const s = artOf(w);
  if (!s) return;
  s.bombs = [];
  s.flames = [];
  s.hit = {};
}

export { dropBomb, cellBombed, burnDown, fuseDown, detonate, flameHits, clearBombs };
