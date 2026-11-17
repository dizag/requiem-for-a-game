// siege — the owned maze under attack (siege spec §7.1, plan Task 12).
// Task 12 laid the ground: the numbers, the `siege` layer and siegeOn(w).
// Task 13 (spec §2.3, §2.4, §7.1): towers are flags, dots come back.
//   siegeTakeTower  enterCell hero tower, mode owned (more specific than
//                   towers' takeTower, which stays as it is for phase A):
//                   the hero's flag goes up on every pass; if the tower
//                   energizer is there (towerBack -1) the hero gets POW_MS
//                   (the owner at its own tower too) and the energizer is
//                   gone until tick + TOWER_BACK. The tower energizer lives
//                   in the layer only (towerBack -1 = there), never in
//                   w.energ: owned keeps the towers out of w.energ as
//                   makeOwned left them (spec §7.1), so the random-energizer
//                   cap and the base eatEnergizer never see it.
//   siegeEatDot     enterCell hero dot, mode owned: the base eatDot, then
//                   the dot is queued [key, tick + DOT_BACK] in eating order;
//                   eaten[seat]++ for attackers only (the owner eats too).
//   onTick          at the start of each owned play tick: due dots back in
//                   dotBack order, then due tower energizers (towerBack -1)
//                   by tower index.
// Task 14 (spec §2.2): hero meets hero is the base rows poweredEatsHero /
//                   heroBlocks (rules/base-rules.js), for every pair and
//                   every mode; the core gives owned its same-tick power
//                   rule (sim.js heroPowState). The entry shield (Task 16)
//                   hangs here as more specific touch hero hero rows with
//                   mode "owned" (spec §7.1: a shielded hero is neither
//                   eaten nor blocks); built in Task 16 (below).
// Task 15 (spec §2.5, §7.1 "Духове срещу герои"): ghosts vs heroes are rows
//                   (event touch, a hero, b ghost), all mode "owned":
//   ghostKillsForeign        alive foreign hero, normal ghost -> killHero
//                            (spec 7: beats ownedTouchForeign's 6)
//   foreignPoweredEatsGhost  the same dims, guard heroPowered, prio 1 ->
//                            eatGhost (the ghost goes to eyes)
//   ownBlocksGhost           alive owner (rel own), normal ghost ->
//                            heroBlock: a wall, with or without power. The
//                            core's moves read it (sim.js heroWall/ghostWall):
//                            the owner stops short, the ghost reverses.
//   Eyes (bState "eyes") still meet the calm ownedTouchOwn/ownedTouchForeign.
//   The patrol's gTpl dim and later clan/toll dims make more specific rows
//   over these without touching them (spec §2.5). The entry shield (Task 16)
//   is the same: a more specific touch hero ghost row for a shielded hero
//   (a dim the core fills from shield[seat]) that does nothing (Task 16).
//   noFright (hook)  true in owned: w.frt is never set there, so neither a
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
//   on           1 = a siege is on: an attacker came in (onSeatIn) and
//                some foreign hero has been alive since; 0 = peace. The
//                end of the siege (below) fires once, when it goes 1 -> 0.
// Task 16 (spec §7.1 "Смърт или излизане на нападател", "Къде влиза
// нападателят"; net §6.7), the seat hooks of every seat in owned; every
// seat outside owned keeps the core's default (classic and phase A do not
// change). "in" is the siege's for an attacker, and for the owner only when
// its hero was eaten (an eaten owner comes back like an attacker); the
// relay's tick-0 "out"+"in" for the owner stays the core's default and
// leaves it where the snapshot has it. The owner's flags are never touched
// by entry or death:
//   onSeatIn     the hero comes in at w.entrySpot(seat) (its start spot or
//                the nearest free cell, core BFS) as a new life (h, want,
//                rest, inWall, lastTurnDir as the core's newHero), alive,
//                standing, pow 0, an attacker's eaten 0, shield[seat] =
//                tick + SHIELD_TICKS, away cleared.
//   onSeatOut    death (fall): alive false, eaten 0, its flags -1. The
//                {k:"exit"} command (core-cmds) reaches this through "out",
//                so leaving counts as death.
//   onHeroDie    a hero the table killed (ghost, powered hero): the same
//                fall; the owner eaten is out (commander mode, the core's
//                killHero already took it off) and its flags stay;
//                reenter[seat] = 1.
//   onSeatAway   while an attack is on (an alive hero other than the
//                owner, read when away starts): the hero stays in the maze,
//                alive, with code 0 (the net zeroes its input) and can be
//                eaten; away[seat] = tick. No attack: the core's default.
//   onSeatBack   away cleared; the hero goes on from where it is (a dead
//                one stays dead). The owner back from the core's away
//                takes the core's default (on again).
//   onTick       a seat still away AWAY_TICKS (deadMs, 10 s) after it went
//                is out: the same fall (net §6.7), reenter[seat] = 1. The
//                relay's RESUME_MS (15 s) is its own timer and stays.
//   Shield rows: dims aShield/bShield ("on" | "off", filled by the core in
//   owned from shield[seat]). touch hero ghost with aShield on (rel
//   foreign, specificity 8 over Task 15's 7) and touch hero hero with any
//   side shielded (specificity 6 over poweredEatsHero 5 / heroBlocks 3) do
//   nothing: the shielded hero is not eaten, eats nobody and blocks nobody.
// Task 17 (spec §2.4, §2.6.3, §7.1 "Победа", "Край на нападението"), both
// at the start of each owned play tick (onTick, after the timers and
// deadMs), in this order:
//   win          the first seat (by number) with an alive foreign hero,
//                eaten[seat] >= need and all four flags its own takes the
//                maze: ownerSeat = seat, every ghost template null, every
//                eaten 0, w.msg "siege.mazeTaken", w.out {k:"owner", seat}.
//                need stays: it is the maze's (cq.start.dots), not the
//                owner's. The old owner, if alive inside, is now foreign
//                (rel is read from ownerSeat) and the siege goes on.
//   end          on is 1 and no foreign hero is alive (all fell, or the
//                winner was the last attacker): every dot back from
//                cq.start.dots, dotBack empty, every tower energizer there
//                (towerBack -1), all four flags the owner's; on = 0. A
//                peace tick does nothing, so the owner's dots eaten in
//                peace come back by dotBack as usual.
// The layer is built in the conquest/owned family (modes ["owned"]: a
// conquest world becomes owned at runtime through `own`, so it carries the
// layer from creation) and is reset by onEnterOwned, the one point both
// `own` and owned:true pass through.
// Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import { towerAt } from "../towers/index.js";
import { DEFAULTS } from "../../config/numbers.js";

// NEED_PCT, DOT_BACK, TOWER_BACK (ticks), ATTACK_COOL (ms), SHIELD_TICKS and
// AWAY_TICKS (deadMs: AWAY_MS 10000 / 50 ms per tick) are balance numbers:
// the plugin reads them from the world (w.numbers, src/config/numbers.js).
// The exports below are the defaults, for importers (relay, tests).
const { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, AWAY_TICKS } = DEFAULTS;
const SIEGE_SEATS = 8;       // structural: shapes the layer, not balance
const TOWERS = 4;

const isInt = Number.isInteger;
const st = w => (w.layerState && w.layerState.siege) || null;

function fresh(w){
  const owner = isInt(w.ownerSeat) ? w.ownerSeat : -1;
  const n = w.cq && w.cq.start ? w.cq.start.dots.length : 0;
  return {
    flags: new Array(TOWERS).fill(owner),
    towerBack: new Array(TOWERS).fill(-1),
    dotBack: [],
    eaten: new Array(SIEGE_SEATS).fill(0),
    need: Math.ceil(w.numbers.NEED_PCT * n / 100),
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
        !intArr(d.flags, TOWERS, v => v >= -1 && v < SIEGE_SEATS) ||
        !intArr(d.towerBack, TOWERS, v => v >= -1) ||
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

// true when someone other than the owner is in the owned maze
function siegeOn(w){
  return w.mode === "owned" && w.heroes.some(h => h.alive && h.id !== w.ownerSeat);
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

// a hero's death in the siege (out, exit, eaten, away past deadMs): off the
// scene; an attacker loses its counter and its flags, the owner keeps its
// flags (it goes on as commander)
function fall(w, s, seat){
  const h = w.heroes[seat];
  h.alive = false; h.moving = false;
  s.away[seat] = -1;
  if (seat === w.ownerSeat) return;
  s.eaten[seat] = 0;
  for (let i = 0; i < s.flags.length; i++) if (s.flags[i] === seat) s.flags[i] = -1;
}

// a foreign hero who has eaten enough and holds every flag takes the maze
// (spec §7.1 "Победа"): the first such seat by number
function win(w, s){
  for (let seat = 0; seat < w.heroes.length; seat++){
    const h = w.heroes[seat];
    if (!h.alive || seat === w.ownerSeat || s.eaten[seat] < s.need) continue;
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
  // spec §7.1: in owned the ghosts never panic (the owner's power included)
  noFright(w){ return w.mode === "owned"; },
  // own and owned:true both end here: the siege starts from nothing
  // (towerBack -1: every tower energizer in place)
  onEnterOwned(w){ if (st(w)) w.layerState.siege = fresh(w); },
  onTick(w){
    const s = owned(w);
    if (!s) return;
    const q = s.dotBack;
    let n = 0;
    while (n < q.length && q[n][1] <= w.tick){ w.dots.add(q[n][0]); n++; }
    if (n) q.splice(0, n);
    for (let i = 0; i < s.towerBack.length; i++)
      if (s.towerBack[i] !== -1 && s.towerBack[i] <= w.tick) s.towerBack[i] = -1;
    for (let seat = 0; seat < s.away.length; seat++)
      if (s.away[seat] !== -1 && w.tick - s.away[seat] >= w.numbers.AWAY_TICKS && w.heroes[seat]){
        fall(w, s, seat);
        s.reenter[seat] = 1;
      }
    win(w, s);
    if (s.on === 1 && !siegeOn(w)) endSiege(w, s);
  },
  onSeatIn(w, seat){
    const s = entering(w, seat);
    if (!s) return false;
    const h = w.heroes[seat], [x, y] = w.entrySpot(seat);
    // a new life: every per-life field as the core's newHero has it
    h.x = x * w.SCALE; h.y = y * w.SCALE; h.h = 0; h.want = 0;
    h.alive = true; h.moving = false; h.rest = 0; h.inWall = 0;
    h.pow = 0; h.deadTo = ""; h.lastTurnDir = -1; h.camTarget = 0;
    s.reenter[seat] = 0;
    if (seat !== w.ownerSeat){ s.eaten[seat] = 0; s.on = 1; }
    s.shield[seat] = w.tick + w.numbers.SHIELD_TICKS;
    s.away[seat] = -1;
    return true;
  },
  onSeatOut(w, seat){
    const s = owned(w);
    if (!s) return false;
    fall(w, s, seat);
    return true;
  },
  onSeatAway(w, seat){
    const s = owned(w);
    if (!s || !attackOn(w)) return false;      // no attack: the core's away
    if (w.heroes[seat].alive && s.away[seat] === -1) s.away[seat] = w.tick;
    return true;
  },
  onSeatBack(w, seat){
    const s = owned(w);
    if (!s) return false;
    // the owner back from the core's away (no attack then, no marker): the
    // core's back puts it on again; any other back leaves the hero as it is
    if (seat === w.ownerSeat && s.away[seat] === -1 && s.reenter[seat] === 0) return false;
    s.away[seat] = -1;
    return true;
  },
  onHeroDie(w, h){
    const s = owned(w);
    if (s){ fall(w, s, h.id); s.reenter[h.id] = 1; }
  },
};

const actions = {
  siegeFlag(w, ctx){
    const s = st(w), i = towerAt(w, ctx.key);
    if (!s || i < 0) return;
    s.flags[i] = ctx.hero.id;
    if (s.towerBack[i] === -1){
      ctx.hero.pow = w.numbers.POW_MS;
      s.towerBack[i] = w.tick + w.numbers.TOWER_BACK;
    }
  },
  // after the base eatDot (fired only when the dot is there)
  siegeDotBack(w, ctx){
    const s = st(w);
    if (!s) return;
    s.dotBack.push([ctx.key, w.tick + w.numbers.DOT_BACK]);
    if (ctx.hero.id !== w.ownerSeat) s.eaten[ctx.hero.id]++;
  },
};

export default {
  id: "siege", version: 1,
  dims: ["aShield", "bShield"],
  layers: [siegeLayer],
  kinds: [],
  rules: [
    { id: "siegeTakeTower", when: { event: "enterCell", a: "hero", b: "tower", mode: "owned" },
      then: [["siegeFlag", {}]] },
    { id: "siegeEatDot", when: { event: "enterCell", a: "hero", b: "dot", mode: "owned" },
      then: [["eatDot", {}], ["siegeDotBack", {}]] },
    { id: "ghostKillsForeign",
      when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal",
              mode: "owned", rel: "foreign" },
      then: [["killHero", {}]] },
    { id: "foreignPoweredEatsGhost", guard: "heroPowered", prio: 1,
      when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal",
              mode: "owned", rel: "foreign" },
      then: [["eatGhost", {}]] },
    { id: "ownBlocksGhost",
      when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal",
              mode: "owned", rel: "own" },
      then: [["heroBlock", {}]] },
    // Task 16: the entry shield (specificity 8 over ghostKillsForeign and
    // foreignPoweredEatsGhost; only an attacker ever has a shield)
    { id: "shieldedForeignPassesGhost",
      when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal",
              mode: "owned", rel: "foreign", aShield: "on" },
      then: [] },
    // specificity 6 over poweredEatsHero (5) and heroBlocks (3)
    { id: "shieldedPassesHero",
      when: { event: "touch", a: "hero", b: "hero", mode: "owned", aShield: "on", bShield: "off" },
      then: [] },
    { id: "passesShieldedHero",
      when: { event: "touch", a: "hero", b: "hero", mode: "owned", aShield: "off", bShield: "on" },
      then: [] },
    { id: "shieldedPassShielded",
      when: { event: "touch", a: "hero", b: "hero", mode: "owned", aShield: "on", bShield: "on" },
      then: [] },
  ],
  actions,
  templates: [],
  hooks,
};

export { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, AWAY_TICKS, siegeOn };
