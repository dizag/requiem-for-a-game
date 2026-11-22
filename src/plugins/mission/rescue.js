// rescue.js — economy plan 2026-11-21, Task 4: the mission layer's rescues
// and the safe window after one (moved out of index.js to keep it small).
//   rescue {[heroId]: n}: the hero's rescues (0 = no entry), set by the
// relay's kit / give (index.js), capped at shop.rescueMax.
//   safe {[heroId]: tickEnd}: the shield after a rescue, read by the core's
// shieldOn (core/machine/util.js) in every mode; the kit stamp clears it.
// A death the collision pass or a flame asks for (sim.js killHeroes) first
// reads the lifecycle's hero.spare (subject {hero}): the state rescued
// (check hasRescue: rescue > 0) runs useRescue, which answers true; the
// core then drops that victim: no hero.die, no onHeroDie (a carrier keeps
// its package), no resolveEnd (a siege attempt goes on). No rescue, no row:
// the hero dies as before.
// Reports (Task 5's w.reports; a world without it drops them):
//   {k:"spent", seat, item:"rescue", ref:"rescue"}  a rescue was used.
// Pure: no DOM, no Math.random, no time.

const st = w => (w.layerState && w.layerState.mission) || null;
const report = (w, r) => { (w.reports ?? []).push(r); };

// the hero's rescues (no layer or no entry = 0); 0 is stored as no entry
const NO_RESCUE = 0;
const ONE = 1;
const rescueOf = (w, h) => (st(w) ? st(w).rescue[h.id] : undefined) ?? NO_RESCUE;
const PUT_RESCUE = {
  true:  (s, id, n) => { s.rescue[id] = n; },
  false: (s, id) => { delete s.rescue[id]; },
};
const setRescue = (w, h, n) => PUT_RESCUE[n > NO_RESCUE](st(w), h.id, n);
// n more rescues, capped at shop.rescueMax; returns the cut part
function addRescue(w, h, n){
  const room = Math.max(w.numbers.SHOP_RESCUE_MAX - rescueOf(w, h), NO_RESCUE);
  const add = Math.min(n, room);
  setRescue(w, h, rescueOf(w, h) + add);
  return n - add;
}

// the safe window ends (no entry). The kit stamp every join gets clears
// it: safe is an absolute end tick, and a woken owned room's rebase sets
// the clock back to 0, so an old end would shield the seat for as long
// again (siege's shield is rewritten on every entry; this one is not).
const clearSafe = (w, h) => { delete st(w).safe[h.id]; };

// the check the state rescued names (subject {hero}: lifecycle hero.spare);
// a reader that derives every state (any subject: a ghost, the world) finds
// no hero there, so not rescued
const heroIn = s => (s !== null && typeof s === "object" && s.hero) || null;
const rescueChecks = {
  hasRescue: (w, s) => heroIn(s) !== null && rescueOf(w, heroIn(s)) > NO_RESCUE,
};

// the machine's method (contract fn(acc, env, ...args) -> acc):
// lifecycle hero.spare in the state rescued. One rescue less; the hero
// stays alive on its cell and stops (resume starts it again); safe for
// `shield` ticks (the row's siege.shield). The answer true: spared.
const rescueMethods = {
  useRescue(acc, { world: w, subject: { hero: h } }, shield){
    setRescue(w, h, rescueOf(w, h) - ONE);
    h.alive = true;
    h.moving = false;
    h.hp = w.numbers.HERO_HP;                 // a new life: full hp (spec §6.5)
    st(w).safe[h.id] = w.tick + shield;
    report(w, { k: "spent", seat: h.id, item: "rescue", ref: "rescue" });
    return true;
  },
};

export { rescueOf, setRescue, addRescue, clearSafe, rescueChecks, rescueMethods };
