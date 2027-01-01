// plugins/gates/queue.js — the queue of one portal: when it turns on, when
// the next one comes out, when it rests. Pure: no world, no drawing.
/* Owner 2027-01-01. The portal's state `g` {on, next, hold, calm}, ticks that
   count down:
     on    1 = the rings turn;
     next  until the next one may come out;
     hold  with nobody waiting, until the portal rests;
     calm  until a guard may come out (a ship from here is still untouchable,
           or a ship stood close).
   One who waits, `e` {ship, left, wait}: left = ticks until it may come out
   at all (a guard's rest; 0 for a ship), wait = ticks it has waited since
   (a guard only, and only with no ship before it).
   `c` = {open, gap, hold, maxWait, burst, shield}, in ticks.
   Ships come out before guards; a guard waits for `calm`, at most maxWait. */
"use strict";

const REST = Object.freeze({ on: 0, next: 0, hold: 0, calm: 0 });
const down = (n) => Math.max(0, n - 1);

// ticks until `e` comes out, as things stand
const ETA = {
  true:  (g) => g.next,
  false: (g, e, c) => Math.max(g.next, e.left, Math.min(g.calm, e.left + Math.max(0, c.maxWait - e.wait))),
};
const eta = (g, e, c) => ETA[e.ship](g, e, c);

// the one that comes out next (null = nobody): the first ship, else the
// guard with the shortest wait, in the order of the line
function front(g, due, c){
  const ship = due.find((e) => e.ship);
  if (ship) return ship;
  return due.reduce((best, e) => (best === null || eta(g, e, c) < eta(g, best, c) ? e : best), null);
}

// who counts: a ship always, a guard once its rest is down to the opening
const isDue = (e, c) => e.ship || e.left <= c.open;

// nobody waits: the hold runs out, then the portal rests
function idle(g){
  const hold = down(g.hold);
  return { ...g, hold, on: g.on && hold > 0 ? 1 : 0 };
}
// someone waits: a resting portal opens first; one still turning after the
// last exit gives at least the burst as a warning
const WAKE = {
  true:  (g, c) => (g.hold < c.hold ? Math.max(g.next, c.burst) : g.next),
  false: (g, c) => c.open,
};
const wake = (g, c) => ({ ...g, on: 1, next: WAKE[g.on === 1](g, c), hold: c.hold });

// after `e` came out: the next one in `gap`; a ship keeps guards in until it
// is no longer untouchable and `open` more
const leave = (g, e, c) => ({ ...g, next: c.gap, calm: e.ship ? c.shield + c.open : g.calm });

// one tick: -> {g, out} (out = the one that comes out now, or null)
function tickGate(old, line, near, c){
  const ran = { ...old, next: down(old.next), calm: Math.max(down(old.calm), near ? c.burst : 0) };
  const due = line.filter((e) => isDue(e, c));
  if (!due.length) return { g: idle(ran), out: null };
  const g = wake(ran, c), e = front(g, due, c);
  return eta(g, e, c) > 0 ? { g, out: null } : { g: leave(g, e, c), out: e };
}

// the burst before an exit: the next one is out within `burst` ticks
function bursts(g, line, c){
  const e = front(g, line.filter((x) => isDue(x, c)), c);
  return g.on === 1 && e !== null && eta(g, e, c) <= c.burst;
}

// nothing to remember: the portal rests and holds no guard back
const isIdle = (g) => g.on === 0 && g.calm === 0;

export { REST, tickGate, bursts, isIdle };
