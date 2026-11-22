// src/core/sim.js — the old pacman-core.js as an ES module, the coordinator
// of one maze. Game logic is the old core's; since B0 Task 3 the world state
// lives in layers (src/core/layers/*, spec §6) and w.dots, w.heroes, w.cq…
// are get/set accessors into them (registry.js installs the facade).
/* =====================================================================
   pacman-core.js — v3 ЯДРО (Фаза 1 на PLAN-lockstep.md)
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
import { STD_PLUGINS, pluginsFor } from "../plugins/index.js";
import { NUMBERS, DEFAULTS, mergeNumbers } from "../config/numbers.js";
import MAPS from "../config/maps.json" with { type: "json" };
import { CELLS, CELL_KINDS, passageGrid } from "./cells.js";
import { SCALE, TICK_MS, SUB_MS, DIRS, PERMILLE, CELL_KEY, INTENT,
         GHOSTS_MAX, MIN_COLS, MIN_ROWS, MIN_LAYOUT_DOTS,
         SNAP_V, PHASE_STEPS, REST_FOREVER } from "./units.js";
import { moveHero, heroBudgetMil } from "./controllers/hero-move.js";
import { moveGhost, ghostBudgetMil } from "./controllers/ghost-move.js";
import { createMachine } from "./machine/machine.js";
import { TIMER } from "./machine/timers.js";
import { GOAL } from "./machine/goals.js";
import { SEAT_KINDS } from "./machine/seats.js";
import { probeInteraction, scratchOut, walls } from "./machine/probe.js";
import { steerAway } from "./controllers/ghost-steer.js";
import { own, cellOf, cellKey, keyOf as cellAt, openNeighbors as openAround, siegeOf, shieldOn, safeOn } from "./machine/util.js";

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
// coolTicks bounds (1 s .. 5 min, net §6.8) = COOLDOWN_TICKS's own [min, max]
const COOL_MIN = NUMBERS.COOLDOWN_TICKS.min, COOL_MAX = NUMBERS.COOLDOWN_TICKS.max;
/* Scatter като оригинала: на всеки SCT_PERIOD тика има SCT_WINDOW тика,
   в които духовете НЕ преследват (разсейка). Без него 4 духовe при 92%
   задушават след третата верига — омнишънт бот умира към 50–70%, т.е.
   играта е неизиграема. Състоянието е ИЗВЕДЕНО от тика — без нов слой: в
   класика от w.tick, в conquest от тика на ОПИТА (machine/timers.js attemptTick).
   Матрица probe-balance3..6: walk-прозорците дават 0 WIN-a; flee-прозорец
   140/300 с dotSlow = 7/12 WIN (бот2, avg 94.3%). По-тесни прозорци
   (70/100) и по-дълги (400) не стигат до WIN на 12-те seed-a.
   SCT_PERIOD / SCT_WINDOW are in src/config/numbers.js (300 / 140). */

  /* ---- цветове: ЕДИН цвят на участник, без припокриване ----------------
     Играчите са светли, духовете наситени. Множествата нямат общ елемент,
     затова дух не може да се сбърка с играч. Индексите са стабилни (героят
     по id, духът по номер на раждане) — и двата края рисуват един и същ
     цвят, нужно за проверката на хашовете.
     10 ное 2026: секстета на духовете мина валидатор на палитри (OKLab,
     CVD + контраст, тъмен плочник). Старите сиви духа не се различаваха
     от тюркоазения при протанопия (ΔE 2.3), а червеният от оранжевия —
     и при здраво зрение (ΔE 11.3). Лилавото стана магента, тюркоазът —
     по-светъл cyan, оранжевото — кехлибар, сивото — стомана; с новата
     скала (#2d5476) минималното им разстояние е 7.2, а духът си остава
     с вторичен белег: тъмен кант + сияние. */
  const PLAYER_PAL = ["#ffd94a", "#4ad9ff", "#ff5ad9", "#7dff5a",
                      "#ffd9c0", "#5affc8"];
  const GHOST_PAL  = ["#ff3b30", "#2f6bff", "#bf4d84", "#00b3c8",
                      "#ff9d2e", "#d0d8e8"];
// SCALE, TICK_MS, SUB_MS, DIRS live in units.js (the controllers read them too)

function mulberry32(a){
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// fnv1a lives in hash.js (layer checksums use it too); re-exported below

/* ---------- the map (maps-are-data, cells-as-data) --------------------
   Every world is built from a map text: rows of symbols; a line starting
   with ';' and an empty line are comments. Each symbol is one cell; its kind
   comes from the legend (src/config/maps.json "legend"), and
   src/config/cells.json says what each kind is (compiled by cells.js into
   CELL_KINDS): its terrain (the code in the maze bytes) and the lists of the
   parse that take the cell — its pickup's list (maps.json pickupSets), its
   start's, its mark's, in that order; the parse has one list per cells.json
   lists key, whose value gives the list's item shape (compileCells itemOf).
   A tower cell also holds an energizer (lists energ and towers): in classic it is an energizer; in conquest the towers plugin's
   layer claims it (the spawn row cell.kind) and the interaction row takeTower
   takes it. A row shorter than the widest is wall to its end (wallCode). Same
   text + same code = a bit-identical world everywhere; only the seed travels
   the net, the map is a shared file. A bad map throws (no fallback: generated
   mazes are gone). */
const layoutKind = (legend, c, x, y, kinds) => {
  const name = Object.hasOwn(legend, c) ? legend[c] : undefined;
  if (name === undefined)
    throw new Error("map: unknown symbol " + JSON.stringify(c) + " at (" + x + ", " + y + ")");
  if (!Object.hasOwn(kinds.kinds, name))
    throw new Error("map: legend kind " + JSON.stringify(name) + " of " + JSON.stringify(c) + " is unknown");
  return kinds.kinds[name];
};
// the parse's checks: [failed?, why]; every failed one goes in the error
const LAYOUT_CHECKS = [
  [(L) => L.ROWS < MIN_ROWS || L.COLS < MIN_COLS,
   "map: smaller than " + MIN_COLS + "x" + MIN_ROWS],
  [(L) => L.pawns.length === 0, "map: no hero start"],
  // review M10: one P — the hero start is one cell (PSX/PSY); a second P
  // is a load error, not silently the first in row-major order
  [(L) => L.pawns.length > 1, "map: more than one hero start"],
  [(L) => L.gsawns.length === 0, "map: no ghost start"],
  [(L) => L.dots.length < MIN_LAYOUT_DOTS, "map: fewer than " + MIN_LAYOUT_DOTS + " dots"],
];
// text -> {COLS, ROWS, maze, ...one list per cells.json lists key} (today:
// dots, energ, towers, pawns, gsawns); throws on a bad map. legend: symbol ->
// kind (default: the config's); kinds: the compiled cells (cells.js
// compileCells, default CELL_KINDS)
function parseLayout(text, legend = MAPS.legend, kinds = CELL_KINDS){
  if (typeof text !== "string") throw new Error("map: the layout must be text");
  const rows = text.split("\n").map(r => r.replace(/\r$/, ""))
                  .filter(r => r.trim() !== "" && r[0] !== ";");
  const ROWS = rows.length;
  const COLS = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const maze = new Uint8Array(COLS * ROWS).fill(kinds.wallCode);
  const L = { COLS, ROWS, maze };
  for (const list of kinds.lists) L[list] = [];
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < rows[y].length; x++){
      const k = layoutKind(legend, rows[y][x], x, y, kinds);
      maze[y * COLS + x] = k.code;
      for (const list of k.lists) L[list].push(kinds.itemOf[list](x, y));
    }
  const whys = LAYOUT_CHECKS.filter(([failed]) => failed(L)).map(([, why]) => why);
  if (whys.length) throw new Error(whys.join("; "));
  return L;
}

// the createWorld opts of the generated mazes, gone (maps-are-data)
const GONE_OPTS = ["cols", "rows", "density"];

function createWorld(opts){
  opts = opts || {};
  // R7: one seeded RNG chain, always — no unseeded fallback
  if (opts.seed === undefined) throw new Error("createWorld: seed required");
  // The balance numbers of this world: defaults + opts.numbers (a bad
  // override throws "numbers: ..."). Read once here, before anything uses
  // them; never serialized or hashed: restore/catch-up rebuild the world from
  // the same opts, so they get the same numbers.
  const NUM = mergeNumbers(opts.numbers);
  const KILL2 = NUM.KILL_MC * NUM.KILL_MC;    // this world's (shadows the default)
  // maps-are-data: the map text is required (the adapters load it: the
  // browser app fetches mazes/<name>.txt, node uses tools/maps.cjs, the relay
  // reads the file); the generator's opts are refused
  if (typeof opts.layout !== "string")
    throw new Error("createWorld: opts.layout (the map's text) is required; generated mazes " +
                    "are gone — load a map, e.g. mazes/" + MAPS.default + ".txt");
  const gone = GONE_OPTS.filter(k => opts[k] !== undefined);
  if (gone.length)
    throw new Error("createWorld: " + gone.join(", ") + " belonged to the generated mazes, " +
                    "which are gone; the map gives the size and the dots");
  const L = parseLayout(opts.layout);
  const COLS = L.COLS, ROWS = L.ROWS;
  const PSX = L.pawns[0][0], PSY = L.pawns[0][1];   // the first hero start
  // баланс-Knob-ове за пробите (стъпка 3 от HANDOFF v3); default = досегашното
  // (the old opts knobs keep winning over the matching numbers)
  const RESPAWN = opts.respawnMs > 0 ? opts.respawnMs : NUM.RESPAWN_MS;
  const SCTP = opts.sctPeriod > 0 ? opts.sctPeriod : NUM.SCT_PERIOD;
  const SCTW = opts.sctWindow >= 0 ? opts.sctWindow : NUM.SCT_WINDOW;
  // opts.dotSlow (default on): the base check dotSlow reads it from w.opts
  // for the onDot row (дух в клетка с точка = по-бавен, като оригинала)
  // режим на разсейката (opts.scatterMode): 'flee' (default) = духът в
  // прозореца бяга НАДЯЛНО от nearest героят; 'walk' = случайна разходка.
  // The ghostBehavior layer's check canFlee reads it from w.opts.
  const nHeroes = Math.max(1, (opts.nHeroes | 0) || 1);
  // Фаза A: режим. "classic" (default) = бит-идентичен с ядрото преди фаза A
  // (test-conquest.js G1 го заковава); "conquest" = „завладей своя лабиринт".
  const MODE = (opts.mode === undefined) ? "classic" : opts.mode;
  if (MODE !== "classic" && MODE !== "conquest")
    throw new Error("mode: непознат режим " + JSON.stringify(opts.mode) +
                    " (classic|conquest)");
  // conquest: изчакване след провал в тикове (страницата/релето го подават);
  // невалидно = отказ като при mode. В classic не се ползва.
  if (opts.coolTicks !== undefined &&
      !(Number.isInteger(opts.coolTicks) && opts.coolTicks > 0))
    throw new Error("coolTicks: трябва да е положително цяло число, дадено " +
                    JSON.stringify(opts.coolTicks));
  // net §6.8: the bounds the relay used to apply (1 s .. 5 min) live here
  // now — coolTicks reaches the core inside the room's opaque worldOpts
  const COOLT = (opts.coolTicks === undefined) ? NUM.COOLDOWN_TICKS
    : Math.max(COOL_MIN, Math.min(COOL_MAX, opts.coolTicks));
  // B0 T9: owned:true = a conquest world built, then turned into its owned
  // shape at the end of creation (lifecycle world.owned below) — no extra w.rnd() draw
  if (opts.owned !== undefined && typeof opts.owned !== "boolean")
    throw new Error("owned: трябва да е true/false, дадено " + JSON.stringify(opts.owned));
  if (opts.owned === true && MODE !== "conquest")
    throw new Error("owned: само с mode conquest");
  // Siege Task 12: opts.ghosts = the start ghost count (the owned maze keeps
  // the count it had at conquest, whatever its seats); absent = the default
  // from nHeroes below, so classic/phase A stay bit-identical
  // Fix round 1 (C1): bounded here, before any work — the relay builds a
  // world from a client's worldOpts on every create, so an unbounded count
  // would be a loop of that length; above this world's maxGhosts = refused
  // too (checked once maxGhosts is known, below)
  if (opts.ghosts !== undefined &&
      !(Number.isInteger(opts.ghosts) && opts.ghosts >= 0 && opts.ghosts <= GHOSTS_MAX))
    throw new Error("ghosts: must be an integer 0.." + GHOSTS_MAX + ", got " + JSON.stringify(opts.ghosts));
  // B0 T7: base rules + plugins (opts.plugins, default STD_PLUGINS) merged
  // into this world's own table, actions and hooks (plugins.js). Pure and
  // stateless: never part of serialize/tickHash/layerSums.
  // net §6.0: opts.plugins may be the room's plugin ids (strings), taken
  // from the registry (unknown id = throw), or the plugin objects themselves.
  const PL = opts.plugins === undefined || opts.plugins === null ? STD_PLUGINS
    : (Array.isArray(opts.plugins) && opts.plugins.every(p => typeof p === "string"))
      ? pluginsFor(opts.plugins) : opts.plugins;
  const PB = loadPlugins(PL);
  const HK = PB.hooks;
  // state machine Task 5: one machine per world, base tables + the plugins'
  // rows, with this world's numbers (a function, not state: not serialized).
  // Task 9: the timers layer's scatter row reads the cycle from its config
  // paths, so the old opts knobs (sctPeriod/sctWindow) reach it here
  const MACH = createMachine(PB.machine, { ...NUM, SCT_PERIOD: SCTP, SCT_WINDOW: SCTW, RESPAWN_MS: RESPAWN });
  const TPL = new Map(PB.templates.map(t => [t.kind, t]));   // B0 T10: kind -> template
  // [HYDRATE] RNG-веригата е ЕДНА mulberry32. Броят rndN САМО брои
  // тегленията — последователността е бит-идентична с преди (няма отместване
  // на seed-калибрираните сценарии; проверено с _hyg-probe.js срещу
  // _archive/първия core). Позицията (seed + брой тегления) влиза в
  // serialize()-а, защото без нея духовете се различават за ~130 тика.
  let _r0 = mulberry32(opts.seed >>> 0);
  let rndN = 0;
  const rnd = () => { rndN++; return _r0(); };
  const seedU = opts.seed >>> 0;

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

  function reachFrom(sx, sy){
    // BFS през отворените клетки: точки и духове само в достъпната зона —
    // „обери всички точки" да е реална цел, без недостижими джобове.
    const set = new Set([sy * COLS + sx]);
    const q = [[sx, sy]];
    while (q.length){
      const [x, y] = q.pop();
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = ny * COLS + nx;
        if (!w.cell(nx, ny) || set.has(k)) continue;
        set.add(k); q.push([nx, ny]);
      }
    }
    return set;
  }


  /* ---------- "стена-тухла" (Adit, ное 2026) ----------------------------
     Герой не се пропуска през друг герой: нито една стъпка, чийто край пада
     на < 550 mc от жив герой, не се допуска, ако двамата се „блъскат" —
     движението СПИРА като пред стена (без убийство, без визуален ефект).
     Siege Task 14 (spec §2.2/§7.1): дали се блъскат решава слоят interaction
     (collide hero hero): block = стена, освен ако единият изяжда другия
     (killHero "b"; тогава killCheck решава); какво прави блокираният —
     слоят movement (state machine Task 7, по-долу).
     Днешните редове дават старото: еднакво power-състояние = стена,
     смесено = без блокаж. Проверката е спрямо ТЕКУЩИТЕ позиции на двамата
     и се прави при всяко собствено движение — няма приоритет по индекс,
     симетрично при едновременно мръдване. */
  // power state for hero x hero: live pow; in owned a power that ran out
  // during this tick counts until the tick ends (powAtTick: pow > 0 at the
  // tick's start, by seat), so two powers ending in the same tick only block
  // (spec §2.2). powAtTick is derived from the serialized pow at the start
  // of every tick (tick()), before any substep reads it.
  let powAtTick = [];
  w.powHeld = (id) => powAtTick[id] === true;
  // The interaction keys come from derived states, never computed here
  // (final review): each dim is a table state -> key, and exactly one of
  // its states holds for the subject (keyOf throws otherwise; no
  // first-match, no list order).
  //   power  charged (pow > 0) | graced (owned, pow ran out this tick) |
  //          drained (neither) -> powered | powered | plain;
  //   side   a hero's side: sideNone (classic has no sides) | sideOwn
  //          (the owner's seat) | sideForeign -> none | own | foreign, the
  //          rel to a ghost; hero x hero: b relative to a is the pair of
  //          their sides (PAIR_KEY: the same side "own", else "foreign");
  //   ghost  eyes | frightened | calm -> eyes | fright | normal;
  //   hero   dead | powered | plain (aState to a ghost; powered: the old
  //          guard heroPowered).
  const POW_KEY   = { charged: "powered", graced: "powered", drained: "plain" };
  const SIDE_KEY  = { sideNone: "none", sideOwn: "own", sideForeign: "foreign" };
  const PAIR_KEY  = { "none/none": "none", "own/own": "own", "foreign/foreign": "own",
                      "own/foreign": "foreign", "foreign/own": "foreign" };
  const GHOST_KEY = { eyes: "eyes", frightened: "fright", calm: "normal" };
  const HERO_KEY  = { dead: "dead", powered: "powered", plain: "plain" };
  const notOne = (dim, on) => { throw new Error("key " + dim + ": " + on.length + " states hold (" + on.join(", ") + ")"); };
  const ONE = { 1: (table, on) => table[on[0]] };
  function keyOf(dim, table, subj){
    const on = MACH.states(w, subj, Object.keys(table));
    return (ONE[on.length] ?? (() => notOne(dim, on)))(table, on);
  }
  const heroPowState = (h) => keyOf("power", POW_KEY, h);
  const sideOf = (h) => keyOf("side", SIDE_KEY, h);
  const heroRel = (a, b) => PAIR_KEY[sideOf(a) + "/" + sideOf(b)];
  // Siege Task 16 (spec §7.1): the key shield: "on" while the seat's entry
  // shield lasts (w.tick < shield[seat], an end tick in the siege layer),
  // else "off"; undefined outside owned or without the siege layer. The
  // core only fills the key: the plugin's rows decide what a shield does.
  // hero x hero: the pair "<a>/<b>" (e.g. "on/off"), undefined likewise.
  // Economy Task 4: the key also fills for a hero in its safe window after
  // a rescue (safeOn, any mode); a pair fills when either side's does.
  const SHIELD_STATE = { shielded: "on", unshielded: "off" };
  const shieldKeyed = (h) => siegeOf(w) !== null || safeOn(w, h);
  const shieldState = (h) => keyOf("shield", SHIELD_STATE, h);
  const SHIELD_KEY = {
    false: () => undefined,
    true:  shieldState,
  };
  const SHIELD_PAIR = {
    false: () => undefined,
    true:  (a, b) => shieldState(a) + "/" + shieldState(b),
  };
  const shieldOf = (h) => SHIELD_KEY[shieldKeyed(h)](h);
  const shieldPair = (a, b) => SHIELD_PAIR[shieldKeyed(a) || shieldKeyed(b)](a, b);
  // collide hero hero (state machine Task 6): aState/bState the power state
  // of each (states charged/graced/drained: owned's same-tick rule), rel b
  // relative to a (the pair of their side states)
  function heroKeys(a, b){
    return { mode: w.mode, rel: heroRel(a, b), shield: shieldPair(a, b),
             aState: heroPowState(a), bState: heroPowState(b), subj: { a, b } };
  }
  function heroTouch(a, b, out){
    w.fire("collide", "hero", "hero", { ...heroKeys(a, b), out });
  }
  // hero x ghost (event "collide", b "ghost"): the keys, shared by
  // killCheck and the wall probe below, each from its states (keyOf).
  function ghostKeys(h, g){
    return { mode: w.mode, rel: sideOf(h), shield: shieldOf(h),
             aState: keyOf("hero", HERO_KEY, h), bState: keyOf("ghost", GHOST_KEY, g),
             tpl: gTplOf(g), subj: { a: h, b: g } };
  }
  function ghostTouch(h, g, out){
    return w.fire("collide", "hero", "ghost", { ...ghostKeys(h, g), out });
  }

  /* ---------- the movement layer (state machine Task 7) ---------------
     A step is blocked when the interaction layer makes a near pair a wall:
     the copy probe (machine/probe.js) runs the pair's collide rows on
     copies and a scratch collector, so nothing in the world changes and
     there is no w.rnd() draw; walls(out) = a row blocked and nobody died
     (killHero "b": one eats the other, killCheck decides). Hero x hero is
     probed both ways (no priority by index, symmetric when both move).
     What a blocked body does is the movement layer's answer
     (src/config/layers/movement.json, movement[state][kind][onBlock]):
     today a hero stops, a ghost turns back (the reverse heading, no draw).
     Near = KILL2 of the other's current position: to a hero, an alive
     other hero; a ghost the step brings closer (stepsInto: a pair already
     that close can still part). */
  const probe = (b, keys, out) => probeInteraction(MACH, "hero", b, w, { ...keys, out });
  function heroesBlock(m, o){
    const out = scratchOut();
    probe("hero", heroKeys(m, o), out);
    probe("hero", heroKeys(o, m), out);
    return walls(out);
  }
  function ghostBlocks(h, g){
    const out = scratchOut();
    probe("ghost", ghostKeys(h, g), out);
    return walls(out);
  }
  // a step of m to (x1, y1) that ends within KILL2 of o and closer than m
  // is now (so a pair already that close can still part)
  function stepsInto(m, x1, y1, o){
    const nx = x1 - o.x, ny = y1 - o.y, n2 = nx * nx + ny * ny;
    if (n2 >= KILL2) return false;
    const px = m.x - o.x, py = m.y - o.y;
    return n2 < px * px + py * py;
  }
  function heroWall(m, x1, y1){
    for (const o of w.heroes){
      if (o === m || !o.alive) continue;
      const dx = x1 - o.x, dy = y1 - o.y;
      if (dx * dx + dy * dy < KILL2 && heroesBlock(m, o)) return true;
    }
    for (const g of w.ghosts)
      if (stepsInto(m, x1, y1, g) && ghostBlocks(m, g)) return true;
    return false;
  }
  function ghostWall(g, x1, y1){
    for (const h of w.heroes)
      if (h.alive && stepsInto(g, x1, y1, h) && ghostBlocks(h, g)) return true;
    return false;
  }
  // the cell (x, y) holds an alive hero that blocks ghost g (the same probe
  // as ghostWall): the ghost's steering (machine/ghost-aim.js) takes it for
  // a wall, so a ghost goes around its own idle hero instead of turning back
  // and forth into it for ever (the owned freeze, 2026-11-18)
  w.blocksGhost = function(g, x, y){
    return w.heroes.some(h => {
      const c = cellOf(h);
      return h.alive && c.x === x && c.y === y && ghostBlocks(h, g);
    });
  };
  // blocked by kind, and the answer by verdict: the movement row, or none
  const WALL = { hero: heroWall, ghost: ghostWall };
  const ON_WALL = {
    true:  (kind, m) => MACH.value("movement", kind, "onBlock", w, m),
    false: () => undefined,
  };
  // hitWall (controllers/move.js) comes two ways: maze true, the maze wall
  // already stopped the body (no answer); maze false, the pre-step probe of
  // a step to (x, y), answered here
  const HIT_WALL = {
    true:  () => undefined,
    false: (kind, p) => ON_WALL[WALL[kind](p.m, p.x, p.y)](kind, p.m),
  };
  const hitWall = (kind) => (p) => HIT_WALL[p.maze === true](kind, p);

  /* ---------- MOVE-ЪТ: the controllers (controllers/*-move.js) --------
     They move a body by a budget (integer mc per substep, at least 1) and
     emit atCenter / enterCell / hitWall; the decisions are these listeners
     (state machine Task 3, until the layers take them). A body with rest
     spends it and does not move. */
  // the maze each mover sees: its own actor's passage grid, w.openFor (the one
  // name of each grid: ghost-aim and the phase detector read it too)
  const HERO_MAZE = { open: w.openFor.hero, get trace(){ return w.trace; } };
  const GHOST_MAZE = { open: w.openFor.ghost, get trace(){ return w.trace; } };
  const HERO_ON = {
    atCenter:  (p) => { heroAtCenter(p.m); },
    enterCell: () => undefined,
    hitWall:   hitWall("hero"),
  };
  const GHOST_ON = {
    atCenter:  (p) => aimGhost(p.m),
    enterCell: () => undefined,
    hitWall:   hitWall("ghost"),
  };
  const heroEmit = (ev, p) => HERO_ON[ev](p);
  const ghostEmit = (ev, p) => GHOST_ON[ev](p);

  /* -------- герой на център: събитията, решават слоевете -------------
     state machine Task 13: the listener only measures the cell and fires,
     in the old order: what is in the cell (interaction enterCell: the dot,
     then the energizer or the kind a plugin claims), the spawn queue's
     release (spawn hero.release), the goals' world.dots, and, unless that
     ended the run, the turn (lifecycle hero.atCenter: turn by want, stop at
     a wall, or the heading goes on). The camera turn is lifecycle.js
     rotateCamTo. */
  // after the goals' world.dots: a row that ended the run stops here
  // (решава се ПРЕДИ killCheck на същия substep, substep спира при state !==
  // "play" => ако героят би умрял в substep-а, в който взима последното,
  // победата стои)
  const AFTER_GOALS = {
    [GOAL.end]: () => undefined,
  };
  const turnAtCenter = (h) => MACH.value("lifecycle", "hero", "atCenter", w, h);
  function heroAtCenter(h){
    const key = cellKey(h);
    // mode (Siege Task 13): an owned row (the siege's dot and tower rows) is
    // more specific than the base/towers row; the energizer's power window
    // is by mode too (classic the full one, conquest/owned the short one)
    const at = { mode: w.mode, subj: { a: h }, key };
    // cells-as-data Task 3: each [layer, kind] of the cell (w.at, in
    // cells.json enterOrder: terrain, dot, item) is an enterCell for its
    // rules; a kind with no row does nothing (the terrain's, today).
    // енерджър-клетка, която добавка е взела (кула) = нейният вид и ред.
    // A cell a plugin claims (kindAt) fires on every pass, energizer or not:
    // its row decides (takeTower is a no-op once the energizer is gone; the
    // siege flag changes hands on every pass).
    const c = cellOf(h);
    for (const [, kind] of w.at(c.x, c.y)) w.fire("enterCell", "hero", kind, at);
    // Spawn-тригерите са по ОБРАНИ ТОЧКИ (в арената няма „нагоре").
    MACH.value("spawn", "hero", "release", w, h);
    // Победа = ВСИЧКИ точки обрани (goals world.dots: classicCleared;
    // conquestCleared also wants every plugin goal met; owned has no row).
    (AFTER_GOALS[MACH.value("goals", "world", "dots", w, w)] ?? turnAtCenter)(h);
  }
  // artifacts Task 3: hero h set on cell (cx, cy) at its centre, facing and
  // wanting `heading`, the move carry dropped; `moving` stays as it is. It
  // enters the cell the way normal movement does (heroAtCenter), so what
  // lies there is picked up.
  w.placeHero = function(h, cx, cy, heading){
    h.x = cx * SCALE; h.y = cy * SCALE;
    h.h = heading; h.want = heading;
    h.bacc = 0;
    heroAtCenter(h);
  };

  /* -------- духове ------------------------------------------------------*/
  // The heading comes from the steering controller (controllers/ghost-steer.js,
  // state machine Task 4); which target (order, template, chase, flee,
  // wander) the ghostBehavior layer says (Task 8: its states and methods in
  // src/core/machine/ghost-aim.js, its rows in config/layers/ghostBehavior.json).
  // The leading hero (spawn queue) is the spawn layer's check leads (Task 13).
  // B0 T10: съхранен шаблон (от снап) — валиден ли е за този свят? why|null.
  // Проверката е на шаблона (template.valid); без valid() = отказ.
  // Ghost modifiers T1: an entry with its own `mod` key needs a loaded mod
  // (PB.mods), checked before the template's valid(); no key = no modifier.
  w.templateValid = function(p){
    if (Object.hasOwn(p, "mod") && PB.mods.indexOf(p.mod) < 0) return "bad mod";
    const t = typeof p.kind === "string" ? TPL.get(p.kind) : undefined;
    if (!t) return "bad kind";
    return t.valid ? t.valid(w, p) : "not restorable";
  };
  // ambush-pincer Task 1: the owner's template for ghost `ghost` changes
  // (entry = the template's params, or null = cleared); then every onTplSet
  w.tplSet = function(ghost, entry){
    w.tpl[ghost] = entry;
    for (const f of HK.onTplSet) f(w, ghost);
  };
  // B0 T10: съседната клетка, към която духът g би бягал от героя h
  // (ключ x*1000+y), null = няма накъде. Бягството (scatterMode "flee"):
  // кандидатът с най-голямо BFS разстояние от героя, до SEARCH_DEPTH.
  w.fleeCell = function(g, h){
    const d = steerAway(g, cellOf(h), GHOST_MAZE, NUM.SEARCH_DEPTH);
    if (d < 0) return null;
    const c = cellOf(g);
    return (c.x + DIRS[d][0]) * CELL_KEY + c.y + DIRS[d][1];
  };
  // state machine Task 5: the world's machine (the layers: speed, states,
  // interaction, movement, ghostBehavior and the plugins'), a function
  // object: not in serialize, snapshot or hashes.
  w.machine = MACH;
  // state machine Task 9: what the timers layer's rows call (machine/timers.js):
  // spawnEnergizer. A function: not serialized. (The check frightHeld reads
  // the timers layer's world.hold rows itself since Task 16.)
  // w.spawnEnerg draws from rnd: the core and the machine only, never a View.
  w.spawnEnerg = () => MACH.value("spawn", "world", "energizer", w, w);
  // state machine Task 13: the plugins' data hooks the lifecycle layer's
  // methods run (onReset, onOwned, onEnterOwned: machine/lifecycle.js), and
  // the plugins' commands (PB.cmds: data, {k: {check, apply}}) its states
  // check and its method applies. Functions and frozen data: not serialized.
  w.runHooks = (name) => { for (const f of HK[name]) f(w); };
  w.cmds = PB.cmds;
  // ghost modifiers T3: the ghost's tags (state machine Task 16: the rows of
  // the layer ghostTemplate at ghost.tags, each adding its plugin's tags, in
  // plugin order; was the hook ghostTags), no repeats; owned + template
  // only, else []. The View reads them (src/core/visibility.js); the sim
  // never does.
  w.ghostTags = function(g){
    if (w.mode !== "owned" || !w.tpl[g.ci]) return [];
    return [...new Set(MACH.value("ghostTemplate", "ghost", "tags", w, g) ?? [])];
  };
  // a ghost at a cell center: trapped (no open neighbour) = it stays for
  // good; else the ghostBehavior layer turns it (g.h, g.rest) and answers
  // true = stay this tick (no step now). Owned: obeying (the order, layer
  // ghostOrder) → templated (the template, layer ghostTemplate) → roaming;
  // the fright does not stop a template (in owned it is only speed, nobody
  // eats ghosts). Classic: panicking → fleeing / straying → chasing →
  // wanderDot / wanderOpen. g.ci = its index in w.ghosts (never removed).
  function aimGhost(g){
    const { x: gx, y: gy } = cellOf(g);
    if (!openNeighbors(gx, gy).length){ g.rest = REST_FOREVER; return false; }   // капан: стои
    return MACH.value("ghostBehavior", "ghost", "target", w, g) === true;
  }

  // B0 T10: дух, роден в owned, получава изричен празен шаблон (null) —
  // w.tpl е по един запис на дух, не разчита на undefined
  function ownedSlot(){
    if (w.mode === "owned") w.tpl[w.ghosts.length - 1] = null;
  }
  // state machine Task 10: the spawn layer's world.ghost (machine/spawn.js):
  // the nest in turn on a fixed map, else a far random cell; then its rest
  function spawnGhost(){
    return MACH.value("spawn", "world", "ghost", w, w);
  }
  // the new ghost at the spot s = {x, y, h} (cells), resting `rest` ms; the
  // spawn layer's spawnRest calls it. Returns the ghost.
  w.addGhost = function(s, rest){
    const g = { x: s.x * SCALE, y: s.y * SCALE, h: s.h, ci: w.ghosts.length,
                moving: true, rest, side: 1, inWall: 0 };
    w.ghosts.push(g);
    ownedSlot();
    return g;
  };

  // cool: a ghost death asked for it (row startCool). Hero-vs-hero deaths
  // (killHero "b") ask for no cool: in conquest they fail the attempt via w.cq.
  // state machine Task 11: the goals layer's world.death, subject {cool}:
  // attemptLost (conquest: the world waits coolTicks and resets), exitWon /
  // allCaught (classic); owned has no row: the dead stay dead, no end.
  function resolveEnd(cool){
    MACH.value("goals", "world", "death", w, { cool });
  }

  // B0 T10: dim gTpl на допира — стойността на шаблона на духа (template
  // gTpl(), напр. "patrol-aggressive"); "none" без шаблон, извън owned и за
  // „очи" (изяден дух не убива). Fright не я сменя (виж слоя ghostBehavior).
  // (the state orderable = owned and not eaten; a ghost without a template,
  // or a template without gTpl, reads "none")
  const TPL_NONE = () => "none";
  const tplKey = (p) => ((p && TPL.get(p.kind)?.gTpl) || TPL_NONE)(p);
  const GTPL = { true: (g) => tplKey(w.tpl[g.ci]), false: TPL_NONE };
  function gTplOf(g){
    return GTPL[MACH.states(w, g, ["orderable"]).length === 1](g);
  }
  function killCheck(){
    // убийството е непрекъснато: проверка всеки substep, отрязват се
    // ВСИЧКИ попадения от позициите ПРЕДИ триенето (консистентно при N).
    // С активен енерджър обратното: духът се „рестартира" (телепорт далеч,
    // както в оригинала), а безправният играч умира от правия.
    const victims = [];   // {h, by} — by е маркер за екрана (deadTo), не
    // симулационно състояние: пишува се ЕДНЪЖ при смъртта от
    // детерминистично събитие, затова липсва в snapshot/tickHash.
    // Ако физиката някога го прочете — задължително влиза в хаша.
    const repelled = [];
    // герой×дух = ред от слоя interaction (event "collide");
    // редовете само трупат в out, прилага се след прохода (ред както преди)
    const out = { victims, repelled, cool: false, block: false };
    // B0 T9: rel classic = "none"; conquest/owned = собственикът ли е героят
    // (ghostTouch). Редът block тук само вдига out.block, който killCheck
    // не чете: стената е в heroWall/ghostWall.
    for (const h of w.heroes){
      for (const g of w.ghosts){
        const dx = g.x - h.x, dy = g.y - h.y;
        if (dx * dx + dy * dy >= KILL2) continue;
        ghostTouch(h, g, out);
        if (!g.eaten) break;              // „очите" не спират търсенето
      }
    }
    // играч хваща играч = ред от слоя interaction (collide hero hero, siege Task 14):
    // всяка наредена двойка живи герои под KILL2, по ред на мястото (a, после
    // b). killHero "b" трупа жертвата; block тук не прави нищо
    // (блокирането е в heroWall). Със днешните редове: безправният умира от
    // правия, еднакво състояние = без убийство (Adit, ное 2026); жертва на
    // двама прави носи „by" на по-малкото място, както преди.
    for (let a = 0; a < w.heroes.length; a++){
      const ha = w.heroes[a];
      if (!ha.alive) continue;
      for (let b = 0; b < w.heroes.length; b++){
        const hb = w.heroes[b];
        if (b === a || !hb.alive) continue;
        const dx = ha.x - hb.x, dy = ha.y - hb.y;
        if (dx * dx + dy * dy >= KILL2) continue;
        heroTouch(ha, hb, out);
      }
    }
    // Изяден дух = „очи": телепорт в гнездото/далеч + RESPAWN_MS почивка,
    // след която revive като обикновен. Не е премахнат от масива — кастинг
    // си остава неговият, а maxGhosts не се преизпълва.
    // state machine Task 10: the spawn layer's ghost.repel (machine/spawn.js)
    for (const g of repelled) MACH.value("spawn", "ghost", "repel", w, g);
    w.killHeroes(victims, out.cool);
  }
  // bombs Task 5 (Ruling 13): the one death path, shared by killCheck and
  // the bombs plugin's flameHits. victims: [{h, by}] (by: the deadTo marker);
  // cool: the pass asked to fail the attempt (see resolveEnd). A function,
  // not state: not serialized.
  // Economy Task 4: first the lifecycle's hero.spare (subject {hero}): a
  // row that answers true (the mission plugin's useRescue) spares the hero;
  // only the rest die. Returns the victims that really died.
  const spared = (q) => MACH.value("lifecycle", "hero", "spare", w, { hero: q.h }) === true;
  w.killHeroes = function(all, cool){
    const victims = all.filter((q) => !spared(q));
    // state machine Task 13: the lifecycle layer's hero.die (alive and
    // moving false, the death marker), subject {hero, by}
    for (const q of victims) MACH.value("lifecycle", "hero", "die", w, { hero: q.h, by: q.by });
    // artifacts Task 2 (spec §6.5: only death resets hp): a real victim's hp
    // goes back to the start, so every later revive (a seat in/back, a
    // reseat) brings it back whole; a spared hero never got here
    for (const q of victims) q.h.hp = NUM.HERO_HP;
    // Siege Task 16: the plugins' follow-up per death (siege: counter, flags)
    for (const q of victims) for (const f of HK.onHeroDie) f(w, q.h);
    if (victims.length) resolveEnd(cool);
    return victims;
  };

  // artifacts Task 2 (spec §6.5): a hit that takes life points. source
  // "bomb" | "shot"; by: the deadTo marker if it kills. In order: a shield
  // window (siege, mission safe) blocks it all; the lifecycle's hero.hurt
  // rows (subject {hero, amount, source}) answer what is left over (no row:
  // the full amount); nothing left = "none"; the source's kill rule or hp at
  // 0 kill through killHeroes (a rescue spares: "hurt", hp as the rescue
  // left it); otherwise the rest comes off hp. -> "none" | "hurt" | "died".
  // A dead hero takes nothing ("none": no second hero.die). An unknown
  // source throws. The kill rule per source reads this world's numbers
  // (BOMB_KILLS: 0/1).
  const KILLS = { bomb: () => !!NUM.BOMB_KILLS, shot: () => false };
  const NO_HURT = "none", HURT = "hurt", DIED = "died";
  const HURT_COOL = false;                    // a hurt death asks no cooldown
  w.hurtHero = function(h, amount, source, by){
    if (!Object.hasOwn(KILLS, source)) throw new Error("hurtHero: unknown source " + source);
    if (!h.alive || shieldOn(w, h)) return NO_HURT;
    const left = MACH.value("lifecycle", "hero", "hurt", w, { hero: h, amount, source }) ?? amount;
    if (left <= 0) return NO_HURT;
    if (KILLS[source]() || h.hp - left <= 0){
      const died = w.killHeroes([{ h, by }], HURT_COOL).some((q) => q.h === h);
      return died ? DIED : HURT;
    }
    h.hp -= left;
    return HURT;
  };

  /* ---------- substep: ЕДНАКВА стъпка за всеки ========================*/
  // state machine Task 5: every hero and every ghost has its own pace and
  // factor from the speed layer ({pace, k}, w.machine). Each keeps a carry
  // in ‰ of a mc (h.bacc / g.bacc): the whole mc move, the rest waits for the
  // next substep, so no ground is lost to rounding. The ghosts no longer
  // follow the hero: they move while every hero stands; the world is frozen
  // only with no hero alive, or out of play.
  const speedOf = (kind, o) => MACH.value("speed", kind, "pace", w, o);
  function carry(o, mil){
    o.bacc = (o.bacc || 0) + mil;
    const mc = (o.bacc / PERMILLE) | 0;
    o.bacc -= mc * PERMILLE;
    return mc;
  }
  // the phase detector's question: may this actor ("hero" / "ghost") be on
  // the body's cell — its own passage grid, the one it moves on, not w.cell
  // (open for every actor): a cell only a hero may enter is a hero's ground
  const inOpenFor = (who) => (m) => { const c = cellOf(m); return w.openFor[who](c.x, c.y); };
  const heroInOpen = inOpenFor("hero"), ghostInOpen = inOpenFor("ghost");
  function substep(){
    let lead = null;
    for (const h of w.heroes) if (h.alive){ lead = h; break; }
    if (lead === null) return;
    // w.ct (effects layer) = the first alive hero's pace, as before
    w.ct = speedOf("hero", lead).pace;
    // state machine Task 9: the hero's power countdown is timers.hero.substep
    for (const h of w.heroes) MACH.value("timers", "hero", "substep", w, h);
    // state machine Task 13: the lifecycle layer's hero.resume (an idle
    // hero: alive and stopped; at a centre by want or heading, off it along
    // its axis only, the want waits for the next centre)
    for (const h of w.heroes) MACH.value("lifecycle", "hero", "resume", w, h);
    for (const h of w.heroes){
      if (!h.alive || !h.moving) continue;
      const hbud = carry(h, heroBudgetMil(speedOf("hero", h)));
      if (hbud > 0) moveHero(h, hbud, HERO_MAZE, heroEmit);
    }
    if (w.state !== "play") return;
    // state machine Task 9, timers.world.substep: the panic w.frt (while one
    // alive hero has power, as in the original; a plugin may hold it off,
    // a timers world.hold row: siege in owned, spec §7.1) and the scatter window w.sct (from
    // the start of the ATTEMPT in conquest, cq.t0; classic: w.tick). Both
    // derived: no new mutable layer, no hole in the snapshot.
    MACH.value("timers", "world", "substep", w, w);
    // timers.ghost.substep: a resting ghost counts down and waits; an eaten
    // one whose rest ran out revives (from the nest) and moves
    for (const g of w.ghosts){
      if (!g.moving) continue;
      if (MACH.value("timers", "ghost", "substep", w, g) === TIMER.wait) continue;
      const gb = carry(g, ghostBudgetMil(speedOf("ghost", g)));
      if (gb > 0) moveGhost(g, gb, GHOST_MAZE, ghostEmit);
    }
    killCheck();
    // ФАЗА-детектор:>= 3 последователни стъпки в стена = летене
    for (const m of w.heroes){
      if (!m.alive) continue;
      if (heroInOpen(m)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= PHASE_STEPS && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + m.x + "," + m.y +
                    " h=" + m.h + (m.side === 0 ? " ПАКМАН" : " дух");
      }
    }
    for (const g of w.ghosts){
      if (ghostInOpen(g)) g.inWall = 0;
      else if ((g.inWall = (g.inWall || 0) + 1) >= PHASE_STEPS && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + g.x + "," + g.y +
                    " h=" + g.h + " дух";
      }
    }
  }

  /* ---------- tick: входът влиза ПЪРВИ, после 10 substep-а -------------
     frame = масив кодове по герой (0..4); отсъстващ/undefined = 0. */
  // state machine Task 9: the timers layer's phases, in this fixed order
  // (the note in src/config/layers/timers.json): cool -> world.cool; play ->
  // world.tick (the plugins' timers), world.schedule (the energizer), the
  // input, the substeps (hero.substep, world.substep, ghost.substep).
  function tick(frame){
    w.out = [];
    if (w.state === "cool"){
      // conquest-изчакване: тиковете вървят, нищо не се движи и не се чете
      // вход; timers.world.cool: reset-ът на опита, щом дойде coolUntil
      w.tick++;
      MACH.value("timers", "world", "cool", w, w);
      return;
    }
    if (w.state !== "play") return;
    // the plugins' per-tick timers (returning dots/energizers; were onTick)
    MACH.value("timers", "world", "tick", w, w);
    // периодичен енерджър: на всеки energizers.recharge тика (ако има място)
    // conquest: графикът е спрямо началото на опита (cq.t0) — опит 2+ също
    // взима бонуса на първия си play-тик, както опит 1
    // Task 8 bombs (controller ruling): only while the tick is still in play
    // — a flame death in world.tick (over / cool) draws no energizer or box
    if (w.state === "play") MACH.value("timers", "world", "schedule", w, w);
    for (let i = 0; i < w.heroes.length; i++){
      const h = w.heroes[i];
      if (!h.alive) continue;
      // the seat's input code through the intent layer (final review:
      // turn left / right, turn back; machine/intent.js), by its name
      const code = frame ? ((frame[i] | 0) || 0) : 0;
      MACH.value("intent", "hero", INTENT[code] ?? INTENT[0], w, h);
    }
    powAtTick = w.heroes.map(h => h.pow > 0);   // hero x hero, owned (heroPowState)
    for (let s = 0; s < TICK_MS / SUB_MS && w.state === "play"; s++){
      substep();
      w.simMs += SUB_MS;
    }
    w.tick++;
    ENDED[w.state !== "play"](w);
  }
  // artifacts Task 9 fix 1 (spec §6.9 "never doubles"): a play tick that
  // ended the run (win / over / cool, wherever in the tick) fires onEnd, so
  // a plugin can tell what the tick changed before the world stops
  const ENDED = {
    true:  (w) => { for (const f of HK.onEnd) f(w); },
    false: () => undefined,
  };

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
  // takeStart / resetAttempt are the lifecycle layer's world.created and
  // world.reset (state machine Task 13, machine/lifecycle.js): светът се
  // връща в изходно положение (спецификация §3.4); духовете се раждат
  // наново през rnd() — детерминистично, веригата е обща за всички.
  // видът на клетка според добавките (spawn layer cell.kind: a plugin's row,
  // e.g. towers' "tower"), иначе undefined. Pure: no rnd. One claim at most:
  // two active states with a cell.kind row for the same cell throw (no
  // last-plugin-wins). It is checked here, at the cell: two plugins' rows
  // under different states may well be exclusive, which only the cell tells
  // (the same state's row twice already throws at load: a duplicate leaf).
  const KIND_STATES = MACH.rowStates("spawn", "cell", "kind");
  const CLAIM = {
    0: () => undefined,
    1: (cell) => MACH.value("spawn", "cell", "kind", w, cell),
  };
  const claimedTwice = (cell, by) => {
    throw new Error("cell " + cell.key + " claimed twice: " + by.join(", "));
  };
  function kindAt(key){
    const cell = { key }, by = MACH.states(w, cell, KIND_STATES);
    return (CLAIM[by.length] ?? claimedTwice)(cell, by);
  }
  w.kindAt = kindAt;
  // cells-as-data Task 3: w.at(x, y) -> [[layer, kind], ...] what the cell
  // holds, in cells.json enterOrder, a layer that holds nothing left out;
  // a cell off the map holds only the wall terrain.
  // One asker per enterOrder name: (key, x, y) -> its kind | undefined.
  // item: the kind a plugin claims (kindAt), else the energizer.
  const AT_ASK = {
    terrain: (key, x, y) => CELL_KINDS.terrainName[w.maze[y * COLS + x]],
    dot:     (key) => (w.dots.has(key) ? "dot" : undefined),
    item:    (key) => kindAt(key) ?? (w.energ.has(key) ? "energizer" : undefined),
  };
  const noAsker = CELLS.enterOrder.filter((layer) => !own.call(AT_ASK, layer));
  if (noAsker.length)
    throw new Error("createWorld: cells.json enterOrder has no asker for " + noAsker.join(", "));
  // off the map: the terrain the parse fills a short row with (wall; the
  // passage grid shuts it for every actor), nothing else — no wrap to the
  // next row
  const OFF_ASK = { terrain: () => CELL_KINDS.terrainName[CELL_KINDS.wallCode] };
  const nothing = () => undefined;
  const AT_ORDER = CELLS.enterOrder.map((layer) => [layer, AT_ASK[layer], OFF_ASK[layer] ?? nothing]);
  const inMap = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;
  w.at = (x, y) => {
    const on = inMap(x, y), key = on ? cellAt(x, y) : undefined, out = [];
    for (const [layer, ask, off] of AT_ORDER){
      const kind = on ? ask(key, x, y) : off(key, x, y);
      if (kind !== undefined) out.push([layer, kind]);
    }
    return out;
  };
  /* ---------- owned (B0 T9) -------------------------------------------
     Спечелен conquest-лабиринт става спокойно място. The lifecycle layer
     (state machine Task 13, machine/lifecycle.js): world.enterOwned is the
     shared part of the command own (core-cmds, w.enterOwned) and
     owned:true (world.owned: the won shape without a w.rnd() draw, then
     enterOwned): mode, play, no power, no fright, no templates, the dots
     full again (cq.start.dots), no spawn queue (Fix round 1, I1: the
     ghosts stay as many as at conquest), then onEnterOwned. cq stays:
     t0/coolUntil/attempt are in the hash. */
  w.enterOwned = () => { MACH.value("lifecycle", "world", "enterOwned", w, w); };
  /* applyCmd(seat, c) -> boolean: командите, вторият детерминистичен вход
     до движението. Приложението/релето ги подава в началото на тика, преди
     stepTick, по ред на мястото, после по ред на пристигане. Командите са
     на добавките (PB.cmds, мрежов протокол §6.2): c.k избира записа, check
     решава правата, apply пипа света — the lifecycle layer's seat.cmd
     (state machine Task 13): cmdAllowed applies it (true); no row =
     false and nothing changes, the same on every machine. */
  const applyCmd = (seat, c) => MACH.value("lifecycle", "seat", "cmd", w, { seat, cmd: c }) === true;
  /* applySys(seat, ev): a seat event (net protocol §6.1): the seat came
     in, went out, went away or came back. The net only says what happened;
     the machine's seats layer decides what it means (state machine Task 12,
     was the hooks onSeatIn/Out/Away/Back): a plugin's state that takes the
     event (siege), else the core's row seatFree: in/back put the hero on
     the scene, out/away take it off, moving=false either way: exactly the
     old stage write. A seat without a hero is a no-op; an unknown kind
     throws (the same on every machine). */
  function applySys(seat, ev){
    const k = ev && ev.k;
    if (!SEAT_KINDS.includes(k)) throw new Error("applySys: unknown kind " + k);
    const h = w.heroes[seat];
    if (!h) return;
    MACH.value("seats", "hero", k, w, { hero: h, seat, kind: k });
  }
  // часовникът на owned-лабиринта отначало (за снапа на релето, T11/T16).
  // Siege Task 12: a snap with fewer heroes than this world's seats (the
  // owner's 1-seat conquest room) grows to nHeroes here: each missing seat
  // gets its start spot, off the scene (alive false) until it comes in.
  // Page and relay both restore then rebase, so both grow the same way.
  function rebase(){
    if (w.mode !== "owned") throw new Error("rebase: only in owned");
    w.tick = 0; w.simMs = 0;
    w.cq.t0 = 0; w.cq.coolUntil = -1;
    grow();
  }
  // Siege Task 18 fix round 1: the growth half of rebase alone, in any
  // mode and with the clock kept — the relay turns the live 1-seat room of
  // a win into its SIEGE_SEATS room from the win snap (restore + grow);
  // the page only restores the grown data (the wake bundle's base).
  function grow(){
    if (w.heroes.length < nHeroes){
      const sp = freeSpots(nHeroes);
      for (let i = w.heroes.length; i < nHeroes; i++){
        const h = newHero(i, sp[i]);
        h.alive = false;
        w.heroes.push(h);
      }
    }
  }
  function cqSnap(){
    if (!w.cq) return "";
    // маската на взетите кули идва от добавката (legacyHash); без добавки = 0
    const m = HK.legacyHash.length ? HK.legacyHash.map(f => f(w)).join(":") : 0;
    return "|Q" + m + "," + w.cq.attempt + "," + w.cq.coolUntil + "," + w.cq.t0 +
           (w.conquered ? "C" : "");
  }

  /* ---------- хук за тестове/мрежа: snapshot и hash --------------------*/
  function snapshot(){
    let s = w.state.charCodeAt(0) + "," + w.tick + "," + w.dots.size +
            "," + w.spawnQueue.length + "," + w.ghosts.length +
            "," + w.energ.size;
    for (const h of w.heroes){
      s += "|H" + h.x + "," + h.y + "," + h.h + "," + h.want + "," +
           (h.moving ? 1 : 0) + "," + (h.alive ? 1 : 0) + "," +
           (h.done ? 1 : 0) + "," + h.score + "," + (h.pow > 0 ? 1 : 0) +
           "," + h.hp;
    }
    for (const g of w.ghosts){
      s += "|G" + g.x + "," + g.y + "," + g.h + "," + (g.moving ? 1 : 0) +
           "," + g.rest + "," + (g.eaten ? 1 : 0);
    }
    return s + cqSnap();
  }
  function tickHash(){
    // rolling hash = snapshot + dots ключовете в insertion order (детермин.)
    let s = snapshot();
    for (const k of w.dots) s += "," + k;
    return fnv1a(s);
  }
  // Етап 2 (DESIGN-layers-v2): същият материал, но разсятен по слоеве —
  // за АТРИБУЦИЯ на дивергенция и за manifest-а на веригата. НЕ е нов
  // wire-хеш: tickHash си остава единният truth (няма втори източник).
  // Conquest-суфиксът (|Q…, последен в snapshot-а) се отрязва ПРЕДИ
  // разсяката и влиза в слоя dots (състоянието на картата: точки, кули) —
  // иначе пада в отрязаните H/G-сегменти. В classic суфиксът е "" =>
  // checksum-ите са бит-идентични с преди. net-layers.js project() = същото.
  function layerChecksums(){
    const s = snapshot(), q = cqSnap();
    const sp = s.slice(0, s.length - q.length).split(/(?=\|[HG])/);
    const dots = [...w.dots].join(",");
    return {
      live: fnv1a((sp[1] || "") + (sp[2] || "")),
      dots: fnv1a((sp[0] || "") + q + (dots ? "," + dots : "")),
    };
  }
  /* ---------- serialize/restore — state transfer за late-join (v2) ----
     v2 (B0 T3): заглавие (seed, RNG-позиция, tick, state, msg, simMs,
     loopErr) + layers: {id: json} от регистъра на пластовете. Носи ВСИЧКО,
     от което продължението на симулацията зависи: Set-овете с РЕДА на
     вмъкване (tickHash зависи от него), таймерите/трупачите на движителите
     и RNG-позицията (seed + брой тегления). terrain е STATIC — пътува само
     сумата му (друг лабиринт = отказ). Снап без seed не е възстановим:
     restore хвърля, не гадае (невалиден вход = отказ). v1 не се чете. */
  function serialize(){
    return JSON.stringify({
      v: SNAP_V,
      seed: seedU, rn: rndN, tick: w.tick, state: w.state, msg: w.msg, msgArgs: w.msgArgs,
      simMs: w.simMs, loopErr: w.loopErr,
      layers: LS.serialize(w)
    });
  }
  function restore(str){
    const d = (typeof str === "string") ? JSON.parse(str) : str;
    if (!d || d.seed === null || d.seed === undefined)
      throw new Error("restore: snapshot без seed — възстановяването е невъзможно");
    // artifacts T10: стар формат се вдига от плъгините (кука upgradeSnap) преди проверката
    const up = HK.upgradeSnap.reduce((acc, f) => f(acc, w), d);
    restoreUp(up);
  }
  function restoreUp(d){
    if (d.v !== SNAP_V) throw new Error("restore: непознат формат на снапа v=" + JSON.stringify(d.v));
    // LS.restore проверява всички пластове ПРЕДИ да пипне w (отказ, не гадаене)
    LS.restore(w, d.layers);
    w.tick = d.tick; w.state = d.state; w.msg = d.msg; w.msgArgs = d.msgArgs ?? null;
    w.simMs = d.simMs; w.loopErr = d.loopErr;
    // RNG-пазач: СЪЩИЯТ seed, зареден до СЪЩИЯ брой тегления. Нов свят с
    // един и същи opts е консумирал същия prefix при генерирането, но тук
    // веригата се подновява изцяло — позицията е абсолютна (rndN от снапа).
    _r0 = mulberry32(d.seed >>> 0);
    for (let i = 0; i < d.rn; i++) _r0();
    rndN = d.rn;
  }
  // per-layer checksums {terrain, pickups, actors, effects, ownership}
  // (B0, new); tickHash/layerChecksums above stay the legacy sensors
  function layerSums(){ return LS.sums(w); }
  // net §6.3: the hash peers compare (H, catch-up, the relay's snapshot
  // check). No plugin layers (classic) = tickHash bit for bit; otherwise
  // tickHash + the plugin layers' checksums (LS.wireIds: sorted by id, the
  // value layerSums() gives), so a plugin-layer desync is seen on the wire.
  function wireHash(){
    const h = tickHash();
    if (!LS.wireIds.length) return h;
    return fnv1a(String(h) + "|" +
                 LS.wireIds.map(id => id + ":" + (LS.byId[id].checksum(w) >>> 0)).join(","));
  }

  /* ---------- старт -----------------------------------------------------*/
  w.reach = reachFrom(PSX, PSY);
  // conquest: добавките (кулите) стъпват тук — onCreate вади клетките си
  // от стартовите точки ПРЕДИ dots0 (иначе 100% е недостижимо); кулата е
  // енерджър в w.energ (вземането = редът takeTower от heroAtCenter).
  w.conquered = false;                        // conquest: true = победа (cqSnap)
  if (w.mode === "conquest") w.cq = initConquest();
  for (const f of HK.onCreate) f(w);
  w.dots0 = w.dots.size;
  // Героите НЕ раждат в една клетка: при 6-ма е тълпа, а с взаимното
  // убийство щяха да се избият още в тик 0. Търсим отворени клетки по
  // спирала около старта — без rnd(), за да остане светът възпроизводим.
  // spawn.heroGap: no two start spots closer (mc, squared here)
  const GAP2 = NUM.HERO_GAP * NUM.HERO_GAP;
  function freeSpots(n){
    const out = [], sx = PSX, sy = PSY;
    for (let r = 0; r <= NUM.HERO_RING && out.length < n; r++){
      for (let dy = -r; dy <= r && out.length < n; dy++)
        for (let dx = -r; dx <= r && out.length < n; dx++){
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const gx = sx + dx, gy = sy + dy;
          if (!w.cell(Math.round(gx), Math.round(gy))) continue;
          if (out.some(q => ((q[0] - gx) * (q[0] - gx) + (q[1] - gy) * (q[1] - gy)) * SCALE * SCALE < GAP2)) continue;
          out.push([gx, gy]);
        }
    }
    while (out.length < n) out.push([sx, sy]);
    return out;
  }
  // Siege Task 16 (spec §7.1 "Къде влиза нападателят"): the cell a seat
  // enters at: its start spot, or the nearest open cell (BFS from it,
  // neighbours in DIRS order) with no other alive hero and no ghost (eyes
  // aside) closer than KILL2 to its centre; none free = the start spot.
  // Pure, no w.rnd() draw.
  function entrySpot(seat){
    const sp = freeSpots(Math.max(nHeroes, seat + 1))[seat];
    const sx = Math.round(sp[0]), sy = Math.round(sp[1]);
    const near = (o, px, py) => (o.x - px) * (o.x - px) + (o.y - py) * (o.y - py) < KILL2;
    const free = (x, y) => {
      const px = x * SCALE, py = y * SCALE;
      for (const o of w.heroes) if (o.id !== seat && o.alive && near(o, px, py)) return false;
      for (const g of w.ghosts) if (!g.eaten && near(g, px, py)) return false;
      return true;
    };
    const seen = new Set([cellAt(sx, sy)]), q = [[sx, sy]];
    for (let i = 0; i < q.length; i++){
      const [x, y] = q[i];
      if (free(x, y)) return [x, y];
      for (const [nx, ny] of openNeighbors(x, y)){
        const k = cellAt(nx, ny);
        if (!seen.has(k)){ seen.add(k); q.push([nx, ny]); }
      }
    }
    return [sx, sy];
  }
  function newHero(i, sp){
    return { id: i, x: sp[0] * SCALE, y: sp[1] * SCALE, h: 0, want: 0,
             moving: false, rest: 0, alive: true, done: false, deadTo: null,
             score: 0, side: 0, inWall: 0, pow: 0, hp: NUM.HERO_HP,
             camTarget: 0, lastTurnDir: -1 };
  }
  const spots = freeSpots(nHeroes);
  for (let i = 0; i < nHeroes; i++) w.heroes.push(newHero(i, spots[i]));
  // начални духове: 2 за соло (както v2); при N — повече, до maxGhosts
  // начални духове: 2 за соло (както v2); при фиксирана карта = 1 (Блинки)
  // Siege Task 12: opts.ghosts (the count at conquest) overrides it
  if (opts.ghosts !== undefined && opts.ghosts > w.maxGhosts)
    throw new Error("ghosts: " + opts.ghosts + " is above maxGhosts " + w.maxGhosts);
  const n0 = opts.ghosts !== undefined ? opts.ghosts
    : Math.min(w.maxGhosts, NUM.GHOSTS_START_FIX
                           + (((nHeroes - 1) / NUM.GHOST_PER_HEROES) | 0));
  for (let i = 0; i < n0; i++) spawnGhost();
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
  w.snapshot = snapshot;
  w.tickHash = tickHash;
  w.layerChecksums = layerChecksums;
  w.layerSums = layerSums;
  w.wireHash = wireHash;
  w.serialize = serialize;
  w.restore = restore;
  // Сензор за карта (Етап 2): ЕДНА реализация в к-а — релей, страница и
  // харнеси смятат един и същи стринг; сравним МЕЖДУ имплементациите.
  // Покрита dims + стеновите бити — произходът (генератор/файл) е
  // безразличен: еднакъв стринг = еднакъв лабиринт.
  w.mazeId = function(){
    return COLS + "x" + ROWS + ":" + fnv1a(w.maze.join(""));
  };
  // тестови инжекции (само за харнеса; render/бот ги ползват)
  w.setPos = function(i, xCell, yCell, h){
    const p = w.heroes[i];
    if (!p) return;
    p.x = Math.round(xCell * SCALE); p.y = Math.round(yCell * SCALE);
    p.h = h; p.want = h; p.moving = true;
  };
  w.ghostSet = function(i, xCell, yCell, h, rest){
    const g = w.ghosts[i];
    if (!g) return;
    g.x = Math.round(xCell * SCALE); g.y = Math.round(yCell * SCALE);
    g.h = h; g.rest = rest; g.moving = true;
  };
  w.setWant = function(i, dir){
    const p = w.heroes[i];
    if (p) p.want = dir;
  };
  w.snap0 = function(){
    const h = w.heroes[0];
    return { state: w.state, x: h.x / SCALE, y: h.y / SCALE, h: h.h,
             want: h.want, moving: h.moving, score: h.score,
             dist: w.dots0 - w.dots.size };
  };
  return w;
}

export { createWorld, fnv1a, parseLayout, SCALE, TICK_MS, SUB_MS, KILL2 };
