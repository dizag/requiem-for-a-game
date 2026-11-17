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
     всяка стъпка проверява cellOpen и на двете клетките -> фазенето
     през стени е невъзможно по конструкция.
   - Завои само на център; spреният resumeCheck потегля по want или h.
   - Решението на духа (BFS преследване / 85% шанс ход) минава само
     през seed-ранд. Render не консумира ранд.
   - Редът в substep е фиксиран: героите, после духовете, после допирите
     (killCheck); спрял герой не спира духовете (state machine Task 5).
   ===================================================================== */
"use strict";
import { fnv1a } from "./hash.js";
import { createLayerSet } from "./layers/registry.js";
import { loadPlugins } from "./plugins.js";
import { STD_PLUGINS, pluginsFor } from "../plugins/index.js";
import { DEFAULTS, mergeNumbers } from "../config/numbers.js";
import { compileList } from "./decide.js";
import { SCALE, TICK_MS, SUB_MS, DIRS, PERMILLE, CELL_KEY } from "./units.js";
import { moveHero, heroBudgetMil } from "./controllers/hero-move.js";
import { moveGhost, ghostBudgetMil } from "./controllers/ghost-move.js";
import { createMachine } from "./machine/machine.js";
import { probeInteraction, scratchOut, walls } from "./machine/probe.js";
import { steerToward, stepToward, steerAway, wander } from "./controllers/ghost-steer.js";
import GHOST_CONTROL from "../config/decisions/ghost-control.json" with { type: "json" };
// ambush-pincer Task 1: who commands an owned ghost, first to last (an order,
// the owner's template, the random walk). Checked once, at module load.
const CONTROL = compileList("ghost-control.sources", GHOST_CONTROL.sources,
                            ["order", "template", "walk"]);

const GHOSTS_MAX = 16;              // горна граница за opts.ghosts (Нападение, поправка C1)
const DEF_COLS = 50, DEF_ROWS = 70; // v3: арена вместо коридора 15×286
// Balance numbers (KILL_MC, RESPAWN_MS,
// RECHARGE_TICKS, ENERG_MAX, COOLDOWN_TICKS, CHASE_MC, SCT_PERIOD, SCT_WINDOW;
// POW_MS / POW_SHORT_MS live with the eating rows) come from the world:
// w.numbers = mergeNumbers(opts.numbers), defaults in src/config/numbers.js.
// Speeds (state machine Task 5) come from the machine's speed layer
// (src/config/layers/speed.json + the plugins' rows), read with the same
// numbers: w.machine.value("speed", "hero"|"ghost", "pace", w, subject).
// The default KILL2, for importers that measure a default world (tests).
const KILL2 = DEFAULTS.KILL_MC * DEFAULTS.KILL_MC;
const COOL_MIN = 20, COOL_MAX = 6000;  // coolTicks bounds (1 s .. 5 min), net §6.8
/* Scatter като оригинала: на всеки SCT_PERIOD тика има SCT_WINDOW тика,
   в които духовете НЕ преследват (разсейка). Без него 4 духовe при 92%
   задушават след третата верига — омнишънт бот умира към 50–70%, т.е.
   играта е неизиграема. Състоянието е ИЗВЕДЕНО от тика — без нов слой: в
   класика от w.tick, в conquest от тика на ОПИТА (attemptTick, ред ~765).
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

/* ---------- статична карта от конфигурационен файл (слой 1 на.slot) ----
   Формат: редове знаци; ';' и празен ред = коментар. '#'/' ' = стена.
   '.':точка  'o':енерджър  '-':отворено без точка  'P':старт герой
   'G':старт дух. Един и същи текст + код = бит-идентичен свят у всеки;
   по мрежата пътува само seed-ът, картата е ОБЩ файл (или event-стрим
   в бъдеще). Невалиден вход = null → fallback към генератора. */
function parseLayout(text){
  const rows = text.split("\n").map(r => r.replace(/\r$/, ""))
                  .filter(r => r.trim() !== "" && r[0] !== ";");
  const ROWS = rows.length;
  const COLS = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (ROWS < 5 || COLS < 9) return null;
  const maze = new Uint8Array(COLS * ROWS).fill(1);
  const dots = [], energ = [], pawns = [], gsawns = [];
  for (let y = 0; y < ROWS; y++){
    const r = rows[y];
    for (let x = 0; x < COLS && x < r.length; x++){
      const c = r[x];
      if (c !== "." && c !== "o" && c !== "-" && c !== "P" && c !== "G") continue;
      maze[y * COLS + x] = 0;
      if (c === ".") dots.push(x * 1000 + y);
      else if (c === "o") energ.push(x * 1000 + y);
      else if (c === "P") pawns.push([x, y]);
      else if (c === "G") gsawns.push([x, y]);
    }
  }
  if (!pawns.length || !gsawns.length || dots.length < 20) return null;
  return { COLS, ROWS, maze, dots, energ, pawns, gsawns };
}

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
  // v3: арена вместо дълъг коридор. 50×70 е по-малко от 15×286, а целта е
  // ВСИЧКИ точки — тестът се затваря за минути. ?maze=WxH &dots=X ги сменят.
  const L = (typeof opts.layout === "string") ? parseLayout(opts.layout) : null;
  if (typeof opts.layout === "string" && !L)
    throw new Error("Невалидна конфигурация на карта (layout текст)");
  const COLS = Math.max(9, L ? L.COLS : (opts.cols | 0 || DEF_COLS));
  const ROWS = Math.max(L ? 5 : 30, L ? L.ROWS : (opts.rows | 0 || DEF_ROWS));
  const SCX = (COLS >> 1) | 1, SCY = (ROWS - 8) | 1;   // център на старта
  const PSX = L ? L.pawns[0][0] : SCX, PSY = L ? L.pawns[0][1] : SCY;
  const DENSITY = (opts.density > 0 && opts.density <= 1) ? opts.density : 0.15;
  // баланс-Knob-ове за пробите (стъпка 3 от HANDOFF v3); default = досегашното
  // (the old opts knobs keep winning over the matching numbers)
  const RESPAWN = opts.respawnMs > 0 ? opts.respawnMs : NUM.RESPAWN_MS;
  const SCTP = opts.sctPeriod > 0 ? opts.sctPeriod : NUM.SCT_PERIOD;
  const SCTW = opts.sctWindow >= 0 ? opts.sctWindow : NUM.SCT_WINDOW;
  // opts.dotSlow (default on): the base check dotSlow reads it from w.opts
  // for the onDot row (дух в клетка с точка = по-бавен, като оригинала)
  // режим на разсейката: 'flee' (default) = духът в прозореца бяга НАДЯЛНО
  // от nearest героят (BFSC-макс разстояние); 'walk' = случайна разходка.
  const SCTM = opts.scatterMode === "walk" ? "walk" : "flee";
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
  // shape at the end of creation (makeOwned below) — no extra w.rnd() draw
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
  // rows, with this world's numbers (a function, not state: not serialized)
  const MACH = createMachine(PB.machine, NUM);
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
    out: []
  };
  // Layers (spec §6): terrain maze/gsawns/reach; pickups dots/energ/dots0;
  // actors heroes/ghosts/spawnQueue/gsI; effects ct/frt/sct; ownership
  // mode/cq/conquered/ownerSeat/tpl. All reachable as w.<name>.
  // plugin layers join the set once, only in the modes they name. A
  // conquest world becomes owned at runtime (own), so it is built with the
  // whole conquest/owned family: a layer of "owned" joins it too.
  const FAM = MODE === "conquest" ? ["conquest", "owned"] : [MODE];
  const LS = createLayerSet(PB.layers.filter(l => !l.modes || l.modes.some(m => FAM.indexOf(m) >= 0)));
  LS.init(w, {
    mode: MODE, ct: NUM.HERO_PACE,
    // [обрано, брой]: при фиксирана карта = 1 начален + 3 releases до 4
    // духа (като оригинала); при генератора си остава v3-та поредица.
    spawnQueue: L ? [[40, 1], [110, 1], [180, 1]]
                  : [[40, 1], [110, 2], [220, 2], [360, 2]],
  });
  // броят на духовете растя с играчите: 1 играч = 5 (както в v2); при
  // фиксирана карта = 4 като оригинала (освен opt-ът да казва друго)
  w.maxGhosts = (opts.maxGhosts | 0) || (L ? 4 : Math.max(5, 2 + (nHeroes >> 1)));
  if (L){
    // фиксирана карта: стени/точки/енерджъри от файла. Редът на вмъкване
    // на точките е фиксиран (скен ред по ред) => tickHash един и същ у всеки.
    w.maze.set(L.maze);
    for (const k of L.dots) w.dots.add(k);
    for (const k of L.energ) w.energ.add(k);
    w.gsawns = L.gsawns.slice();    // кастинги: тук раждат и се връщат духовете
  }

  function cellOpen(cx, cy){
    if (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS) return false;
    return w.maze[cy * COLS + cx] === 0;
  }
  w.cell = cellOpen;
  // w.fire(event, a, b, ctx): the machine's interaction row for the pair
  // (state machine Task 6, src/config/layers/interaction.json) runs on this
  // world; returns its calls ([] = no row, nothing happens). ctx: the keys
  // (mode rel shield aState bState tpl) and what the methods act on (subj
  // {a, b}, key, out).
  w.fire = (event, a, b, ctx) => MACH.fire(event, a, b, w, ctx);
  function openNeighbors(x, y){
    const out = [];
    for (const [dx, dy] of DIRS)
      if (cellOpen(x + dx, y + dy)) out.push([x + dx, y + dy]);
    return out;
  }

  /* ---------- генератор на лабиринта (както в v2, integer логика) ---- */
  function buildMaze(){
    w.maze.fill(1);
    const inb = (x, y) => x >= 1 && x <= COLS - 2 && y >= 1 && y <= ROWS - 2;
    const stack = [[SCX, SCY]];
    w.maze[SCY * COLS + SCX] = 0;
    // Мулти-семеен DFS: при арена едно семе оставя плътни блокове с
    // джобове. 5-те допълнителни дървета + loop-отворите долу мрежат.
    for (let i = 0; i < 5; i++){
      const sx = 1 + ((rnd() * (COLS - 2)) | 0);
      const sy = 1 + ((rnd() * (ROWS - 2)) | 0);
      if (w.maze[sy * COLS + sx] === 1){
        w.maze[sy * COLS + sx] = 0; stack.push([sx, sy]);
      }
    }
    while (stack.length){
      const [x, y] = stack[stack.length - 1];
      const cands = [];
      for (const [dx, dy] of DIRS){
        const nx = x + dx * 2, ny = y + dy * 2, ex = x + dx, ey = y + dy;
        if (inb(nx, ny) && w.maze[ny * COLS + nx] === 1 &&
            w.maze[ey * COLS + ex] === 1) cands.push([ex, ey, nx, ny]);
      }
      if (!cands.length){ stack.pop(); continue; }
      const [ex, ey, nx, ny] = cands[(rnd() * cands.length) | 0];
      w.maze[ey * COLS + ex] = 0;
      w.maze[ny * COLS + nx] = 0;
      stack.push([nx, ny]);
    }
    for (let y = 1; y < ROWS - 1; y++){
      for (let x = 1; x < COLS - 1; x++){
        if (w.maze[y * COLS + x] !== 0) continue;
        if (openNeighbors(x, y).length !== 1) continue;      // мъртъв ъгъл
        const wallDirs = DIRS.filter(([dx, dy]) =>
          inb(x + dx, y + dy) && w.maze[(y + dy) * COLS + x + dx] === 1);
        const loopDirs = wallDirs.filter(([dx, dy]) =>
          inb(x + dx * 2, y + dy * 2) &&
          w.maze[(y + dy * 2) * COLS + x + dx * 2] === 0);
        let pick = null;
        if (loopDirs.length) pick = loopDirs[(rnd() * loopDirs.length) | 0];
        else if (wallDirs.length && rnd() < 0.25)
          pick = wallDirs[(rnd() * wallDirs.length) | 0];
        if (pick) w.maze[(y + pick[1]) * COLS + x + pick[0]] = 0;
      }
    }
    // Стarters room 5×5 + 4 изхода по 2 клетки — героите не са на остров:
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (inb(SCX + dx, SCY + dy)) w.maze[(SCY + dy) * COLS + SCX + dx] = 0;
    for (const [dx, dy] of DIRS){
      if (!inb(SCX + dx * 4, SCY + dy * 4)) continue;
      for (let k = 3; k <= 4; k++)
        w.maze[(SCY + dy * k) * COLS + SCX + dx * k] = 0;
    }
  }

  function reachFrom(sx, sy){
    // BFS през отворените клетки: точки и духове само в достъпната зона —
    // „обери всички точки" да е реална цел, без недостижими джобове.
    const set = new Set([sy * COLS + sx]);
    const q = [[sx, sy]];
    while (q.length){
      const [x, y] = q.pop();
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = ny * COLS + nx;
        if (!cellOpen(nx, ny) || set.has(k)) continue;
        set.add(k); q.push([nx, ny]);
      }
    }
    return set;
  }

  function scatterDots(){
    for (let y = 1; y < ROWS - 1; y++)
      for (let x = 1; x < COLS - 1; x++){
        if (!w.reach.has(y * COLS + x)) continue;
        const dx = x - SCX, dy = y - SCY;
        if (dx * dx + dy * dy < 16) continue;                // старт-зона
        if (rnd() < DENSITY) w.dots.add(x * 1000 + y);
      }
  }

  function spawnEnerg(minHeroDist){
    // енерджър = отделна точка (не върху обикновена точка), на безопасно
    // разстояние от ЖИВИТЕ играчи; детерминистичен rnd, както всичко тук
    // conquest: таванът брои само НЕ-кулите (невзетите кули седят в energ,
    // иначе на pacman — 8 в tick 0 — нищо периодично не би се появило);
    // добавките казват колко от energ са техни (hook energReserved)
    let nE = w.energ.size;
    for (const f of HK.energReserved) nE -= f(w);
    if (nE >= NUM.ENERG_MAX) return false;
    for (let tries = 0; tries < 60; tries++){
      const y = 1 + ((rnd() * (ROWS - 2)) | 0);
      const x = 1 + ((rnd() * (COLS - 2)) | 0);
      if (!w.reach.has(y * COLS + x)) continue;
      if (w.energ.has(x * 1000 + y) || w.dots.has(x * 1000 + y)) continue;
      // conquest: взета кула не се връща — и случаен енерджър не сяда там
      // (клетка, която добавка е взела за свой вид — hook kindAt)
      if (kindAt(x * 1000 + y) !== undefined) continue;
      let far = true;
      for (const h of w.heroes){
        if (!h.alive) continue;
        const hx = Math.round(h.x / SCALE), hy = Math.round(h.y / SCALE);
        if (Math.abs(x - hx) + Math.abs(y - hy) < minHeroDist){ far = false; break; }
      }
      if (!far) continue;
      if (!openNeighbors(x, y).length) continue;
      w.energ.add(x * 1000 + y);
      return true;
    }
    return false;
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
  function heroPowState(h){
    return h.pow > 0 || (w.mode === "owned" && powAtTick[h.id] === true)
      ? "powered" : "plain";
  }
  // b relative to a: same side (the owner, or the attackers) = "own";
  // classic has no sides ("none", as for hero x ghost)
  function heroRel(a, b){
    if (w.mode === "classic") return "none";
    return (a.id === w.ownerSeat) === (b.id === w.ownerSeat) ? "own" : "foreign";
  }
  // Siege Task 16 (spec §7.1): the key shield: "on" while the seat's entry
  // shield lasts (w.tick < shield[seat], an end tick in the siege layer),
  // else "off"; undefined outside owned or without the siege layer. The
  // core only fills the key: the plugin's rows decide what a shield does.
  // hero x hero: the pair "<a>/<b>" (e.g. "on/off"), undefined likewise.
  function shieldOf(h){
    const s = w.mode === "owned" && w.layerState && w.layerState.siege;
    if (!s) return undefined;
    return w.tick < s.shield[h.id] ? "on" : "off";
  }
  function shieldPair(a, b){
    const sa = shieldOf(a);
    return sa === undefined ? undefined : sa + "/" + shieldOf(b);
  }
  // collide hero hero (state machine Task 6): aState/bState the power state
  // of each (heroPowState: owned's same-tick rule), rel b relative to a
  function heroKeys(a, b){
    return { mode: w.mode, rel: heroRel(a, b), shield: shieldPair(a, b),
             aState: heroPowState(a), bState: heroPowState(b), subj: { a, b } };
  }
  function heroTouch(a, b, out){
    w.fire("collide", "hero", "hero", { ...heroKeys(a, b), out });
  }
  // hero x ghost (event "collide", b "ghost"): the keys, shared by
  // killCheck and the wall probe below. aState: the hero's one state of the
  // states layer's dead | powered | plain (powered: the old guard
  // heroPowered). The three exclude each other (dead: alive false; powered
  // and plain: alive, with or without pow), so exactly one is active and
  // no order decides.
  const HERO_STATES = new Set(["dead", "powered", "plain"]);
  const heroState = (h) => MACH.states(w, h).find(s => HERO_STATES.has(s));
  function ghostKeys(h, g){
    const rel = w.mode === "classic" ? "none"
              : (h.id === w.ownerSeat ? "own" : "foreign");
    const bState = g.eaten ? "eyes" : (w.frt ? "fright" : "normal");
    return { mode: w.mode, rel, shield: shieldOf(h), aState: heroState(h), bState,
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
  const MAZE = { open: cellOpen, get trace(){ return w.trace; } };
  const HERO_ON = {
    atCenter:  (p) => decideHero(p.m),
    enterCell: () => undefined,
    hitWall:   hitWall("hero"),
  };
  const GHOST_ON = {
    atCenter:  (p) => decideGhost(p.m),
    enterCell: () => undefined,
    hitWall:   hitWall("ghost"),
  };
  const heroEmit = (ev, p) => HERO_ON[ev](p);
  const ghostEmit = (ev, p) => GHOST_ON[ev](p);

  function rotateCamTo(m, newH){
    const delta = (newH - m.h + 4) % 4;
    if (delta === 1) m.camTarget -= Math.PI / 2;
    else if (delta === 3) m.camTarget += Math.PI / 2;
    else if (delta === 2) m.camTarget += (m.lastTurnDir < 0 ? Math.PI : -Math.PI);
    m.h = newH;
  }

  /* -------- герой: решение на център ----------------------------------*/
  function decideHero(h){
    const kx = Math.round(h.x / SCALE), ky = Math.round(h.y / SCALE);
    // ядене = редове от слоя interaction (enterCell): точка, после енерджър
    const key = kx * 1000 + ky;
    // mode (Siege Task 13): an owned row (the siege's dot and tower rows) is
    // more specific than the base/towers row; the energizer's power window
    // is by mode too (classic the full one, conquest/owned the short one)
    const at = { mode: w.mode, subj: { a: h }, key };
    if (w.dots.has(key))
      w.fire("enterCell", "hero", "dot", at);
    // енерджър-клетка, която добавка е взела (кула) = нейният вид и ред.
    // A cell a plugin claims (kindAt) fires on every pass, energizer or not:
    // its row decides (takeTower is a no-op once the energizer is gone; the
    // siege flag changes hands on every pass).
    const k = kindAt(key);
    if (k !== undefined || w.energ.has(key))
      w.fire("enterCell", "hero", k === undefined ? "energizer" : k, at);
    const eaten = w.dots0 - w.dots.size;
    // Spawn-тригерите са по ОБРАНИ ТОЧКИ (в арената няма „нагоре").
    if (h === leader() && w.spawnQueue.length &&
        eaten >= w.spawnQueue[0][0] && w.ghosts.length < w.maxGhosts){
      const n = w.spawnQueue.shift()[1];
      for (let i = 0; i < n; i++) spawnGhost();
    }
    // Победа = ВСИЧКИ точки обрани. Играта не спира по разстояние.
    // Conquest: + всеки winCheck на добавките (кулите: и четирите взети).
    // Решава се тук, ПРЕДИ killCheck на
    // същия substep (substep спира при state !== "play") => ако героят би
    // умрял в substep-а, в който взима последното, победата стои.
    // owned (B0 T9): лабиринтът вече е спечелен — без проверка за победа
    if (w.mode === "owned"){
      // нищо: празният лабиринт не печели наново
    } else if (w.cq){
      if (w.dots.size === 0 && HK.winCheck.every(f => f(w))){
        w.state = "win"; w.msg = "conquest.won"; w.msgArgs = null; w.conquered = true;
        w.out.push({ k: "conquered" });      // net §6.5: today's phase A win
        return;
      }
    } else if (w.dots.size === 0){
      w.state = "win"; w.msg = "classic.allDots"; w.msgArgs = null;
      return;
    }
    const wa = h.want, hh = h.h;
    const openW = wa !== hh && cellOpen(kx + DIRS[wa][0], ky + DIRS[wa][1]);
    const openH = cellOpen(kx + DIRS[hh][0], ky + DIRS[hh][1]);
    if (openW){ rotateCamTo(h, wa); h.want = wa; }
    else if (!openH){ h.moving = false; }          // стена = СПИРАНЕ
  }

  function resumeCheck(h){
    const wa = h.want;
    const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
    if (h.x === cx * SCALE && h.y === cy * SCALE){
      // ТОЧЕН ЦЕНТЪР: тук завоят е легален и двата края на сегмента са по
      //центрите, та проверките на контролера гледат правилната двойка клетки.
      if (cellOpen(cx + DIRS[wa][0], cy + DIRS[wa][1])){
        rotateCamTo(h, wa); h.moving = true;
      } else if (cellOpen(cx + DIRS[h.h][0], cy + DIRS[h.h][1])) h.moving = true;
      return;
    }
    /* ИЗВЪН центъра (героят е спрян в средата на клетка от герой-стена или
       от стена по пътя): посока НЕ се сменя. На такава позиция Math.round
       дава съседна клетка по ДВЕТЕ оси, т.е. потегляне по want прави път
       диагонал и фазата се чупи (стените/точките се гледат в грешната двойка
       клетки). Потегля се САМО по текущата ос; want изчака следващия център,
       където decideHero го прилага. Така „завой само на център" си остава
       вярно и пътищата остават едноосни по конструкция. */
    const d = DIRS[h.h];
    let tx = cx, ty = cy;
    if (d[0] === 1) tx = Math.floor(h.x / SCALE) + 1;
    else if (d[0] === -1) tx = Math.ceil(h.x / SCALE) - 1;
    else if (d[1] === 1) ty = Math.floor(h.y / SCALE) + 1;
    else ty = Math.ceil(h.y / SCALE) - 1;
    if (cellOpen(cx, cy) && cellOpen(tx, ty)) h.moving = true;
  }

  /* -------- духове ------------------------------------------------------*/
  // The heading comes from the steering controller (controllers/ghost-steer.js,
  // state machine Task 4); which target (order, template, chase, flee,
  // wander) is chosen here, in decideGhost, until the ghostBehavior layer.
  function onDot(g){
    const gx = Math.round(g.x / SCALE), gy = Math.round(g.y / SCALE);
    return w.dots.has(gx * 1000 + gy);
  }
  function nearestHero(cx, cy){                    // Манхатън, tie = по-малък индекс
    let best = null, bd = 0x7fffffff;
    for (let i = 0; i < w.heroes.length; i++){
      const h = w.heroes[i];
      if (!h.alive) continue;
      const d = Math.abs(cx * SCALE - h.x) + Math.abs(cy * SCALE - h.y);
      if (d < bd){ bd = d; best = h; }
    }
    return best;
  }
  function leader(){
    let lead = null;
    for (const h of w.heroes){
      if (!h.alive) continue;
      if (!lead || h.y < lead.y) lead = h;         // по-малка y = по-напред
    }
    return lead;
  }

  // the heading d (from the steering controller) with rest; d < 0 = no change
  function turn(g, d, rest){
    if (d >= 0){ g.h = d; g.rest = rest; }
  }
  // a body's cell {x, y} (mc -> cell); a cell key -> {x, y}
  const cellOf = (m) => ({ x: Math.round(m.x / SCALE), y: Math.round(m.y / SCALE) });
  const cellAt = (k) => ({ x: (k / CELL_KEY) | 0, y: k % CELL_KEY });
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
    const d = steerAway(g, cellOf(h), MAZE, NUM.SEARCH_DEPTH);
    if (d < 0) return null;
    const c = cellOf(g);
    return (c.x + DIRS[d][0]) * CELL_KEY + c.y + DIRS[d][1];
  };
  // B0 T10: шаблонът казва целта (hook ghostTarget, първият отговор);
  // null = без мнение; -1 = „стой на тази клетка“ (ghost types T1)
  function ghostTarget(g){
    for (const f of HK.ghostTarget){
      const k = f(w, g);
      if (k !== null && k !== undefined) return k;
    }
    return null;
  }
  // ambush-pincer Task 1: the controller's order for g (hook ghostOrder, the
  // first non-null answer): a cell key, -1 = stay, -2 = roam; null = none.
  // Owned only, never for an eaten ghost. Pure: asked again by the states
  // layer's hasOrder (an ordered ghost goes at the normal speed).
  function ghostOrder(g){
    if (w.mode !== "owned" || g.eaten) return null;
    for (const f of HK.ghostOrder){
      const k = f(w, g);
      if (k !== null && k !== undefined) return k;
    }
    return null;
  }
  // state machine Task 2: the same answer for the states layer's check
  // hasOrder (src/core/machine/states.js). A function, not state: not in
  // serialize, snapshot or the hashes.
  w.ghostOrder = ghostOrder;
  // state machine Task 5: the world's machine (speed and states layers), a
  // function object like ghostOrder: not in serialize, snapshot or hashes.
  w.machine = MACH;
  // ghost modifiers T3: the ghost's tags (hook ghostTags, the union of every
  // plugin's list, in plugin order, no repeats); owned + template only, else
  // []. The View reads them (src/core/visibility.js); the sim never does.
  w.ghostTags = function(g){
    if (w.mode !== "owned" || !w.tpl[g.ci]) return [];
    return [...new Set(HK.ghostTags.flatMap(f => f(w, g) || []))];
  };
  // към клетката key: съседна = направо (и назад); иначе по BFS през целия
  // лабиринт (без обратния път, ако може); недостижима = false
  function steerTo(g, key){
    const d = steerToward(g, cellAt(key), MAZE, rnd, COLS * ROWS);
    turn(g, d, 0);
    return d >= 0;
  }
  // ambush-pincer Task 1: the sources of an owned ghost's decision, walked in
  // the CONTROL order (ghost-control.json). Each answers "pass" (no say, the
  // next source decides), "decided" (g.h set) or "stay" (decided: rest one
  // tick, no step now; decideGhost returns true for it).
  const SOURCES = {
    order(g){
      const k = ghostOrder(g);
      switch (k){
        case null: return "pass";
        case -1: g.rest = TICK_MS; return "stay";
        case -2: return SOURCES.walk(g);                        // roam, no template
        default: return steerTo(g, k) ? "decided" : "pass";
      }
    },
    // B0 T10: дух с шаблон отива, накъдето шаблонът каже (hook ghostTarget);
    // ghost types T1: -1 = стой — почивка един тик, после ново решение
    template(g){
      if (w.tpl[g.ci] === null) return "pass";
      const k = ghostTarget(g);
      if (k === -1){ g.rest = TICK_MS; return "stay"; }
      return k !== null && steerTo(g, k) ? "decided" : "pass";
    },
    // scatterMode "walk": без преследване, без почивка
    walk(g){
      turn(g, wander(g, MAZE, rnd), 0);
      return "decided";
    },
  };
  function decideGhost(g){
    const { x: gx, y: gy } = cellOf(g);
    if (!openNeighbors(gx, gy).length){ g.rest = 1e9; return; }   // капан: стои
    // owned (B0 T9): дух без шаблон (tpl[g.ci] === null) = разходката на
    // scatterMode "walk" — без преследване, без почивка. g.ci = индексът му
    // в w.ghosts (духовете не се махат от масива).
    // B0 T10: дух с шаблон отива, накъдето шаблонът каже (hook ghostTarget);
    // без отговор = същата разходка. Паниката (fright) НЕ спира шаблона:
    // в owned тя е само скорост (никой не яде духове), шаблонът продължава.
    // ambush-pincer Task 1: преди шаблона пита заповедта (hook ghostOrder);
    // редът на източниците е CONTROL. true казва на контролера да не прави
    // стъпка сега („стой“).
    if (w.mode === "owned"){
      for (const name of CONTROL){
        const r = SOURCES[name](g);
        if (r !== "pass") return r === "stay";
      }
      return;
    }
    const tgt = nearestHero(gx, gy);
    let pd = 0x7fffffff;
    if (tgt) pd = Math.abs(gx * SCALE - tgt.x) + Math.abs(gy * SCALE - tgt.y);
    if (w.frt){
      // ПАНИКА (fright, оригинала): духът НЕ преследва. Случайна разходка
      // без пауза, на 70% скорост (виж substep) — героят е +10%, т.е. духът
      // е ловим и може да се вкара в капан. rnd е детерминистичен навсякъде.
      turn(g, wander(g, MAZE, rnd), 0);
      return;
    }
    if (w.sct){
      // РАЗСЕЙКА: духът НЕ преследва и НЕ почива. 'walk' = случайна разходка;
      // 'flee' = бяга надялно от nearest героят (max BFS разстояние). Целта е
      // да счупи смъртната спирала от двама преследвачи на 92%.
      const away = SCTM === "flee" && tgt ? steerAway(g, cellOf(tgt), MAZE, NUM.SEARCH_DEPTH) : -1;
      turn(g, away >= 0 ? away : wander(g, MAZE, rnd), 0);
      return;
    }
    let pick = -1;
    if (tgt && pd <= NUM.CHASE_MC) pick = stepToward(g, cellOf(tgt), MAZE, NUM.SEARCH_DEPTH);
    let delay = 0;
    if (pick >= 0){
      // лов: веднага
    } else if (((rnd() * 100) | 0) < (onDot(g) ? 60 : 85)){
      pick = wander(g, MAZE, rnd);
    } else {
      // почивка: НОВА валидна посока + закъснение (integer tick-ова на ms)
      pick = wander(g, MAZE, rnd);
      delay = (w.ct * (500 + ((rnd() * 700) | 0))) / 1000 | 0;
    }
    turn(g, pick, delay);
  }

  // B0 T10: дух, роден в owned, получава изричен празен шаблон (null) —
  // w.tpl е по един запис на дух, не разчита на undefined
  function ownedSlot(){
    if (w.mode === "owned") w.tpl[w.ghosts.length - 1] = null;
  }
  function spawnGhost(){
    if (w.ghosts.length >= w.maxGhosts) return;
    if (w.gsawns){
      // при фиксирана карта духът ражда от кастинга (оригиналното гнездо);
      // кастингите се въртят по индекс — без rnd за избора на клетка
      if (w.gsI === undefined) w.gsI = 0;
      const c = w.gsawns[w.gsI++ % w.gsawns.length];
      const ops = openNeighbors(c[0], c[1]);
      if (!ops.length) return;
      const o = ops[(rnd() * ops.length) | 0];
      const hd = DIRS.findIndex(v => v[0] === o[0] - c[0] && v[1] === o[1] - c[1]);
      w.ghosts.push({ x: c[0] * SCALE, y: c[1] * SCALE, h: hd < 0 ? 0 : hd,
                      ci: w.ghosts.length, moving: true,
                      rest: 350 + ((rnd() * 250) | 0), side: 1, inWall: 0 });
      ownedSlot();
      return;
    }
    for (let tries = 0; tries < 80; tries++){
      const y = 1 + ((rnd() * (ROWS - 2)) | 0);    // където и да е в арената
      const x = 1 + ((rnd() * (COLS - 2)) | 0);
      if (!w.reach.has(y * COLS + x)) continue;
      let far = true;
      for (const h of w.heroes){                   // далеч от ВСИЧКИ герои
        if (!h.alive) continue;
        const hx = Math.round(h.x / SCALE), hy = Math.round(h.y / SCALE);
        if (Math.abs(x - hx) + Math.abs(y - hy) < 14){ far = false; break; }
      }
      if (!far) continue;
      const opts = openNeighbors(x, y);
      if (!opts.length) continue;
      const o = opts[(rnd() * opts.length) | 0];
      const h = DIRS.findIndex(v => v[0] === o[0] - x && v[1] === o[1] - y);
      w.ghosts.push({ x: x * SCALE, y: y * SCALE, h, ci: w.ghosts.length,
                      moving: true,
                      rest: 350 + ((rnd() * 250) | 0), side: 1, inWall: 0 });
      ownedSlot();
      return;
    }
  }

  // cool: a ghost death asked for it (row startCool). Hero-vs-hero deaths
  // (killHero "b") ask for no cool: in conquest they fail the attempt via w.cq.
  function resolveEnd(cool){
    // owned (B0): мъртвият си остава мъртъв (PvP жертва или убит от агресивен
    // патрул) — без cool, без нулиране на опита, без край; лабиринтът е в play
    if (w.mode === "owned") return;
    let anyAlive = false, anyDone = false;
    for (const h of w.heroes){
      if (h.alive) anyAlive = true;
      if (h.done) anyDone = true;
    }
    if (!anyAlive && (cool || w.cq)){
      // conquest: смъртта е провал на опита — стаята остава, светът чака
      // coolTicks тика и се нулира (tick → resetAttempt)
      w.state = "cool"; w.msg = "attempt.failed"; w.msgArgs = null;
      w.cq.coolUntil = w.tick + w.cq.coolTicks;
      return;
    }
    if (!anyAlive){
      w.state = anyDone ? "win" : "over";
      if (anyDone) w.msg = "classic.exitWon"; else w.msg = "classic.allCaught";
      w.msgArgs = null;
    }
  }

  // B0 T10: dim gTpl на допира — стойността на шаблона на духа (template
  // gTpl(), напр. "patrol-aggressive"); "none" без шаблон, извън owned и за
  // „очи" (изяден дух не убива). Fright не я сменя (виж decideGhost).
  function gTplOf(g){
    if (w.mode !== "owned" || g.eaten) return "none";
    const p = w.tpl[g.ci];
    const t = p ? TPL.get(p.kind) : undefined;
    return t && t.gTpl ? t.gTpl(p) : "none";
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
    for (const g of repelled){
      if (w.gsawns){
        // прогонен дух се връща в гнездото (оригинално поведение): избягва
        // клетка до жив герой, за да няма верижен respawn-кил
        let pool = w.gsawns.filter(c => {
          let ok = true;
          for (const h of w.heroes){
            if (!h.alive) continue;
            const hx = Math.round(h.x / SCALE), hy = Math.round(h.y / SCALE);
            if (Math.abs(c[0] - hx) + Math.abs(c[1] - hy) < 10){ ok = false; break; }
          }
          return ok && openNeighbors(c[0], c[1]).length;
        });
        if (!pool.length) pool = w.gsawns.filter(c => openNeighbors(c[0], c[1]).length);
        if (pool.length){
          const c = pool[(rnd() * pool.length) | 0];
          const ops = openNeighbors(c[0], c[1]);
          const o = ops[(rnd() * ops.length) | 0];
          const hd = DIRS.findIndex(v => v[0] === o[0] - c[0] && v[1] === o[1] - c[1]);
          g.x = c[0] * SCALE; g.y = c[1] * SCALE;
          if (hd >= 0) g.h = hd;
          g.moving = true; g.eaten = true; g.rest = RESPAWN;
          continue;
        }
      }
      for (let tries = 0; tries < 80; tries++){
        const y = 1 + ((rnd() * (ROWS - 2)) | 0);
        const x = 1 + ((rnd() * (COLS - 2)) | 0);
        if (!w.reach.has(y * COLS + x)) continue;
        let far = true;
        for (const h of w.heroes){
          if (!h.alive) continue;
          const hx = Math.round(h.x / SCALE), hy = Math.round(h.y / SCALE);
          if (Math.abs(x - hx) + Math.abs(y - hy) < 14){ far = false; break; }
        }
        if (!far) continue;
        const opts = openNeighbors(x, y);
        if (!opts.length) continue;
        const o = opts[(rnd() * opts.length) | 0];
        const h = DIRS.findIndex(v => v[0] === o[0] - x && v[1] === o[1] - y);
        g.x = x * SCALE; g.y = y * SCALE;
        if (h >= 0) g.h = h;
        g.moving = true; g.eaten = true; g.rest = RESPAWN;
        break;
      }
    }
    for (const q of victims){ q.h.alive = false; q.h.moving = false;
      q.h.deadTo = q.by; }
    // Siege Task 16: the plugins' follow-up per death (siege: counter, flags)
    for (const q of victims) for (const f of HK.onHeroDie) f(w, q.h);
    if (victims.length) resolveEnd(out.cool);
  }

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
  function substep(){
    let lead = null;
    for (const h of w.heroes) if (h.alive){ lead = h; break; }
    if (lead === null) return;
    // w.ct (effects layer) = the first alive hero's pace, as before
    w.ct = speedOf("hero", lead).pace;
    for (const h of w.heroes) if (h.pow > 0) h.pow -= SUB_MS;
    for (const h of w.heroes){
      if (!h.alive) continue;
      if (!h.moving) resumeCheck(h);
    }
    for (const h of w.heroes){
      if (!h.alive || !h.moving) continue;
      const hbud = carry(h, heroBudgetMil(speedOf("hero", h)));
      if (hbud > 0) moveHero(h, hbud, MAZE, heroEmit);
    }
    if (w.state !== "play") return;
    // Паника: докато ЕДИН жив герой е на pow, духовете са fright (като в
    // оригинала). Състоянието е ИЗВЕДЕНО от h.pow — без нов mutable слой,
    // затова и без дупка в snapshot; единственото ново е флагът g.eaten.
    // Siege Task 15: a plugin may opt the world out (owned: no fright at
    // all; the collide rows decide per hero, spec §7.1)
    w.frt = false;
    if (!HK.noFright.some(f => f(w)))
      for (const h of w.heroes){ if (h.alive && h.pow > 0){ w.frt = true; break; } }
    // Разсейка (scatter): ИЗВЕДЕНО от w.tick — константа в рамките на тика,
    // без нов mutable слой и без дума; двата края го пресмятат еднакво.
    // conquest: фазата тече от началото на ОПИТА (cq.t0), не от тик 0 —
    // всеки опит започва със същия ритъм (classic: t0 няма, = w.tick)
    w.sct = (attemptTick() % SCTP) >= SCTP - SCTW;
    for (const g of w.ghosts){
      if (!g.moving) continue;
      if (g.eaten && g.rest <= 0) g.eaten = false;   // revive от гнездото
      if (g.rest > 0){ g.rest -= SUB_MS; continue; }
      const gb = carry(g, ghostBudgetMil(speedOf("ghost", g)));
      if (gb > 0) moveGhost(g, gb, MAZE, ghostEmit);
    }
    killCheck();
    // ФАЗА-детектор:>= 3 последователни стъпки в стена = летене
    for (const m of w.heroes){
      if (!m.alive) continue;
      if (cellOpen(Math.round(m.x / SCALE), Math.round(m.y / SCALE))) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + m.x + "," + m.y +
                    " h=" + m.h + (m.side === 0 ? " ПАКМАН" : " дух");
      }
    }
    for (const g of w.ghosts){
      if (cellOpen(Math.round(g.x / SCALE), Math.round(g.y / SCALE))) g.inWall = 0;
      else if ((g.inWall = (g.inWall || 0) + 1) >= 3 && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + g.x + "," + g.y +
                    " h=" + g.h + " дух";
      }
    }
  }

  /* ---------- tick: входът влиза ПЪРВИ, после 10 substep-а -------------
     frame = масив кодове по герой (0..3); отсъстващ/undefined = 0. */
  // тик спрямо началото на опита; classic = абсолютният (бит-идентично)
  function attemptTick(){ return w.cq ? w.tick - w.cq.t0 : w.tick; }
  function tick(frame){
    w.out = [];
    if (w.state === "cool"){
      // conquest-изчакване: тиковете вървят, нищо не се движи и не се чете вход
      w.tick++;
      if (w.tick >= w.cq.coolUntil) resetAttempt();
      return;
    }
    if (w.state !== "play") return;
    // Siege Task 13: plugins' per-tick timers (returning dots/energizers),
    // before the energizer schedule and any input
    for (const f of HK.onTick) f(w);
    // периодичен енерджър: на всеки RECHARGE_TICKS тика (ако има място)
    // conquest: графикът е спрямо началото на опита (cq.t0) — опит 2+ също
    // взима бонуса на първия си play-тик, както опит 1
    if (attemptTick() % NUM.RECHARGE_TICKS === 0) spawnEnerg(6);
    for (let i = 0; i < w.heroes.length; i++){
      const h = w.heroes[i];
      if (!h.alive) continue;
      const code = frame ? ((frame[i] | 0) || 0) : 0;
      if (code === 1){ h.lastTurnDir = -1; h.want = (h.want + 3) % 4; }
      else if (code === 2){ h.lastTurnDir = 1; h.want = (h.want + 1) % 4; }
      else if (code === 3){
        const nh = (h.h + 2) % 4;
        rotateCamTo(h, nh);
        h.want = nh;                               // изходен запис: не повтаря
      }
    }
    powAtTick = w.heroes.map(h => h.pow > 0);   // hero x hero, owned (heroPowState)
    for (let s = 0; s < TICK_MS / SUB_MS && w.state === "play"; s++){
      substep();
      w.simMs += SUB_MS;
    }
    w.tick++;
  }

  /* ---------- conquest (фаза A) -----------------------------------------
     Състоянието на режима живее в w.cq; Tasks 2–4 го пълнят (кули, опит,
     cooldown, копие на старта). В classic w.cq е null и нищо от тук не
     влиза в hash-а. */
  // Кулите са добавка (виж src/plugins, „кули“): onCreate ги слага, onReset ги
  // вдига, winCheck/legacyHash ги четат.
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
  function takeStart(){
    return {
      dots: [...w.dots], en: [...w.energ],
      he: w.heroes.map(h => ({...h})),
      dq: w.spawnQueue.map(q => q.slice()),
      n0: w.ghosts.length,
    };
  }
  // светът се връща в изходно положение (спецификация §3.4); духовете се
  // раждат наново през rnd() — детерминистично, веригата е обща за всички
  function resetAttempt(){
    const st = w.cq.start;
    w.dots = new Set(st.dots);
    w.energ = new Set(st.en);
    for (const f of HK.onReset) f(w);         // кулите: невзети
    w.heroes = st.he.map(h => ({...h}));     // старт, жив, pow 0, score 0
    w.spawnQueue = st.dq.map(q => q.slice());
    w.ghosts = [];
    w.gsI = 0;
    for (let i = 0; i < st.n0; i++) spawnGhost();
    w.ct = NUM.HERO_PACE; w.frt = false;
    w.cq.coolUntil = -1;
    w.cq.t0 = w.tick;                        // графиците тръгват от нулата
    w.cq.attempt++;
    w.state = "ready"; w.msg = ""; w.msgArgs = null;
  }
  // видът на енерджър-клетка според добавките (първият отговор), иначе undefined
  function kindAt(key){
    for (const f of HK.kindAt){
      const k = f(w, key);
      if (k !== undefined) return k;
    }
    return undefined;
  }
  /* ---------- owned (B0 T9) -------------------------------------------
     Спечелен conquest-лабиринт става спокойно място. enterOwned е общото
     между командата own (добавката core-cmds, през w.enterOwned) и
     owned:true: режим, play, паника изключена (pow 0 у всички — w.frt се
     смята наново от pow всеки substep), всеки дух без шаблон (tpl[i] =
     null). cq остава: t0/coolUntil/attempt текат в хаша.
     Siege Task 12: the dots are full again (cq.start.dots, in their start
     order) and onEnterOwned lets the plugins start their owned state.
     Fix round 1 (I1, spec §7.1): the ghosts stay as many as at conquest —
     the spawn queue is emptied, so eating the refilled dots never spawns
     (and the seat-derived maxGhosts never matters in owned). */
  function enterOwned(){
    w.mode = "owned"; w.state = "play"; w.msg = ""; w.msgArgs = null;
    for (const h of w.heroes) h.pow = 0;
    w.frt = false;
    w.tpl = w.ghosts.map(() => null);
    w.dots = new Set(w.cq.start.dots);
    w.spawnQueue = [];
    for (const f of HK.onEnterOwned) f(w);
  }
  // owned:true: conquest светът е готов (вкл. cq.start); тук само се
  // изчиства до формата след победа — без w.rnd()
  function makeOwned(){
    w.dots.clear();
    for (const f of HK.onOwned) f(w);        // кулите: всички взети
    w.conquered = true;
    enterOwned();
  }
  /* applyCmd(seat, c) -> boolean: командите, вторият детерминистичен вход
     до движението. Приложението/релето ги подава в началото на тика, преди
     stepTick, по ред на мястото, после по ред на пристигане. Командите са
     на добавките (PB.cmds, мрежов протокол §6.2): c.k избира записа, check
     решава правата, apply пипа света. Непознато k или check != true =
     false и нищо не се пипа — еднакво на всеки компютър. */
  function applyCmd(seat, c){
    if (!c || typeof c !== "object" || typeof c.k !== "string") return false;
    if (!Object.hasOwn(PB.cmds, c.k)) return false;
    const d = PB.cmds[c.k];
    if (d.check(w, seat, c) !== true) return false;
    d.apply(w, seat, c);
    return true;
  }
  /* applySys(seat, ev): a seat event (net protocol §6.1): the seat came
     in, went out, went away or came back. The net only says what happened;
     the plugins decide what it means (onSeatIn/Out/Away/Back, the first
     that returns true handles it). None: in/back put the hero on the scene,
     out/away take it off, moving=false either way: exactly the old stage
     write. A seat without a hero is a no-op; an unknown kind throws (the
     same on every machine). */
  const SEAT_HOOK = { in: "onSeatIn", out: "onSeatOut", away: "onSeatAway", back: "onSeatBack" };
  function applySys(seat, ev){
    const k = ev && ev.k;
    if (!Object.hasOwn(SEAT_HOOK, k)) throw new Error("applySys: unknown kind " + k);
    const h = w.heroes[seat];
    if (!h) return;
    for (const f of HK[SEAT_HOOK[k]]) if (f(w, seat, ev) === true) return;
    h.alive = k === "in" || k === "back";
    h.moving = false;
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
           (h.done ? 1 : 0) + "," + h.score + "," + (h.pow > 0 ? 1 : 0);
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
      v: 2,
      seed: seedU, rn: rndN, tick: w.tick, state: w.state, msg: w.msg, msgArgs: w.msgArgs,
      simMs: w.simMs, loopErr: w.loopErr,
      layers: LS.serialize(w)
    });
  }
  function restore(str){
    const d = (typeof str === "string") ? JSON.parse(str) : str;
    if (!d || d.seed === null || d.seed === undefined)
      throw new Error("restore: snapshot без seed — възстановяването е невъзможно");
    if (d.v !== 2) throw new Error("restore: непознат формат на снапа v=" + JSON.stringify(d.v));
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
  if (!L) buildMaze();                        // фиксирана карта = без генератор
  w.reach = reachFrom(PSX, PSY);
  if (!L) scatterDots();
  // conquest: добавките (кулите) стъпват тук — onCreate вади клетките си
  // от стартовите точки ПРЕДИ dots0 (иначе 100% е недостижимо); кулата е
  // енерджър в w.energ (вземането = редът takeTower от decideHero).
  w.conquered = false;                        // conquest: true = победа (cqSnap)
  if (w.mode === "conquest") w.cq = initConquest();
  for (const f of HK.onCreate) f(w);
  w.dots0 = w.dots.size;
  // Героите НЕ раждат в една клетка: при 6-ма е тълпа, а с взаимното
  // убийство щяха да се избият още в тик 0. Търсим отворени клетки по
  // спирала около старта — без rnd(), за да остане светът възпроизводим.
  function freeSpots(n){
    const out = [], sx = PSX, sy = PSY;
    for (let r = 0; r <= 6 && out.length < n; r++){
      for (let dy = -r; dy <= r && out.length < n; dy++)
        for (let dx = -r; dx <= r && out.length < n; dx++){
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const gx = sx + dx, gy = sy + dy;
          if (!cellOpen(Math.round(gx), Math.round(gy))) continue;
          if (out.some(q => (q[0] - gx) * (q[0] - gx) + (q[1] - gy) * (q[1] - gy) < 2.56)) continue;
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
    const seen = new Set([sx * 1000 + sy]), q = [[sx, sy]];
    for (let i = 0; i < q.length; i++){
      const [x, y] = q[i];
      if (free(x, y)) return [x, y];
      for (const [nx, ny] of openNeighbors(x, y)){
        const k = nx * 1000 + ny;
        if (!seen.has(k)){ seen.add(k); q.push([nx, ny]); }
      }
    }
    return [sx, sy];
  }
  function newHero(i, sp){
    return { id: i, x: sp[0] * SCALE, y: sp[1] * SCALE, h: 0, want: 0,
             moving: false, rest: 0, alive: true, done: false, deadTo: "",
             score: 0, side: 0, inWall: 0, pow: 0,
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
    : Math.min(w.maxGhosts, (L ? 1 : 2) + ((nHeroes - 1) >> 1));
  for (let i = 0; i < n0; i++) spawnGhost();
  // начални енерджъри: 4 надалеч от всякой герой (като оригиналния Пакман);
  // при фиксирана карта ъгловите 4 идват от файла — без рандом над карта;
  // в conquest ъгловите са кулите — без случайни (classic rnd() не се мести)
  if (!L && !w.cq) for (let i = 0; i < 4; i++) spawnEnerg(10);
  if (w.cq) w.cq.start = takeStart();         // начало на опита (за resetAttempt)
  if (opts.owned === true) makeOwned();       // B0 T9: след старта, без rnd()

  w.pal = { player: PLAYER_PAL, ghost: GHOST_PAL };
  w.start = function(){
    if (w.state !== "ready") return;
    w.state = "play"; w.msg = ""; w.msgArgs = null;
    for (const h of w.heroes){ if (h.alive) h.moving = true; }
  };
  w.stepTick = tick;
  w.applyCmd = applyCmd;
  w.applySys = applySys;
  w.entrySpot = entrySpot;                    // siege onSeatIn (Task 16)
  w.enterOwned = enterOwned;                  // core-cmds' own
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

export { createWorld, fnv1a, parseLayout, SCALE, TICK_MS, SUB_MS, DEF_COLS, DEF_ROWS, KILL2 };
