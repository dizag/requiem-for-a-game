// siege — the owned maze under attack (siege spec §7.1, plan Task 12).
// Task 12 laid the ground: the numbers, the `siege` layer and siegeOn(w).
// Task 13 (spec §2.3, §2.4, §7.1): towers are flags, dots come back. The
// rows are this plugin's interaction rows (./tables.json, state machine
// Task 6: keyed by mode, no prio; the numbers are row arguments):
//   siegeFlag       enterCell hero tower, mode owned (more specific than
//                   towers' takeTower under "*", which stays for phase A):
//                   the hero's flag goes up on every pass; if the tower
//                   energizer is there (towerBack -1) the hero gets POW_MS
//                   (the owner at its own tower too) and the energizer is
//                   gone until tick + TOWER_BACK. The tower energizer lives
//                   in the layer only (towerBack -1 = there), never in
//                   w.energ: owned keeps the towers out of w.energ as
//                   makeOwned left them (spec §7.1), so the random-energizer
//                   cap and the base eatEnergizer never see it.
//   siegeDotBack    enterCell hero dot, mode owned: the base eatDot, then
//                   the dot is queued [key, tick + DOT_BACK] in eating order;
//                   eaten[seat]++ for attackers only (the owner eats too).
//   timers          (the timers layer's row world.tick under the state
//                   siegeClock: owned with a siege layer; state machine
//                   Task 9, was the hook onTick) at the start of each owned
//                   play tick: due dots back in dotBack order
//                   (siegeDotsBack), then due tower energizers (towerBack
//                   -1) by tower index (siegeTowersBack).
// Task 14 (spec §2.2): hero meets hero is the base interaction rows
//                   (collide hero hero: powered x plain -> killHero "b",
//                   any other pair -> block; src/config/layers/
//                   interaction.json), for every pair and every mode; the
//                   core gives owned its same-tick power rule (sim.js
//                   heroPowState). The entry shield (Task 16) hangs here
//                   as more specific collide hero hero rows under mode
//                   "owned" (spec §7.1: a shielded hero is neither eaten
//                   nor blocks); built in Task 16 (below).
// Task 15 (spec §2.5, §7.1 "Духове срещу герои"): ghosts vs heroes are rows
//                   (event collide, a hero, b ghost), all under mode
//                   "owned", the keys in the order mode rel shield aState
//                   bState tpl (the first more specific key wins):
//   ghostKillsForeign        foreign, alive hero, normal ghost -> killHero "a"
//   foreignPoweredEatsGhost  the same, aState powered (the state, was the
//                            guard heroPowered) -> eatGhost (eyes)
//   ownBlocksGhost           the owner (rel own), alive, normal ghost ->
//                            block: a wall, with or without power. The
//                            core's moves read it (sim.js heroWall/ghostWall):
//                            the owner stops short, the ghost reverses.
//   Eyes (bState "eyes") still meet the base owned rows (pass).
//   The patrol's template (key tpl) and later clan/toll keys make more
//   specific rows over these without touching them (spec §2.5). The entry
//   shield (Task 16) is the key shield, filled by the core from shield[seat].
//   siegeCalm (state, ./tables.json; the hook noFright until state machine
//                    Task 16)  in owned the timers row world.hold holds the
//                    fright off: w.frt is never set there, so neither a
//                    random energizer nor a tower's power (siegeFlag)
//                    frightens the ghosts; the rows decide per hero. The
//                    "frightened ghost" look is the adapter's (frightFor).
//   flags[i]     seat holding tower i's flag (-1 = none); owner at start
//   towerBack[i] tick tower i comes back (-1 = not coming back)
//   dotBack      [[key, tick], ...]: eaten dots and the tick each returns
//   eaten[seat]  dots each seat has eaten in this siege
//   need         dots an attacker must eat: ceil(NEED_PCT% of start dots)
//   shield[seat] the tick the seat's entry shield ends (on while
//                w.tick < shield[seat]; 0 = never had one)
//   away[seat]   the tick the seat went away (-1 = not away)
//   reenter[seat] 1 = the seat's hero died in the siege by the table
//                (eaten) or by deadMs and its next "in" is an entry; 0 =
//                not (cleared on entry). Only the owner reads it: an
//                attacker's "in" is always an entry.
//   on           1 = a siege is on: an attacker came in (its "in") and
//                some foreign hero has been alive since; 0 = peace. The
//                end of the siege (below) fires once, when it goes 1 -> 0.
// Task 16 (spec §7.1 "Смърт или излизане на нападател", "Къде влиза
// нападателят"; net §6.7), the seat events of every seat in owned (state
// machine Task 12: the seats layer's rows, ./tables.json, under the states
// siegeIn / siegeOut / siegeAway / siegeBack; each takes its event with its
// hero[kind] row, so the core's row seatFree does not apply; the method
// siegeSeat(kind) does what the old hook did, in the same order); every
// seat outside owned keeps the core's default (classic and phase A do not
// change). "in" is the siege's for an attacker, and for the owner only when
// its hero was eaten (an eaten owner comes back like an attacker); the
// relay's tick-0 "out"+"in" for the owner stays the core's default and
// leaves it where the snapshot has it. The owner's flags are never touched
// by entry or death:
//   in (siegeIn: seatEnters)
//                the hero comes in at w.entrySpot(seat) (its start spot or
//                the nearest free cell, core BFS) as a new life (h, want,
//                rest, inWall, lastTurnDir as the core's newHero), alive,
//                standing, pow 0, an attacker's eaten 0, shield[seat] =
//                tick + SHIELD_TICKS, away cleared.
//   out (siegeOut: siegeClock)
//                death (fall): alive false, eaten 0, its flags -1. The
//                {k:"exit"} command (core-cmds) reaches this through "out",
//                so leaving counts as death.
//   onHeroDie    a hero the interaction rows killed (ghost, powered hero): the same
//                fall; the owner eaten is out (commander mode, the core's
//                killHero already took it off) and its flags stay;
//                reenter[seat] = 1.
//   away (siegeAway: siegeClock, attackOn)
//                while an attack is on (an alive hero other than the
//                owner, read when away starts): the hero stays in the maze,
//                alive, with code 0 (the net zeroes its input) and can be
//                eaten; away[seat] = tick. No attack: the core's default.
//   back (siegeBack: siegeClock, !ownerBackPlain)
//                away cleared; the hero goes on from where it is (a dead
//                one stays dead). The owner back from the core's away
//                (ownerBackPlain) takes the core's default (on again).
//   siegeAwayOut (timers, after siegeTowersBack) a seat still away
//                AWAY_TICKS (deadMs, 15 s) after it went is out: the same
//                fall (net §6.7), reenter[seat] = 1. The relay's RESUME_MS
//                (15 s) is the same number (relay.resume); the path names
//                both, so the method reads AWAY_TICKS from w.numbers.
//   Shield rows: key shield, filled by the core in owned from shield[seat]:
//   hero x ghost "on" | "off" (the hero's), hero x hero "<a>/<b>" (e.g.
//   "on/off"). collide hero ghost with shield on (rel foreign; the key
//   shield comes before aState, so it wins over Task 15's rows) and
//   collide hero hero with any side shielded ("on/off", "off/on", "on/on")
//   pass: the shielded hero is not eaten, eats nobody and blocks nobody.
// Task 17 (spec §2.4, §2.6.3, §7.1 "Победа", "Край на нападението"), both
// at the start of each owned play tick (the timers row, after the timers
// and deadMs), in this order (siegeWin, then siegeEnd):
//   win          the first seat (by number) with an alive foreign hero,
//                eaten[seat] >= need and every flag its own (one per tower of the
//                map; a map with no T needs the dots only; never a seat
//                in transit, world map Task 3) takes the
//                maze: ownerSeat = seat, every ghost template null, every
//                eaten 0, w.msg "siege.mazeTaken", w.out {k:"owner", seat}.
//                need stays: it is the maze's (cq.start.dots), not the
//                owner's. The old owner, if alive inside, is now foreign
//                (rel is read from ownerSeat) and the siege goes on.
//   end          on is 1 and no foreign hero is alive (all fell, or the
//                winner was the last attacker): every dot back from
//                cq.start.dots, dotBack empty, every tower energizer there
//                (towerBack -1), every flag the owner's; on = 0. A
//                peace tick does nothing, so the owner's dots eaten in
//                peace come back by dotBack as usual.
// World map Task 3 (Ruling R1, R6): the paid transit (the portals plugin's
// w.transit). Its truce is its entry shield held open (portalIn sets
// shield[seat] to TRUCE_END; it ends by shield[seat] = tick), so today's
// shield rows already let the ghosts and heroes pass it. Three changes:
//   siegeFlag    a transit gets the tower's energizer as anyone (POW_MS,
//                gone until TOWER_BACK) but the flag never moves (PLANT);
//   truceGhost   collide hero ghost, foreign / on / powered / normal (was
//                pass): a transit eats the ghost (as eatGhost, score.ghost)
//                and its truce ends; an attacker in its entry shield passes;
//   truceHero    collide hero hero, foreign / off/on / powered / plain (a
//                branch over "*"): the owner's side, unshielded and powered,
//                eats a plain transit in truce (as killHero "b"); an attacker
//                in its entry shield passes.
//   fall         a seat that falls leaves the portals' state (w.portalsLeave:
//                unparked, out of transit, its truce over).
// The layer is built in the conquest/owned family (modes ["owned"]: a
// conquest world becomes owned at runtime through `own`, so it carries the
// layer from creation) and is reset by onEnterOwned, the one point both
// `own` and owned:true pass through.
// Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import { towerAt } from "../towers/index.js";
import { DEFAULTS } from "../../config/numbers.js";
import { PERCENT } from "../../core/units.js";
// the siege's interaction rows (./tables.json, state machine Task 6),
// described above (Tasks 13–16)
import tables from "./tables.json" with { type: "json" };

// NEED_PCT, DOT_BACK, TOWER_BACK (ticks), ATTACK_COOL (ms), SHIELD_TICKS and
// AWAY_TICKS (deadMs: relay.resume 15000 ms / 50 ms per tick) are balance numbers:
// the plugin reads them from the world (w.numbers, src/config/numbers.js).
// The exports below are the defaults, for importers (relay, tests).
const { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, AWAY_TICKS } = DEFAULTS;
const SIEGE_SEATS = 8;       // structural: shapes the layer, not balance
// the tower count is the map's (maps are data: its T cells, w.towerCells,
// the towers plugin's list in the same order; review I2): flags and
// towerBack have one entry per tower, any count
const towersOf = w => w.towerCells.length;

const isInt = Number.isInteger;
const st = w => (w.layerState && w.layerState.siege) || null;

function fresh(w){
  const owner = isInt(w.ownerSeat) ? w.ownerSeat : -1;
  const n = w.cq && w.cq.start ? w.cq.start.dots.length : 0;
  return {
    flags: new Array(towersOf(w)).fill(owner),
    towerBack: new Array(towersOf(w)).fill(-1),
    dotBack: [],
    eaten: new Array(SIEGE_SEATS).fill(0),
    need: Math.ceil(w.numbers.NEED_PCT * n / PERCENT),
    shield: new Array(SIEGE_SEATS).fill(0),
    away: new Array(SIEGE_SEATS).fill(-1),
    reenter: new Array(SIEGE_SEATS).fill(0),
    on: 0,
  };
}

function copy(s){
  return {
    flags: s.flags.slice(), towerBack: s.towerBack.slice(),
    dotBack: s.dotBack.map(e => [e[0], e[1]]),
    eaten: s.eaten.slice(), need: s.need, shield: s.shield.slice(),
    away: s.away.slice(), reenter: s.reenter.slice(), on: s.on,
  };
}

const intArr = (a, n, ok) => Array.isArray(a) && a.length === n && a.every(v => isInt(v) && ok(v));

const siegeLayer = {
  id: "siege", kind: "EVENT", deps: ["ownership"], modes: ["owned"],
  init(w){ w.layerState.siege = fresh(w); },
  serialize(w){ return copy(st(w)); },
  check(w, d){
    if (!d || typeof d !== "object" ||
        !intArr(d.flags, towersOf(w), v => v >= -1 && v < SIEGE_SEATS) ||
        !intArr(d.towerBack, towersOf(w), v => v >= -1) ||
        !Array.isArray(d.dotBack) ||
        !d.dotBack.every(e => Array.isArray(e) && e.length === 2 && isInt(e[0]) && isInt(e[1])) ||
        !intArr(d.eaten, SIEGE_SEATS, v => v >= 0) ||
        !isInt(d.need) || d.need < 0 ||
        !intArr(d.shield, SIEGE_SEATS, v => v >= 0) ||
        !intArr(d.away, SIEGE_SEATS, v => v >= -1) ||
        !intArr(d.reenter, SIEGE_SEATS, v => v === 0 || v === 1) ||
        (d.on !== 0 && d.on !== 1))
      throw new Error("restore: invalid layer siege");
  },
  restore(w, d){ w.layerState.siege = copy(d); },
  checksum(w){ return sumOf(siegeLayer.serialize(w)); },
};

// the portals plugin's seams (world map Task 2, fix round 1, R2; Task 3,
// R1), set by that plugin's onCreate (absent without it: nobody is parked,
// nobody is in transit):
//   w.parked(seat)       a hero parked at a portal is off the board but not
//                        gone, so it is present for the siege's end;
//   w.portalsLeave(seat) the seat fell: no longer parked, no longer in
//                        transit (its truce over);
//   w.transit(seat)      the seat came in by paid transit.
const NOT_PARKED = Object.freeze({ parked: () => false, portalsLeave: () => undefined, transit: () => false });
const portalsSeam = (w, name) => (typeof w[name] === "function" ? w[name] : NOT_PARKED[name]);
const present = (w, h) => h.alive || portalsSeam(w, "parked")(h.id);

// true when someone other than the owner is in the owned maze (alive, or
// parked at a portal)
function siegeOn(w){
  return w.mode === "owned" && w.heroes.some(h => present(w, h) && h.id !== w.ownerSeat);
}

// the siege layer when this world is owned, else null
const owned = w => (w.mode === "owned" ? st(w) : null);

// the siege layer for a seat's "in" in owned, else null (the core's
// default then): an attacker always; the owner only with its re-enter
// marker (eaten or dead by deadMs; spec §2.2 "the eaten owner may come in
// again"). The relay's reference replay sends the owner "out" then "in" at
// tick 0 (net seat start); a never-eaten owner has no marker, so that pair
// stays the core's default and the owner stays where the snapshot has it.
const entering = (w, seat) => {
  const s = owned(w);
  return s && (seat !== w.ownerSeat || s.reenter[seat] === 1) ? s : null;
};

// an attack is on: some hero other than the owner is alive in the maze
// (spec §7.1, net §6.7 "При нападение"). Read once, when a seat goes away:
// that decides whether the away is the siege's (stays in, deadMs) or the
// core's default (off the scene), and the decision holds until back.
const attackOn = w => w.heroes.some((h, i) => i !== w.ownerSeat && h.alive);

// the owner back from the core's away (no attack then, no marker): the
// core's back puts it on again; any other back is the siege's
const ownerBackPlain = (w, seat) => {
  const s = owned(w);
  return !!s && seat === w.ownerSeat && s.away[seat] === -1 && s.reenter[seat] === 0;
};

// What each seat event does once a siege state took it (state machine Task
// 12, the old hooks' bodies after their guard, the writes in the same
// order); s is the siege layer, the event's state made sure it is there.
const SEAT = {
  in(w, s, seat){
    const h = w.heroes[seat], [x, y] = w.entrySpot(seat);
    // a new life: every per-life field as the core's newHero has it
    h.x = x * w.SCALE; h.y = y * w.SCALE; h.h = 0; h.want = 0;
    h.alive = true; h.moving = false; h.rest = 0; h.inWall = 0;
    h.pow = 0; h.deadTo = null; h.lastTurnDir = -1; h.camTarget = 0;
    h.hp = w.numbers.HERO_HP;
    s.reenter[seat] = 0;
    if (seat !== w.ownerSeat){ s.eaten[seat] = 0; s.on = 1; }
    s.shield[seat] = w.tick + w.numbers.SHIELD_TICKS;
    s.away[seat] = -1;
  },
  // a parked seat that goes out is gone: fall leaves the portals' state
  out(w, s, seat){ fall(w, s, seat); },
  away(w, s, seat){
    if (w.heroes[seat].alive && s.away[seat] === -1) s.away[seat] = w.tick;
  },
  back(w, s, seat){ s.away[seat] = -1; },
};

// The checks the seat states name (pure: they only read). The subject is
// the seats layer's {hero, seat, kind}:
//   seatEnters      the siege's "in": entering(w, seat);
//   attackOn        an attack is on (above);
//   ownerBackPlain  the owner back from the core's away (above).
const seatChecks = {
  seatEnters:     (w, o) => entering(w, o.seat) !== null,
  attackOn:       (w) => attackOn(w),
  ownerBackPlain: (w, o) => ownerBackPlain(w, o.seat),
};

// a hero's death in the siege (out, exit, eaten, away past deadMs): off the
// scene; an attacker loses its counter and its flags, the owner keeps its
// flags (it goes on as commander)
function fall(w, s, seat){
  const h = w.heroes[seat];
  h.alive = false; h.moving = false;
  s.away[seat] = -1;
  portalsSeam(w, "portalsLeave")(seat);
  if (seat === w.ownerSeat) return;
  s.eaten[seat] = 0;
  for (let i = 0; i < s.flags.length; i++) if (s.flags[i] === seat) s.flags[i] = -1;
}

// siegeFlag's flag by "the hero is a paid transit" (R1): a transit gets the
// tower's energizer but never its flag
const PLANT = {
  true:  () => undefined,
  false: (s, i, seat) => { s.flags[i] = seat; },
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

// a foreign hero who has eaten enough and holds every flag takes the maze
// (spec §7.1 "Победа"): the first such seat by number
function win(w, s){
  for (let seat = 0; seat < w.heroes.length; seat++){
    const h = w.heroes[seat];
    if (!h.alive || seat === w.ownerSeat || s.eaten[seat] < s.need) continue;
    // a transit never takes the maze, not even by dots alone on a map with
    // no towers (world map Task 3, owner's ruling): the portals seam
    if (portalsSeam(w, "transit")(seat) === true) continue;
    if (!s.flags.every(f => f === seat)) continue;
    w.ownerSeat = seat;
    // the new owner starts with no orders: each template cleared through
    // w.tplSet, so onTplSet drops that ghost's order too (ghost-orders)
    for (let i = 0; i < w.tpl.length; i++) w.tplSet(i, null);
    s.eaten.fill(0);
    w.msg = "siege.mazeTaken"; w.msgArgs = null;
    w.out.push({ k: "owner", seat });
    return;
  }
}

// the siege is over (spec §2.6.3, §7.1 "Край на нападението"): the maze
// goes back whole to its owner
function endSiege(w, s){
  w.dots = new Set(w.cq.start.dots);
  s.dotBack = [];
  s.towerBack.fill(-1);
  s.flags.fill(w.ownerSeat);
  s.on = 0;
}

const hooks = {
  // own and owned:true both end here: the siege starts from nothing
  // (towerBack -1: every tower energizer in place)
  onEnterOwned(w){ if (st(w)) w.layerState.siege = fresh(w); },
  onHeroDie(w, h){
    const s = owned(w);
    if (s){ fall(w, s, h.id); s.reenter[h.id] = 1; }
  },
};

// the machine's methods (contract fn(acc, env, ...args) -> acc, see
// core/machine/methods.js); the numbers come from the rows by config path.
// The timers row (state siegeClock: owned and the layer is there, so st(w)
// is the layer) runs siegeDotsBack, siegeTowersBack, siegeAwayOut, siegeWin,
// siegeEnd in that order, each tick (was the hook onTick).
const methods = {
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
  siegeWin(acc, { world: w }){ win(w, st(w)); return acc; },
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
  // siegeFlag(pow, towerBack): energizers.power, siege.towerBack
  siegeFlag(acc, { world: w, ctx }, pow, towerBack){
    const s = st(w), i = towerAt(w, ctx.key);
    if (!s || i < 0) return acc;
    PLANT[portalsSeam(w, "transit")(ctx.subj.a.id) === true](s, i, ctx.subj.a.id);
    if (s.towerBack[i] === -1){
      ctx.subj.a.pow = pow;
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

export default {
  id: "siege", version: 1,
  layers: [siegeLayer],
  kinds: [],
  tables,
  methods,
  // the state siegeClock (./tables.json): the world has the siege layer;
  // the seat states' checks (seatChecks above)
  checks: { hasSiege: w => st(w) !== null, ...seatChecks },
  templates: [],
  hooks,
};

export { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, AWAY_TICKS, siegeOn };
