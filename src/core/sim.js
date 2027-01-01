// src/core/sim.js — the old legacy-core.js as an ES module, the coordinator
// of one maze: createWorld builds the world from the parts in src/core/sim/
// (options, layout, rng, keys, walls, actors, deaths, step, cells-at, spots,
// commands, snap, harness) in a fixed order. Game logic is the old core's; since B0 Task 3 the world state
// lives in layers (src/core/layers/*, spec §6) and w.dots, w.heroes, w.cq…
// are get/set accessors into them (registry.js installs the facade).
/* =====================================================================
   legacy-core.js — v3 ЯДРО (Фаза 1 на PLAN-lockstep.md)
   Детерминистична симулация: фиксиран tick 20 Hz (50 ms = 10 substep
   по 5 ms), fixed-point мили-клетки (1000 mc = 1 клетка), integer-успи,
   НИКАКЪВ Math.hypot / float умножение в логиката, без DOM, без Date.now.

   N-игрович (не "само 2"): героите са масив с произволна дължина.
   Екземпляр = createWorld({seed, nHeroes}). Един input-frame е масив
   от кодове [hero0..heroN]; код: 0 няма, 1 = завей наляво, 2 = надясно,
   3 = двоен натисък = незабавен 180°.

   Инварианти (наследени от v2, НЕЧУПЛИВИ):
   - Движение само по оси, сегментите завършват в център на клетка;
     всяка стъпка проверява w.canEnter (слоят passage) и на двете
     клетки -> фазенето през стени е невъзможно по конструкция.
   - Завои само на център; спреният герой потегля по want или h (слоят
     lifecycle, hero.resume, state machine Task 13).
   - Решението на духа (слоят ghostBehavior, machine/ghost-aim.js:
     заповед, шаблон, бягство, преследване, разходка с шанса
     ghosts.default.wanderChance) тегли само от seed-ранд. Render не
     консумира ранд.
   - Редът в substep е фиксиран: героите, после духовете, после допирите
     (killCheck); спрял герой не спира духовете (state machine Task 5).
   ===================================================================== */
"use strict";
import { fnv1a } from "./hash.js";
import { createLayerSet } from "./layers/registry.js";
import { loadPlugins } from "./plugins.js";
import { DEFAULTS } from "../config/numbers.js";
import { passageGrid } from "./cells.js";
import { SCALE, TICK_MS, SUB_MS, DIRS } from "./units.js";
import { createMachine } from "./machine/machine.js";
import { openNeighbors as openAround, keyXY } from "./machine/util.js";
import { nestOf } from "./machine/nest.js";
import { parseLayout } from "./sim/layout.js";
import { readOptions } from "./sim/options.js";
import { createRng } from "./sim/rng.js";
import { PLAYER_PAL, GHOST_PAL } from "./sim/palette.js";
import { installKeys } from "./sim/keys.js";
import { installWalls } from "./sim/walls.js";
import { installActors } from "./sim/actors.js";
import { installDeaths } from "./sim/deaths.js";
import { installStep } from "./sim/step.js";
import { installCellsAt } from "./sim/cells-at.js";
import { installSpots } from "./sim/spots.js";
import { installCommands } from "./sim/commands.js";
import { installSnap } from "./sim/snap.js";
import { installHarness } from "./sim/harness.js";

// GHOSTS_MAX (the bound of opts.ghosts, C1) and the map minimums live in
// units.js. Maps are data (maps-are-data): every world is built from a map
// text, opts.layout (required); the symbol legend is src/config/maps.json.
// Balance numbers (KILL_MC, RESPAWN_MS,
// RECHARGE_TICKS, ENERG_MAX, COOLDOWN_TICKS, CHASE_MC, SCT_PERIOD, SCT_WINDOW;
// POW_MS / POW_SHORT_MS live with the eating rows) come from the world:
// w.numbers = mergeNumbers(opts.numbers), defaults in src/config/numbers.js.
// Speeds (state machine Task 5) come from the machine's speed layer
// (src/config/layers/speed.json + the plugins' rows), read with the same
// numbers: w.machine.value("speed", "hero"|"ghost", "pace", w, subject).
// The default KILL2, for importers that measure a default world (tests).
const KILL2 = DEFAULTS.KILL_MC * DEFAULTS.KILL_MC;
// SCALE, TICK_MS, SUB_MS, DIRS live in units.js (the controllers read them too)
// fnv1a lives in hash.js (layer checksums use it too); re-exported below
// the map parse lives in sim/layout.js; re-exported below

function createWorld(opts){
  opts = opts || {};
  // the options in their fixed order (sim/options.js; the first bad one throws)
  const { NUM, KILL2, L, COLS, ROWS, PSX, PSY, RESPAWN, SCTP, SCTW, nHeroes, MODE, COOLT, PL } =
    readOptions(opts);
  // B0 T7: base rules + plugins (opts.plugins, default STD_PLUGINS) merged
  // into this world's own table, actions and hooks (plugins.js). Pure and
  // stateless: never part of serialize/tickHash/layerSums.
  const PB = loadPlugins(PL);
  const HK = PB.hooks;
  // state machine Task 5: one machine per world, base tables + the plugins'
  // rows, with this world's numbers (a function, not state: not serialized).
  // Task 9: the timers layer's scatter row reads the cycle from its config
  // paths, so the old opts knobs (sctPeriod/sctWindow) reach it here
  const MACH = createMachine(PB.machine, { ...NUM, SCT_PERIOD: SCTP, SCT_WINDOW: SCTW, RESPAWN_MS: RESPAWN });
  const TPL = new Map(PB.templates.map(t => [t.kind, t]));   // B0 T10: kind -> template
  // the RNG chain (sim/rng.js): w.rnd, its position goes into serialize()
  const rng = createRng(opts.seed);
  const rnd = rng.rnd;

  // Not in a layer: config (COLS, nHeroes…) and the run header (tick,
  // state, msg + msgArgs, simMs, loopErr, RNG position) — serialize() carries
  // the header. msg is a key of src/lang/en.js (or ""), msgArgs its {name}
  // values (or null): the adapters translate; neither is in tickHash.
  // w.opts (net §6.8): the options this world was built with, read-only, so
  // a plugin reads its own world option (the room's worldOpts) without the
  // core naming it. Construction input like the seed: not in serialize/hashes.
  const w = {
    opts: Object.freeze({ ...opts }),
    // Read numbers from w.numbers (defaults + overrides, merged and frozen);
    // w.opts.numbers holds only the overrides, never read a number there.
    numbers: NUM,
    nHeroes, rnd, COLS, ROWS, SCALE, TICK_MS, SUB_MS, DIRS,
    state: "ready", msg: "", msgArgs: null,
    tick: 0, simMs: 0, loopErr: "",
    trace: null,
    // net §6.5: the outcomes of the last stepTick from the fixed dictionary
    // ({k:"owner", seat} | {k:"conquered"}). Cleared at the start of every
    // stepTick, filled during it; the app reports each one to the relay as
    // {t:"O"}. Not a layer: not in serialize, tickHash or wireHash.
    out: [],
    // economy Task 5: the agreed reports of the net tick (the plugins push
    // {k, seat?, ref?, …}: pkgPlaced, pkgTaken, pkgDropped, carried, spent,
    // capped). Cleared by w.beginTick() at the start of the net tick, before
    // its sys / cmds (pre-flight F1: never in stepTick, which runs after
    // them); the app sends each one as {t:"K"}. Not a layer: not in
    // serialize, tickHash or wireHash.
    reports: [],
    // artifacts Task 11: a plugin's view note of the recent ticks, kept
    // outside the hash: {jumps:[{id, x0, y0, x1, y1, tick}]} (the artifacts
    // plugin's jumps, written in the tick they happen and kept a short
    // window, artifacts.json view.jumpKeep). Written by the sim, read only by the View,
    // never read back by any rule: not a layer, not in serialize, tickHash
    // or wireHash.
    artFx: null
  };
  // Layers (spec §6): terrain maze/gsawns/reach; pickups dots/energ/dots0;
  // actors heroes/ghosts/spawnQueue/gsI; effects ct/frt/sct; ownership
  // mode/cq/conquered/ownerSeat/tpl. All reachable as w.<name>.
  // plugin layers join the set once, only in the modes they name. A
  // conquest world becomes owned at runtime (own), so it is built with the
  // whole conquest/owned family: a layer of "owned" joins it too.
  const FAM = MODE === "conquest" ? ["conquest", "owned"] : [MODE];
  // the map's tower cells (row by row; the towers plugin's list in conquest,
  // the siege's flag count, and no random pickup lands on one). Set before
  // the layers' init: the siege layer sizes its flags from it.
  w.towerCells = Object.freeze(L.towers.slice());
  // the map's portals as [x, y]: the centre one (null = none) and the edges'
  // (the gates plugin). w.entryCell: where everyone appears, set by that
  // plugin; null = the start spots around the map's P (spots.js)
  w.gateCells = Object.freeze({ centre: (L.gates || [])[0] || null, edges: (L.portals || []).map(keyXY) });
  w.entryCell = null;
  const LS = createLayerSet(PB.layers.filter(l => !l.modes || l.modes.some(m => FAM.indexOf(m) >= 0)));
  LS.init(w, {
    mode: MODE, ct: NUM.HERO_PACE,
    // [eaten, count]: 1 start ghost + 3 releases up to 4 ghosts (as the
    // original) (spawn.release.*: the eaten-dots mark of each release and its count)
    spawnQueue: [[NUM.REL_FIX_1, NUM.REL_FIX_N], [NUM.REL_FIX_2, NUM.REL_FIX_N],
                 [NUM.REL_FIX_3, NUM.REL_FIX_N]],
  });
  // most ghosts at once (ghosts.max), unless the opt says otherwise
  w.maxGhosts = (opts.maxGhosts | 0) || NUM.GHOSTS_MAX_FIX;
  // walls, dots and energizers from the map. The dots go in a fixed order
  // (row by row) => the same tickHash everywhere.
  w.maze.set(L.maze);
  // cells-as-data Task 2: who may enter which cell is the passage layer's
  // (src/config/layers/passage.json), asked once per (actor, terrain kind in
  // the maze) here; the terrain is static, so the grid is built once.
  // w.canEnter(who, x, y): hero / ghost; w.cell: open for every actor.
  // w.openFor.hero / .ghost: the same readers, (x, y) -> boolean, for the
  // hot paths (ghost-aim's BFS) that ask one actor many times.
  const grid = passageGrid(w.maze, COLS, ROWS, (a, k) => MACH.value("passage", a, k, w, w));
  w.openFor = Object.freeze({ hero: grid.open.hero, ghost: grid.open.ghost });
  w.canEnter = (who, x, y) => w.openFor[who](x, y);
  w.cell = grid.open.every;
  for (const k of L.dots) w.dots.add(k);
  for (const k of L.energ) w.energ.add(k);
  w.gsawns = L.gsawns.slice();    // the nest: ghosts are born and come back here

  // w.fire(event, a, b, ctx): the machine's interaction row for the pair
  // (state machine Task 6, src/config/layers/interaction.json) runs on this
  // world; returns its calls ([] = no row, nothing happens). ctx: the keys
  // (mode rel shield aState bState tpl) and what the methods act on (subj
  // {a, b}, key, out).
  w.fire = (event, a, b, ctx) => MACH.fire(event, a, b, w, ctx);
  const openNeighbors = (x, y) => openAround(w.cell, x, y);

  // what the parts share (sim/*.js): this world's settings and services
  const c = { w, opts, NUM, KILL2, COLS, ROWS, PSX, PSY, nHeroes, MODE, MACH, PB, HK, TPL, LS, rng,
              openNeighbors };
  const keys = installKeys(c);                // w.powHeld
  const maze = installWalls(c, keys);         // w.blocksGhost
  const actors = installActors(c, maze);      // w.placeHero … w.addGhost
  const { killCheck } = installDeaths(c, keys);   // w.killHeroes, w.hurtHero
  const { tick } = installStep(c, { ...maze, ...actors, killCheck, setPowAtTick: keys.setPowAtTick });

  /* ---------- conquest (фаза A) -----------------------------------------
     Състоянието на режима живее в w.cq; Tasks 2–4 го пълнят (кули, опит,
     cooldown, копие на старта). В classic w.cq е null и нищо от тук не
     влиза в hash-а. */
  // Кулите са добавка (виж src/plugins, „кули“): onCreate ги слага, onReset ги
  // вдига, редът на слоя goals (world.pending) и legacyHash ги четат.
  // attempt — номер на опита (1..); coolUntil — тик на reset-а, -1 извън cool;
  // t0 — w.tick в началото на опита (енерджър-графикът и разсейката текат
  // от него; влиза в cqSnap, защото симулацията го чете);
  // coolTicks — константа на стаята; start — копие на началото на опита
  // (попълва се в края на createWorld). coolTicks и start са константи след
  // create: пътуват в serialize, но НЕ се хешират (cqSnap ги пропуска).
  function initConquest(){
    return { attempt: 1, coolUntil: -1, t0: 0,
             coolTicks: COOLT, start: null };
  }
  installCellsAt(c);                          // w.kindAt, w.at
  const spots = installSpots(c);
  const { reachFrom, freeSpots, entrySpot, newHero } = spots;
  const { applyCmd, applySys, rebase, grow } = installCommands(c, spots);   // w.enterOwned
  const S = installSnap(c);

  /* ---------- старт -----------------------------------------------------*/
  w.reach = reachFrom(PSX, PSY);
  w.nest = nestOf(L, w.cell);                 // the ghost house: no drop lands there (machine/nest.js)
  // conquest: добавките (кулите) стъпват тук — onCreate вади клетките си
  // от стартовите точки ПРЕДИ dots0 (иначе 100% е недостижимо); кулата е
  // енерджър в w.energ (вземането = редът takeTower от heroAtCenter).
  w.conquered = false;                        // conquest: true = победа (cqSnap)
  if (w.mode === "conquest") w.cq = initConquest();
  for (const f of HK.onCreate) f(w);
  w.dots0 = w.dots.size;
  const starts = freeSpots(nHeroes);
  for (let i = 0; i < nHeroes; i++) w.heroes.push(newHero(i, starts[i]));
  // начални духове: 2 за соло (както v2); при N — повече, до maxGhosts
  // начални духове: 2 за соло (както v2); при фиксирана карта = 1 (Блинки)
  // Siege Task 12: opts.ghosts (the count at conquest) overrides it
  if (opts.ghosts !== undefined && opts.ghosts > w.maxGhosts)
    throw new Error("ghosts: " + opts.ghosts + " is above maxGhosts " + w.maxGhosts);
  const n0 = opts.ghosts !== undefined ? opts.ghosts
    : Math.min(w.maxGhosts, NUM.GHOSTS_START_FIX
                           + (((nHeroes - 1) / NUM.GHOST_PER_HEROES) | 0));
  for (let i = 0; i < n0; i++) actors.spawnGhost();
  // no start energizers at random: the map has its own (maps-are-data)
  // начало на опита (conquest, за reset), после owned:true (B0 T9: след
  // старта, без rnd()): the lifecycle layer's world.created and world.owned
  MACH.value("lifecycle", "world", "created", w, w);
  MACH.value("lifecycle", "world", "owned", w, w);

  w.pal = { player: PLAYER_PAL, ghost: GHOST_PAL };
  w.start = function(){
    if (w.state !== "ready") return;
    w.state = "play"; w.msg = ""; w.msgArgs = null;
    for (const h of w.heroes){ if (h.alive) h.moving = true; }
  };
  w.beginTick = () => { w.reports = []; };
  w.stepTick = tick;
  w.applyCmd = applyCmd;
  w.applySys = applySys;
  w.entrySpot = entrySpot;                    // siege's seat "in" (Task 16)
  w.templateOf = kind => TPL.get(kind);       // ghost-patrol's tpl (B0 T10 lookup)
  w.rebase = rebase;
  w.grow = grow;
  w.snapshot = S.snapshot;
  w.tickHash = S.tickHash;
  w.layerChecksums = S.layerChecksums;
  w.layerSums = S.layerSums;
  w.wireHash = S.wireHash;
  w.serialize = S.serialize;
  w.restore = S.restore;
  w.mazeId = S.mazeId;
  installHarness(w);                          // w.setPos, ghostSet, setWant, snap0
  return w;
}

export { createWorld, fnv1a, parseLayout, SCALE, TICK_MS, SUB_MS, KILL2 };
