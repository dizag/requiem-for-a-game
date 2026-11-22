// src/core/sim/options.js — createWorld's options: checked in a fixed
// order (the first bad one throws) and turned into this world's settings
// (numbers, map, mode, cool ticks, plugin list). Pure: no rnd, no world.
"use strict";
import { STD_PLUGINS, pluginsFor } from "../../plugins/index.js";
import { NUMBERS, mergeNumbers } from "../../config/numbers.js";
import MAPS from "../../config/maps.json" with { type: "json" };
import { GHOSTS_MAX } from "../units.js";
import { parseLayout } from "./layout.js";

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

// the createWorld opts of the generated mazes, gone (maps-are-data)
const GONE_OPTS = ["cols", "rows", "density"];

// opts (never undefined) -> {NUM, KILL2, L, COLS, ROWS, PSX, PSY, RESPAWN,
// SCTP, SCTW, nHeroes, MODE, COOLT, PL}; throws on a bad option
function readOptions(opts){
  if (opts.seed === undefined) throw new Error("createWorld: seed required");
  // The balance numbers of this world: defaults + opts.numbers (a bad
  // override throws "numbers: ..."). Read once here, before anything uses
  // them; never serialized or hashed: restore/catch-up rebuild the world from
  // the same opts, so they get the same numbers.
  const NUM = mergeNumbers(opts.numbers);
  const KILL2 = NUM.KILL_MC * NUM.KILL_MC;    // this world's (sim.js exports the default)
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
  return { NUM, KILL2, L, COLS, ROWS, PSX, PSY, RESPAWN, SCTP, SCTW, nHeroes, MODE, COOLT, PL };
}

export { readOptions };
