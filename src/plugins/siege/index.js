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
//
// The parts live next to this file (split by job; this file keeps the
// plugin object and the exports): siege-layer (numbers, the layer),
// siege-rules (seams, seat events, fall, win, end), siege-methods (the
// machine's methods and the hooks).
// the siege's interaction rows (./tables.json, state machine Task 6),
// described above (Tasks 13–16)
import tables from "./tables.json" with { type: "json" };
import { NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, SIEGE_SEATS, AWAY_TICKS,
         st, siegeLayer } from "./siege-layer.js";
import { siegeOn, seatChecks } from "./siege-rules.js";
import { hooks, methods } from "./siege-methods.js";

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
