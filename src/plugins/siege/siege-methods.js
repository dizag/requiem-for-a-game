// src/plugins/siege/siege-methods.js — the siege's machine methods (timers,
// seat events, tower flags, the transit truce rows, dots back) and hooks.
import { towerAt } from "../towers/index.js";
import { st, fresh } from "./siege-layer.js";
import { portalsSeam, siegeOn, owned, SEAT, fall, win, endSiege } from "./siege-rules.js";

// siegeFlag's flag by "the hero is a paid transit" (R1): a transit gets the
// tower's energizer but never its flag
const PLANT = {
  true:  () => undefined,
  false: (s, i, seat) => { s.flags[i] = seat; },
};

// the tower's power window by "the hero is the maze's owner" (owner
// 2026-12-09): the owner gets the full window, any other hero (attacker,
// transit) the short one, so one tower cannot clear the maze of ghosts
const TOWER_POW = {
  true:  (own) => own,
  false: (own, foreign) => foreign,
};

// The transit-aware collide rows (R1), each doing what a core method does
// (core/machine/methods.js: eatGhost, killHero, pass), since a plugin
// method cannot call another by name. The walls probe (machine/probe.js)
// runs these rows on copies of the heroes: a copy is not the world's hero,
// so it never ends a truce (only the real touch in killCheck does).
const realHero = (w, h) => w.heroes[h.id] === h;
// eatGhost(score): ghost b queued to go home once, + score to hero a
function eatGhost(ctx, score){
  const r = ctx.out.repelled;
  if (r.indexOf(ctx.subj.b) < 0){ r.push(ctx.subj.b); ctx.subj.a.score += score; }
}
// killHero "b": hero b queued to die once, by a's power (the death marker
// as the core's BY.b)
function killHeroB(ctx){
  const h = ctx.subj.b, v = ctx.out.victims;
  if (!v.some(q => q.h === h)) v.push({ h, by: { key: "by.heroPowered", n: ctx.subj.a.id + 1 } });
}
// truceGhost: a shielded foreign hero, powered, meets a normal ghost. A
// transit eats it (eatGhost) and its truce ends (shield = now); anyone
// else (an attacker in his entry shield) passes
const TRUCE_GHOST = {
  true: (w, ctx, score) => {
    eatGhost(ctx, score);
    END_TRUCE[realHero(w, ctx.subj.a)](w, ctx.subj.a.id);
  },
  false: () => undefined,
};
const END_TRUCE = {
  true:  (w, seat) => { st(w).shield[seat] = w.tick; },
  false: () => undefined,
};
// truceHero: an unshielded powered hero of the owner's side meets a plain
// shielded foreign hero b. A transit b is eaten (killHero "b"); anyone else
// (an attacker in his entry shield) passes
const TRUCE_HERO = {
  true:  (ctx) => killHeroB(ctx),
  false: () => undefined,
};

const hooks = {
  // own and owned:true both end here: the siege starts from nothing
  // (towerBack -1: every tower energizer in place)
  onEnterOwned(w){ if (st(w)) w.layerState.siege = fresh(w); },
  onHeroDie(w, h){
    const s = owned(w);
    if (!s) return;
    fall(w, s, h.id); s.reenter[h.id] = 1;
  },
};

// the machine's methods (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js); the numbers come from the rows by config path.
// The timers row (state siegeClock: owned and the layer is there, so st(w)
// is the layer) runs ownedGhostsFill, siegeDotsBack, siegeTowersBack, siegeAwayOut, siegeWin,
// siegeEnd in that order, each tick (was the hook onTick).
const methods = {
  // owner 2026-12-08: an owned maze always has ghosts.owned ghosts (up to
  // w.maxGhosts); a missing one comes out of the nest, one per tick (the
  // spawn layer's world.ghost, as at the start). Its count at conquest (a
  // record's ghosts, a snap) is only where it starts from.
  ownedGhostsFill(acc, { world: w }){
    if (w.ghosts.length < Math.min(w.numbers.GHOSTS_OWNED, w.maxGhosts))
      w.machine.value("spawn", "world", "ghost", w, w);
    return acc;
  },
  siegeDotsBack(acc, { world: w }){
    const q = st(w).dotBack;
    let n = 0;
    while (n < q.length && q[n][1] <= w.tick){ w.dots.add(q[n][0]); n++; }
    if (n) q.splice(0, n);
    return acc;
  },
  siegeTowersBack(acc, { world: w }){
    const s = st(w);
    for (let i = 0; i < s.towerBack.length; i++)
      if (s.towerBack[i] !== -1 && s.towerBack[i] <= w.tick) s.towerBack[i] = -1;
    return acc;
  },
  siegeAwayOut(acc, { world: w }){
    const s = st(w);
    for (let seat = 0; seat < s.away.length; seat++)
      if (s.away[seat] !== -1 && w.tick - s.away[seat] >= w.numbers.AWAY_TICKS && w.heroes[seat]){
        fall(w, s, seat);
        s.reenter[seat] = 1;
      }
    return acc;
  },
  // a maze saved before 2026-12-08 still carries the old "maze taken"
  // banner (w.msg travels with the snapshot): drop it — the log says it
  siegeWin(acc, { world: w }){ dropOldBanner(w); win(w, st(w)); return acc; },
  // the seats layer (states siegeIn/Out/Away/Back): the event `kind` of
  // the subject's seat, the siege's way (SEAT above)
  siegeSeat(acc, { world: w, subject }, kind){
    SEAT[kind](w, st(w), subject.seat);
    return acc;
  },
  // read after siegeWin: the winner may have been the last attacker
  siegeEnd(acc, { world: w }){
    const s = st(w);
    if (s.on === 1 && !siegeOn(w)) endSiege(w, s);
    return acc;
  },
  // siegeFlag(pow, towerBack, foreignPow): energizers.power,
  // siege.towerBack, energizers.shortPower
  siegeFlag(acc, { world: w, ctx }, pow, towerBack, foreignPow){
    const s = st(w), i = towerAt(w, ctx.key);
    if (!s || i < 0) return acc;
    PLANT[portalsSeam(w, "transit")(ctx.subj.a.id) === true](s, i, ctx.subj.a.id);
    if (s.towerBack[i] === -1){
      ctx.subj.a.pow = TOWER_POW[ctx.subj.a.id === w.ownerSeat](pow, foreignPow);
      s.towerBack[i] = w.tick + towerBack;
    }
    return acc;
  },
  // collide hero ghost, owned / foreign / shield on / powered / normal
  // (R1): truceGhost(score): score.ghost
  truceGhost(acc, { world: w, ctx }, score){
    TRUCE_GHOST[portalsSeam(w, "transit")(ctx.subj.a.id) === true](w, ctx, score);
    return acc;
  },
  // collide hero hero, owned / foreign / off/on / powered / plain (R1):
  // truceHero "b" (the shielded one)
  truceHero(acc, { world: w, ctx }){
    TRUCE_HERO[portalsSeam(w, "transit")(ctx.subj.b.id) === true](ctx);
    return acc;
  },
  // siegeDotBack(dotBack): siege.dotBack; after the base eatDot (fired only
  // when the dot is there)
  siegeDotBack(acc, { world: w, ctx }, dotBack){
    const s = st(w);
    if (!s) return acc;
    s.dotBack.push([ctx.key, w.tick + dotBack]);
    if (ctx.subj.a.id !== w.ownerSeat) s.eaten[ctx.subj.a.id]++;
    return acc;
  },
};

function dropOldBanner(w){
  if (w.msg !== OLD_BANNER) return;
  w.msg = ""; w.msgArgs = null;
}
const OLD_BANNER = "siege.mazeTaken";

export { hooks, methods };
