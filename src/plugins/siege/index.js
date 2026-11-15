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
//                   eaten nor blocks); nothing of it is built yet.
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
//   (a dim the core fills from shield[seat]) that does nothing.
//   noFright (hook)  true in owned: w.frt is never set there, so neither a
//                    random energizer nor a tower's power (siegeFlag)
//                    frightens the ghosts; the rows decide per hero. The
//                    "frightened ghost" look is the adapter's (frightFor).
//   flags[i]     seat holding tower i's flag (-1 = none); owner at start
//   towerBack[i] tick tower i comes back (-1 = not coming back)
//   dotBack      [[key, tick], ...]: eaten dots and the tick each returns
//   eaten[seat]  dots each seat has eaten in this siege
//   need         dots an attacker must eat: ceil(NEED_PCT% of start dots)
//   shield[seat] shield ticks left per seat
// The layer is built in the conquest/owned family (modes ["owned"]: a
// conquest world becomes owned at runtime through `own`, so it carries the
// layer from creation) and is reset by onEnterOwned, the one point both
// `own` and owned:true pass through.
// Pure: no DOM, no Math.random, no time.
import { sumOf } from "../../core/hash.js";
import { POW_MS } from "../../core/rules/base-rules.js";
import { towerAt } from "../towers/index.js";

const NEED_PCT = 75;
const DOT_BACK = 400;        // ticks
const TOWER_BACK = 600;      // ticks
const ATTACK_COOL = 30000;   // ms
const SHIELD_TICKS = 60;
const SIEGE_SEATS = 8;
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
    need: Math.ceil(NEED_PCT * n / 100),
    shield: new Array(SIEGE_SEATS).fill(0),
  };
}

function copy(s){
  return {
    flags: s.flags.slice(), towerBack: s.towerBack.slice(),
    dotBack: s.dotBack.map(e => [e[0], e[1]]),
    eaten: s.eaten.slice(), need: s.need, shield: s.shield.slice(),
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
        !intArr(d.shield, SIEGE_SEATS, v => v >= 0))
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
  },
};

const actions = {
  siegeFlag(w, ctx){
    const s = st(w), i = towerAt(w, ctx.key);
    if (!s || i < 0) return;
    s.flags[i] = ctx.hero.id;
    if (s.towerBack[i] === -1){
      ctx.hero.pow = POW_MS;
      s.towerBack[i] = w.tick + TOWER_BACK;
    }
  },
  // after the base eatDot (fired only when the dot is there)
  siegeDotBack(w, ctx){
    const s = st(w);
    if (!s) return;
    s.dotBack.push([ctx.key, w.tick + DOT_BACK]);
    if (ctx.hero.id !== w.ownerSeat) s.eaten[ctx.hero.id]++;
  },
};

export default {
  id: "siege", version: 1,
  dims: [],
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
  ],
  actions,
  templates: [],
  hooks,
};

export { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, siegeOn };
