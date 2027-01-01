// numbers-table.js — the rows of numbers.js, one per game-balance number
// (split out of numbers.js: artifacts follow-up 2026-11-22, files under 300
// lines; the rows are unchanged). numbers.js explains the fields, loads
// config.json and artifacts.json's common sections, checks every row
// against them and converts the values; this file is only the table, in
// its order (the order is the admin page's and DEFAULTS' key order).
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

// One entry: at = config path, conv = CONV key, min/max/unit in internal units.
const N = (at, conv, min, max, unit, note) => Object.freeze({ at, conv, min, max, unit, note });

export const TABLE = {
  // ---- core (src/core/sim.js)
  KILL_MC:        N("ghosts.default.catchDistance",    "cellPct",       100,   1000,   "mc",    "How close a ghost and a hero must be for a catch."),
  HERO_PACE:      N("hero.speed.base",                 "plain",         200,   2000,   "ms",    "Hero pace at the start: milliseconds per cell (smaller = faster)."),
  HERO_EVERY:     N("hero.speed.progress.every",       "plain",         1,     10000,  "dots",  "The hero gets faster once every this many dots eaten."),
  HERO_BY:        N("hero.speed.progress.by",          "plain",         0,     1000,   "ms",    "How many ms per cell the hero's pace drops at each step."),
  LATE_TURN_MC:   N("hero.lateTurn",                   "cellPct",       0,     999,    "mc",    "How far past an open side entrance a hero may still turn into it (the online press lands a moment late); 0 = only at the centre."),
  EARLY_TURN_MC:  N("hero.earlyTurn",                  "cellPct",       0,     999,    "mc",    "How far before an open side entrance a press turns the hero right away (it moves on to the entrance and turns); 0 = it waits there."),
  SEEN_TURN_MC:   N("hero.seenTurn",                   "cellPct",       0,     5000,   "mc",    "How far past the junction its press was made at a hero may still turn into it (the press carries that junction; this covers the hero's run during the input delay only, never a lag of the drawing); 0 = off."),
  HERO_MIN:       N("hero.speed.progress.min",         "plain",         200,   2000,   "ms",    "The hero's fastest pace (ms per cell)."),
  GHOST_PACE:     N("ghosts.speed.base",               "plain",         200,   2000,   "ms",    "Ghost pace at the start: milliseconds per cell (smaller = faster); its own, not the hero's."),
  GHOST_EVERY:    N("ghosts.speed.progress.every",     "plain",         1,     10000,  "dots",  "Ghosts get faster once every this many dots eaten."),
  GHOST_BY:       N("ghosts.speed.progress.by",        "plain",         0,     1000,   "ms",    "How many ms per cell the ghost pace drops at each step."),
  GHOST_MIN:      N("ghosts.speed.progress.min",       "plain",         200,   2000,   "ms",    "The ghosts' fastest pace (ms per cell)."),
  GSPD_FRT:       N("ghosts.frightened.speed",         "pctMil",        100,   2000,   "‰",     "Ghost speed while frightened (power time), per mille of its own speed."),
  GSPD_DOT:       N("ghosts.onDot.speed",              "pctMil",        100,   2000,   "‰",     "Ghost speed in a cell that still has a dot (when dotSlow is on), per mille of its own speed."),
  RESPAWN_MS:     N("ghosts.default.respawn",          "secMs",         50,    60000,  "ms",    "How long an eaten ghost waits in the nest before it comes back."),
  HPOW:           N("hero.powerSpeed",                 "speedPct",      100,   3000,   "‰",     "Hero speed during power time."),
  RECHARGE_TICKS: N("energizers.recharge",             "secTicks",      20,    72000,  "ticks", "How often a new energizer appears (if there is room)."),
  ENERG_MAX:      N("energizers.max",                  "plain",         0,     50,     "count", "Most random energizers on the map at once; 0 = none appear."),
  COOLDOWN_TICKS: N("conquest.cooldown",               "secTicks",      20,    6000,   "ticks", "Conquest: wait after a failed attempt before the reset."),
  CQ_NEED_PCT:    N("conquest.needPct",                 "plain",         0,     100,    "%",     "Conquest: share of the dots to eat, on top of the 4 flags, to take your maze (0 = the flags alone)."),
  TOWER_RESPAWN:  N("conquest.towerBack",               "secTicks",      20,    72000,  "ticks", "Conquest: how long an eaten flag energizer stays gone before it comes back on the flag cell."),
  WON_NOTICE_MS:  N("conquest.wonNotice",              "secMs",         1000,  60000,  "ms",    "Conquest: how long the fading \"maze conquered\" line stays on screen after a win; the game goes on under it (owner 2026-12-06)."),
  CHASE_MC:       N("ghosts.default.seeDistance",      "cellsMc",       1000,  100000, "mc",    "How far a ghost can see a hero and start the chase."),
  SCT_PERIOD:     N("ghosts.default.huntScatterCycle", "secTicks",      20,    72000,  "ticks", "Length of one hunt+scatter cycle of the ghosts."),
  SCT_WINDOW:     N("ghosts.default.scatter",          "secTicks",      0,     72000,  "ticks", "Scatter part of each cycle, when ghosts do not chase; 0 = never scatter."),
  SEARCH_DEPTH:   N("ghosts.default.searchDepth",      "cells",         1,     98,     "cells", "How far (path steps) a ghost searches when it chases a hero it sees or flees one in scatter; farther cells count as out of reach."),
  DEFEND_MC:       N("ghosts.default.defendDistance",    "cellsMc",       1000,  100000, "mc",    "Owned maze: how far a ghost with no template sees an intruder and goes for it (the default defence)."),
  // ---- the classic ghost's wander (state machine Task 8, the ghostBehavior
  // layer's wanderDot / wanderOpen rows; were the literals 60/85 and 500 + 0..699
  // in sim.js decideGhost)
  WANDER_DOT:     N("ghosts.default.wanderChance.dot",  "plain",         0,     100,    "%",     "A classic ghost that sees no hero, on a cell with a dot: the chance it walks on at once (else it walks on after a rest)."),
  WANDER_OPEN:    N("ghosts.default.wanderChance.open", "plain",         0,     100,    "%",     "The same chance on a cell without a dot."),
  WANDER_REST_MIN:  N("ghosts.default.wanderRest.min",  "pctMil",        0,     10000,  "‰",     "The shortest such rest, per mille of the ghost's own pace (its ms per cell)."),
  WANDER_REST_SPAN: N("ghosts.default.wanderRest.span", "pctMil",        0,     10000,  "‰",     "How much longer the rest may be at random (0 .. span-1 more), per mille of the ghost's own pace."),
  // ---- ghost types (the HUNT and AMBUSH ghost templates)
  GHOST_ROAM:     N("ghosts.default.roam",             "cells",         1,     10,     "cells", "A ghost sent to a point, or an AMBUSH ghost at home, keeps moving within this many path steps of it."),
  HUNT_GSPD:      N("ghosts.hunt.speed",               "pctMil",        100,   2000,   "‰",     "HUNT ghost speed, per mille of its normal speed."),
  RUSH_RANGE:     N("ghosts.rush.range",               "cells",         1,     10,     "cells", "A RUSH ghost speeds up while an attacker is this close (path steps)."),
  RUSH_GSPD:      N("ghosts.rush.speed",               "pctMil",        100,   2000,   "‰",     "RUSH ghost speed near an attacker, per mille of its normal speed."),
  AMBUSH_RANGE:   N("ghosts.ambush.triggerRange",      "cells",         1,     30,     "cells", "How close (path steps) an attacker must come to the AMBUSH ghost to set off the ambush."),
  AMBUSH_ESCAPE:  N("ghosts.ambush.escapeRange",       "cells",         1,     60,     "cells", "The ambush ends when the attacker is farther than this (path steps) from every ghost in it."),
  AMBUSH_REST:    N("ghosts.ambush.rest",              "secTicks",      0,     72000,  "ticks", "How long an AMBUSH ghost waits after an ambush before it can set off another."),
  BAIT_RADAR:     N("ghosts.ambush.baitRadar",         "cells",         1,     30,     "cells", "A foreign hero this close (path steps) to the bait on the floor sets off the ghosts: every living ghost blocks an exit around the bait or chases."),
  PERSONA_AHEAD:  N("ghosts.persona.ahead",            "cells",         1,     30,     "cells", "A chasing ghost's character: the flanker, the cutter and the willful one aim at most this many path steps along a corridor from the hero, and go straight for the hero once this close to it."),
  // ---- the ghosts keep apart (plugin ghost-spread, owner 2026-12-08)
  SPREAD_GAP:     N("ghosts.spread.gap",               "cells",         1,     10,     "cells", "A ghost walking right behind another one, this close or closer in the same lane, slows down until they are apart."),
  SPREAD_GSPD:    N("ghosts.spread.speed",             "pctMil",        100,   1000,   "‰",     "The speed of a ghost that walks right behind another one, per mille of its own speed (it never stops)."),
  SPREAD_SIGHT:   N("ghosts.spread.sight",             "cells",         1,     20,     "cells", "A ghost sees an exit as taken when another ghost walks down it at most this many cells ahead."),
  SPREAD_DETOUR:  N("ghosts.spread.detour",            "cells",         0,     60,     "cells", "A ghost goes round another way instead of following a ghost down a taken exit when that way is at most this many steps longer; 0 = it follows."),
  // ---- spawn (state machine Task 10, the spawn layer src/config/layers/spawn.json;
  // were literals in sim.js spawnGhost, spawnEnerg, killCheck and the start)
  ENERG_TRIES:    N("spawn.energizerTries",            "plain",         1,     10000,  "tries", "How many random cells are tried for one random energizer before giving up until the next time."),
  // ---- bombs (spec 2026-11-18): a dropped bomb's fuse, its blast and flame;
  // the two-thumb drop window. Artifacts T1: what a box gives and the cap
  // went to artifacts.json types.bombs (count, max), the box's return time
  // to artifacts.spawn.every; T8: the boxes on the map (bombs.onMap) are
  // the floor piles, capped by artifacts.spawn.onMap
  BOMB_FUSE:      N("bombs.fuse",                      "secTicks",      1,     6000,   "ticks", "How long a dropped bomb burns before it blows up."),
  BOMB_RANGE:     N("bombs.range",                     "cells",         1,     20,     "cells", "How far the blast reaches in each of the four directions (it stops before a wall)."),
  BOMB_FLAME:     N("bombs.flame",                     "secTicks",      1,     6000,   "ticks", "How long the flame stays on the cells the blast reached."),
  // ---- spawn (continued; the bombs rows above keep their place in the order)
  GHOST_TRIES:    N("spawn.ghostTries",                "plain",         1,     10000,  "tries", "How many random cells are tried for a new or eaten ghost far from the players; none found = no new ghost, the eaten one stays."),
  GSAWN_DIST:     N("spawn.gsawnDist",                 "cells",         0,     50,     "cells", "An eaten ghost goes back to a nest cell no closer than this to a living player (else to any open nest cell)."),
  FAR_DIST:       N("spawn.farDist",                   "cells",         0,     50,     "cells", "A ghost placed at random (an eaten one whose nest has no open way out) appears no closer than this to a living player (steps along the grid)."),
  GHOST_REST_MIN: N("spawn.ghostRest.min",             "secMs",         0,     60000,  "ms",    "A new ghost waits at least this long before it starts to move."),
  GHOST_REST_SPAN: N("spawn.ghostRest.span",           "secMs",         0,     60000,  "ms",    "How much longer it may wait at random (0 .. span-1 ms more)."),
  // ---- the world at the start (src/core/sim.js createWorld; were literals there)
  HERO_RING:      N("spawn.heroRing",                  "cells",         0,     20,     "cells", "Heroes' start spots are searched in square rings around the start, out to this many cells."),
  HERO_GAP:       N("spawn.heroGap",                   "cellPct",       0,     10000,  "mc",    "No two heroes' start spots are closer than this."),
  REL_FIX_1:      N("spawn.release.at1",               "plain",         0,     100000, "dots",  "The first extra ghost is released after this many dots eaten."),
  REL_FIX_2:      N("spawn.release.at2",               "plain",         0,     100000, "dots",  "The second extra ghost is released after this many dots eaten."),
  REL_FIX_3:      N("spawn.release.at3",               "plain",         0,     100000, "dots",  "The third extra ghost is released after this many dots eaten."),
  REL_FIX_N:      N("spawn.release.count",             "plain",         0,     16,     "count", "How many ghosts each release adds."),
  GHOSTS_MAX_FIX: N("ghosts.max",                      "plain",         1,     16,     "count", "Most ghosts at once."),
  GHOST_PER_HEROES: N("ghosts.perHeroes",              "plain",         1,     16,     "heroes", "One more start ghost for every this many heroes (up to ghosts.max)."),
  GHOSTS_START_FIX: N("ghosts.start",                  "plain",         0,     16,     "count", "Ghosts at the start for one hero."),
  GHOSTS_OWNED:   N("ghosts.owned",                    "plain",         0,     16,     "count", "Ghosts a maze has once it is yours (up to ghosts.max); missing ones come out of the nest."),
  // ---- eating rules (src/config/layers/interaction.json, machine/methods.js)
  SCORE_DOT:      N("score.dot",                       "plain",         0,     100000, "points", "Points for eating a dot."),
  SCORE_ENERG:    N("score.energizer",                 "plain",         0,     100000, "points", "Points for eating an energizer (or taking a tower)."),
  SCORE_GHOST:    N("score.ghost",                     "plain",         0,     100000, "points", "Points for eating a frightened (or, in a siege, a normal) ghost."),
  POW_MS:         N("energizers.power",                "secMs",         500,   60000,  "ms",    "Power time after eating an energizer (tower energizer in conquest)."),
  POW_SHORT_MS:   N("energizers.shortPower",           "secMs",         500,   60000,  "ms",    "Conquest: power time after a random (non-tower) energizer."),
  // ---- siege (src/plugins/siege/index.js)
  NEED_PCT:       N("siege.needPct",                   "plain",         0,     100,    "%",     "Share of the dots an attacker must eat, on top of every flag, to take a maze (0 = the flags alone)."),
  DOT_BACK:       N("siege.dotBack",                   "secTicks",      20,    72000,  "ticks", "How long an eaten dot stays gone before it comes back."),
  TOWER_BACK:     N("siege.towerBack",                 "secTicks",      20,    72000,  "ticks", "How long a taken tower energizer stays gone before it comes back."),
  ATTACK_COOL:    N("siege.attackCool",                "secMs",         0,     600000, "ms",    "Wait before the same maze can be attacked again (0 = none)."),
  SHIELD_TICKS:   N("siege.shield",                    "secTicks",      1,     6000,   "ticks", "Short safe time for a hero right after entering a maze."),
  // ---- spawn shield (src/plugins/spawn-shield/index.js)
  SPAWN_SHIELD:   N("spawn.shield",                    "secTicks",      0,     6000,   "ticks", "Safe time (blinking, see-through) after every entry and respawn: nobody catches the hero, the hero catches nobody (0 = off)."),
  GATE_OPEN:      N("gates.open",                      "secTicks",      0,     200,    "ticks", "A portal's rings turn this long before the first one comes out (0 = the portals are off: everyone appears as on a map without a centre portal)."),
  GATE_GAP:       N("gates.gap",                       "secTicks",      1,     200,    "ticks", "Time between two that come out of the same portal, one after another."),
  GATE_HOLD:      N("gates.hold",                      "secTicks",      0,     600,    "ticks", "A portal stays on this long after the last one came out."),
  GATE_MAX_WAIT:  N("gates.maxWait",                   "secTicks",      0,     1200,   "ticks", "A ghost waits at most this long for the heroes at the centre portal to be safe or gone; then it comes out."),
  GATE_BURST:     N("gates.burst",                     "secTicks",      0,     200,    "ticks", "The plasma bursts this long before each one comes out (the warning)."),
  GATE_NEAR:      N("gates.near",                      "cells",         0,     30,     "cells", "Picture only: the centre portal turns on when a living hero is this close (path steps)."),
  GATE_FAR:       N("gates.far",                       "cells",         0,     30,     "cells", "Picture only: the centre portal, when on, goes off when every hero is farther than this (path steps)."),
  GATE_EDGE_NEAR: N("gates.edgeNear",                  "cells",         0,     30,     "cells", "Picture only: an edge portal turns on when a living hero is this close (path steps): early enough to be fully open when the fastest hero gets there."),
  GATE_EDGE_FAR:  N("gates.edgeFar",                   "cells",         0,     30,     "cells", "Picture only: an edge portal that is on goes off when every hero is farther than this (path steps)."),
  GATE_CLEAR:     N("gates.clear",                     "cells",         0,     30,     "cells", "No ghost comes out while an unshielded hero is this close to the centre portal (path steps)."),
  AWAY_TICKS:     N("relay.resume",                    "secTicks",      0,     72000,  "ticks", "How long an away player's seat waits before it counts as out — the relay's resume time, in ticks."),
  // ---- relay (net-server.js)
  LAG_CUT:        N("relay.lagCut",                    "secMs",         0,     60000,  "ms",    "A seat that holds the others back this long is cut; 0 = never cut."),
  RESUME_MS:      N("relay.resume",                    "secMs",         0,     300000, "ms",    "How long a vanished player's seat waits for them; 0 = it frees at once."),
  VACATE_MS:      N("relay.vacate",                    "secMs",         0,     604800000, "ms", "How long a square waits for its owner once its maze stands empty or the owner is away, then it is freed; 0 = never freed (owner 2026-12-05: a maze never disappears)."),
  PAUSE_HOLD:     N("relay.pauseHold",                 "secMs",         1000,  50000,  "ms",    "A player whose game is hidden (phone locked, another app) holds the others at most this long, then they play on without them; stays under the 60 s after which a waiting game gives up (owner 2026-12-05)."),
  // seat states Task 2: the client's way back to its seat (relay-back.js)
  // waits backFirst, doubling each try up to backMax, and never gives up
  BACK_FIRST:     N("relay.backFirst",                 "secMs",         100,   60000,  "ms",    "A player who lost the connection tries to come back after this long; each further try waits twice as long, up to the most below."),
  BACK_MAX:       N("relay.backMax",                   "secMs",         100,   600000, "ms",    "The longest wait between two tries to come back to the game."),
  // seat states Task 4: the page reopens my maze after a refused return at
  // most once per reopenGap (session-hooks.js), so a refusal cannot loop
  REOPEN_GAP:     N("relay.reopenGap",                 "secMs",         1000,  600000, "ms",    "After the game refuses a return to a seat, the page opens your maze again at most once in this long."),
  // seat states Task 5: the RESUMING status line stays this long once play
  // flows again, then it clears (relay-pump.js)
  LINE_KEEP:      N("relay.lineKeep",                  "secMs",         500,   60000,  "ms",    "After the game plays on again, the RESUMING line stays on screen this long, then it clears."),
  XC_HOLD:        N("relay.xcHold",                    "secMs",         1000,  600000, "ms",    "An owner command a player holds this long without playing it is dropped."),
  // ---- world map (relay-store.cjs, the relay's world and wallets)
  WORLD_FLUSH_MS: N("world.flush",                     "secMs",         100,   60000,  "ms",    "How often the relay writes the world to its data file."),
  WALLET_LEDGER_KEEP: N("wallet.ledgerKeep",           "plain",         1,     10000,  "entries", "Wallet ledger entries kept per player."),
  WALLET_EARN_MAX: N("wallet.earnMax",                 "plain",         1,     1000000000, "points", "The most points one stay in a maze may add to a wallet (a page reports its own score)."),
  WALLET_RATE_MAZE: N("wallet.rate.maze-28x31-portals",  "plain",      1,     200,    "%",     "What the score made in a maze on the classic 28x31 map is worth in the wallet, in % of the score."),
  WALLET_RATE_WEAVE: N("wallet.rate.weave-50x70-portals", "plain",     1,     200,    "%",     "What the score made in a maze on the big 50x70 map is worth in the wallet, in % of the score (it has 3.6 times the dots)."),
  TRANSIT_FEE:    N("transit.fee",                     "plain",         0,     100000, "points", "Default points a transit pays to enter another player's maze."),
  TRANSIT_FEE_MIN: N("transit.feeMin",                 "plain",         0,     100000, "points", "The lowest transit fee a maze may ask."),
  TRANSIT_FEE_MAX: N("transit.feeMax",                 "plain",         0,     100000, "points", "The highest transit fee a maze may ask."),
  TRANSIT_FEE_STEP: N("transit.feeStep",               "plain",         1,     1000,   "points", "One step of the owner's fee slider."),
  // economy T1 (economy spec 2026-11-21): missions and the shop
  MISSION_EVERY_MS: N("mission.every",                 "secMs",         5000,  3600000, "ms",     "How often the relay may place a mission package."),
  MISSION_MAX_OPEN: N("mission.maxOpen",               "plain",         0,     50,     "missions", "Most missions alive at once."),
  MISSION_DIST_MIN: N("mission.distMin",               "plain",         1,     20,     "squares", "Fewest squares from the package to its destination."),
  MISSION_DIST_MAX: N("mission.distMax",               "plain",         1,     20,     "squares", "Most squares from the package to its destination."),
  MISSION_PER_SQUARE: N("mission.perSquare",           "plain",         0,     100000, "points", "Reward per square of distance for a delivered package."),
  MISSION_DEADLINE_MS: N("mission.deadline",           "secMs",         30000, 7200000, "ms",     "Life of a mission; at this time after spawn it ends wherever it is."),
  SHOP_RESCUE_PRICE: N("shop.rescuePrice",             "plain",         0,     100000, "points", "Price of one rescue in the shop."),
  SHOP_RESCUE_MAX: N("shop.rescueMax",                 "plain",         0,     9,      "rescues", "Most rescues a player may hold at once."),
  // ---- market T1 (market spec 2026-12-09): the swap fee, in percent of the taken item's price
  MARKET_FEE_PCT: N("market.feePct",                   "plain",         0,     100,    "%",      "Fee on a swap, in percent of the price of the item taken."),
  MARKET_FEE_STEP_PCT: N("market.feeStepPct",          "plain",         0,     100,    "%",      "How much the fee drops for each maze the player holds."),
  MARKET_FEE_MIN_PCT: N("market.feeMinPct",            "plain",         0,     100,    "%",      "The lowest fee, however many mazes the player holds."),
  MARKET_COURIER_MAX: N("market.courierMax",         "plain",         0,     50,     "missions", "Most courier missions one player has open at once."),
  // ---- artifacts T1 (artifacts spec 2026-11-22 §6.1; src/config/artifacts.json)
  ART_SPAWN_EVERY: N("artifacts.spawn.every",          "secTicks",      20,    72000,  "ticks", "How often a new artifact appears in the maze (if there is room)."),
  ART_ON_MAP:     N("artifacts.spawn.onMap",           "plain",         0,     50,     "count", "Most artifacts on the floor of a maze at once; 0 = none appear."),
  HERO_HP:        N("artifacts.hero.hp",               "plain",         1,     100,    "hp",    "A hero's life points at the start."),
  HERO_HP_MAX:    N("artifacts.hero.hpMax",            "plain",         1,     100,    "hp",    "Most life points a hero can have."),
  BOMB_SHIELD_DAMAGE: N("artifacts.bomb.damage",       "plain",         0,     100,    "hp",    "Life points a bomb's blast takes from a shield."),
  BOMB_KILLS:     N("artifacts.bomb.killsHero",        "flag",          0,     1,      "0/1",   "1: a bomb's blast kills a hero without a shield at once; 0: it takes life points like a shot."),
  // world-map Task 11: the page's world map, screen pixels per square
  // owner 2026-12-09: a click shows it was taken (a spinner) until the answer
  WAIT_MAX:       N("wait.maxMs",                      "plain",         1000,  60000,  "ms",    "A spinner (a placed bait, a purchase, a maze loading) stops by itself after this long if no answer came."),
  WAIT_PAINT:     N("wait.paintMs",                    "plain",         0,     1000,   "ms",    "A picked maze: its building starts once the LOADING poster is on the screen, or after this long in a tab no one sees."),
  WAIT_MAZE_FRAMES: N("wait.mazeFrames",               "plain",         1,     60,     "count", "A picked maze: how many of its pictures are drawn under the LOADING poster before the poster goes."),
  MARKET_WAIT_MS: N("wait.marketMs",                   "plain",         1000,  60000,  "ms",    "Market T7: how long a step onto a market waits for the relay's answer before it counts as refused and the player goes home."),
  WAIT_SPIN:      N("wait.spinMs",                     "plain",         200,   5000,   "ms",    "How long a spinner takes for one turn."),
  WORLDMAP_CELL_PX: N("worldMap.cell",                 "plain",         4,     200,    "px",    "The world map on the page: screen pixels per square."),
  WORLDMAP_PULSE_MS: N("worldMap.pulseMs",             "plain",         200,   5000,   "ms",    "The world map: one pulse of the red frame on a maze under attack."),
  WORLDMAP_PING_MS: N("worldMap.pingMs",               "plain",         300,   5000,   "ms",    "The world map: one ring spreading from my square, so I see where I am."),
  WORLDMAP_GOAL_MS: N("worldMap.goalMs",               "plain",         300,   5000,   "ms",    "The world map: one pulse of the rings round the maze my package goes to."),
  WORLDMAP_FRAME_PX: N("worldMap.framePx",             "plain",         1,     8,      "px",    "The world map: thickness of the attack and viewing frames."),
  EVENT_LOG_SHOW_MS: N("eventLog.show",               "secMs",         1000,  30000,  "ms",    "The event log (bottom-left of the maze): how long one line stays on screen (owner 2026-12-08: 4-5 s)."),
  EVENT_LOG_FADE_MS: N("eventLog.fadeMs",             "plain",         0,     5000,   "ms",    "The event log: the fade at the end of a line's time."),
  EVENT_LOG_DOTS_STEP: N("eventLog.dotsStep",       "plain",         1,     100,    "%",     "The event log: a line each time this many more percent of the dots are eaten (owner 2026-12-08: the dots left the top of the maze)."),
  EVENT_LOG_MAX:     N("eventLog.max",                "plain",         1,     20,     "lines", "The event log: most lines at once; a new one pushes the oldest out."),
  // ---- maze tempo (spec 2026-12-06): every maze has a speed percent for
  // heroes and ghosts — the map's base times the owner's slider. A base row's
  // path ends with the map's name (src/config/tempo.js finds it by that).
  TEMPO_BASE_MAZE: N("tempo.base.maze-28x31-portals", "plain",      50,    200,    "%",     "Maze tempo: the base speed of a maze on the classic 28x31 map, in % of the normal speed."),
  TEMPO_BASE_WEAVE: N("tempo.base.weave-50x70-portals", "plain",        50,    200,    "%",     "Maze tempo: the base speed of a maze on the big 50x70 map, in % of the normal speed."),
  TEMPO_MIN:      N("tempo.min",                       "plain",         10,    100,    "%",     "The slowest an owner may set the maze's tempo slider."),
  TEMPO_MAX:      N("tempo.max",                       "plain",         100,   300,    "%",     "The fastest an owner may set the maze's tempo slider."),
  TEMPO_STEP:     N("tempo.step",                      "plain",         1,     50,     "%",     "The tempo slider moves in steps of this many percent."),
  TEMPO_COUNTDOWN: N("tempo.countdown",                "secTicks",      0,     1200,   "ticks", "After the owner changes the tempo, everyone in the maze sees a countdown this long before the speed changes."),
  TEMPO_COOLDOWN: N("tempo.cooldown",                  "secMs",         0,     3600000, "ms",   "An owner may change the tempo of a maze at most once in this long."),
  // ---- owner command limits (ghost-route / ghost-patrol {k:"tpl"} checks)
  ROUTE_MIN:      N("commands.route.minPoints",        "plain",         2,     100,    "points", "A PATROL route has at least this many points."),
  ROUTE_MAX:      N("commands.route.maxPoints",        "plain",         2,     100,    "points", "A PATROL route has at most this many points."),
  CMD_RANGE_MIN:  N("commands.range.min",              "plain",         1,     100,    "cells", "The smallest detect range an owner may give a GUARD or PATROL ghost (path steps)."),
  CMD_RANGE_MAX:  N("commands.range.max",              "plain",         1,     100,    "cells", "The largest detect range an owner may give a GUARD or PATROL ghost (path steps)."),
  CMD_RANGE_DEF:  N("commands.range.default",          "plain",         1,     100,    "cells", "The detect range every GUARD / PATROL order from the panel uses (path steps)."),
  GUARD_HALF:     N("commands.guard.half",             "plain",         1,     20,     "cells", "A GUARD area is this many cells on each side of the cell the owner taps."),
  PATROL_AREA:    N("commands.patrol.area",            "plain",         1,     20,     "cells", "The panel's PATROL order: the ghosts walk among the cells within this many path steps of the cell the owner taps."),
  POSITION_SPREAD: N("commands.position.spread",       "plain",         1,     20,     "cells", "The panel's POSITION order: each picked ghost heads for its own cell around the tapped one, at most this many path steps along a corridor from it."),
  POSITION_GAP:   N("commands.position.gap",           "plain",         1,     20,     "cells", "The panel's POSITION order: when more ghosts are picked than the tapped cell has corridors, the others take cells around it at least this many path steps from every other one."),
  PLAN_FADE:      N("commands.plan.fadeAlpha",         "plain",         0,     100,    "%",     "The command panel's small plan: how opaque the ghosts not picked are."),
  PLAN_HERO_R:    N("commands.plan.heroR",             "plain",         10,    100,    "%",     "The small plan: a hero dot's radius, in % of a cell."),
  PLAN_ME_R:      N("commands.plan.meR",               "plain",         10,    150,    "%",     "The small plan: my own hero dot's radius, in % of a cell."),
  PLAN_GHOST:     N("commands.plan.ghostSize",         "plain",         10,    100,    "%",     "The small plan: a ghost square's side, in % of a cell."),
  PLAN_RING_GAP:  N("commands.plan.ringGap",           "plain",         0,     100,    "%",     "The small plan: how far a hero's ours / foreign ring sits past its dot, in % of a cell."),
  PLAN_ICON:      N("commands.plan.iconSize",          "plain",         10,    300,    "%",     "The small plan: a hero icon's half size (house, arrows, swords), in % of the dot's radius."),
  PLAN_ROUTE_R:   N("commands.plan.routeR",            "plain",         2,     30,     "px",    "The small plan: the radius of a route point's numbered disc, in screen (CSS) px."),
  PLAN_ROUTE_FONT: N("commands.plan.routeFont",        "plain",         5,     30,     "px",    "The small plan: the size of a route point's number, in screen (CSS) px."),
  PLAN_ROUTE_COVER: N("commands.plan.routeCover",      "plain",         35,    100,    "%",     "The small plan: a route disc's least radius, in % of a cell (it covers the route plugin's own ring on big cells)."),
  PLAN_TOWER:     N("commands.plan.tower",             "plain",         30,    150,    "%",     "The small plan: a siege tower's radius, in % of a cell (a hero dot is 45)."),
  PLAN_PATH_ALPHA: N("commands.plan.pathAlpha",       "plain",         10,    100,    "%",     "The small plan: how opaque a ghost's route is, drawn along the maze's corridors."),
  PLAN_PATH_DASH: N("commands.plan.pathDash",          "plain",         10,    100,    "%",     "The small plan: the dash of a ghost's route line, in % of a cell."),
  PLAN_WAIT_RING: N("commands.plan.waitRing",          "plain",         30,    200,    "%",     "The small plan: the spinning ring on a tapped cell while the order or the bait waits to show, its radius in % of a cell."),
  PLAN_WAIT_MIN:  N("commands.plan.waitMin",           "plain",         2,     30,     "px",    "The small plan: the spinning ring's least radius, in screen (CSS) px."),
  PANEL_SYNC:     N("commands.panel.syncWait",         "secTicks",      20,    600,    "ticks", "The command panel: how long after a sent order the panel waits before it takes the ghost's order back from the game. Kept above the relay's XC_TTL (2 s) plus a round trip."),
};
