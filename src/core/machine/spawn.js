// spawn.js — the spawn layer's methods and checks (state machine Task 10).
//
// spawn[state][world|ghost|cell][prop] (src/config/layers/spawn.json):
//   world.ghost           a new ghost: its spot, then its rest (subject: w);
//   ghost.repel           an eaten ghost sent off as eyes (subject: the ghost);
//   world.energizer       the scheduled random energizer (timers' every);
//   world.reserved        the energizers a plugin keeps in w.energ outside
//                         the cap (the plugins' rows, summed; none = no row);
//   cell.kind             what a plugin claims a cell as (subject {key}; a
//                         plugin row, none = undefined; sim.js kindAt);
//   hero.release          the hero at a cell centre, after eating (sim.js
//                         heroAtCenter, subject the hero): the spawn queue's
//                         next release, when it is due (Task 13).
// A spot is {x, y, h}: a cell and the heading to a random open neighbour
// (one draw; the neighbours are DIRS steps, so h is never -1). Each method
// follows the machine's contract fn(acc, env, ...args) -> acc; acc is the
// spot found so far (undefined = none):
//   spawnAtGsawns()               the next nest cell in turn (w.gsI, no draw
//                                 for the cell); no open neighbour = no spot;
//   teleportFar(minDist)          a nest cell no closer than minDist to every
//                                 alive hero, else any open nest cell (one
//                                 draw among them); its state nestOpen
//                                 (gsawnOpen) makes sure there is one;
//   spawnFar(minDist, tries)      up to `tries` random arena cells (two draws
//                                 each: y, then x), the first reachable one no
//                                 closer than minDist to an alive hero with an
//                                 open neighbour; none = no spot;
//   spawnRest(min, span)          the new ghost at the spot (w.addGhost),
//                                 resting min + 0..span-1 ms (one draw);
//   asEyes(rest)                  the subject at the spot as eyes (eaten,
//                                 moving) for `rest` ms;
//   placePickup(kind, tries)      up to `tries` random arena cells (y, x);
//                                 the first valid one (PICKUP_CELL) gets the
//                                 pickup `kind` (a key of src/config/maps.json
//                                 pickups: the world set it goes in). Maps are
//                                 data: validity is the only rule (no
//                                 distance to the heroes any more);
//   releaseQueue()                the next entry [eaten, n] of w.spawnQueue
//                                 leaves it: n new ghosts (world.ghost each).
// No spot: spawnRest and asEyes do nothing. A distance is Manhattan, in cells,
// to the hero's rounded cell. The draws are the old core's, in its order.
"use strict";

import { SCALE, CELL_KEY, DIRS } from "../units.js";
import { cellOf, openNeighbors as openAround } from "./util.js";
import { dropCell } from "./nest.js";
import MAPS from "../../config/maps.json" with { type: "json" };

// a random cell is drawn inside the arena's outer ring (BORDER cells thick)
const BORDER = 1;
const drawIn = (w, n) => BORDER + ((w.rnd() * (n - 2 * BORDER)) | 0);

const openNeighbors = (w, x, y) => openAround(w.cell, x, y);

// (x, y) is no closer than minDist to any alive hero
const farFrom = (w, x, y, minDist) => w.heroes.every((h) =>
  !h.alive || Math.abs(x - cellOf(h).x) + Math.abs(y - cellOf(h).y) >= minDist);

// the spot at (x, y) with its open neighbours: one draw for the heading
const spotAt = (w, x, y, ops) => {
  const [ox, oy] = ops[(w.rnd() * ops.length) | 0];
  return { x, y, h: DIRS.findIndex(([dx, dy]) => dx === ox - x && dy === oy - y) };
};
// by "has an open neighbour"
const SPOT = {
  true:  (w, x, y, ops) => spotAt(w, x, y, ops),
  false: () => undefined,
};
const spotOf = (w, x, y) => {
  const ops = openNeighbors(w, x, y);
  return SPOT[ops.length > 0](w, x, y, ops);
};
// by "the pool has a cell": one draw for the cell, one for the heading
const POOL = {
  true:  (w, pool) => { const [x, y] = pool[(w.rnd() * pool.length) | 0]; return spotOf(w, x, y); },
  false: () => undefined,
};

function farSpot(w, minDist, tries) {
  for (let t = 0; t < tries; t++) {
    const y = drawIn(w, w.ROWS), x = drawIn(w, w.COLS);
    if (!w.reach.has(y * w.COLS + x) || !farFrom(w, x, y, minDist)) continue;
    const s = spotOf(w, x, y);
    if (s !== undefined) return s;
  }
  return undefined;
}

// the pickups layer's sets (src/config/maps.json pickupSets: each pickup
// kind -> its world set, review M4): a cell that holds any of them is taken
const PICKUP_SETS = Object.freeze([...new Set(Object.values(MAPS.pickupSets))]);
// (x, y) is the cell of `o` (a hero or a ghost)
const onCell = (o, x, y) => { const c = cellOf(o); return c.x === x && c.y === y; };
// A random pickup's cell is valid when every check holds (all of them, no
// order): open and reachable, an open neighbour, not special (a map tower
// cell, or a kind a plugin claims), no pickup on it, no alive hero and no
// ghost on it. A map T is a tower cell in every mode (review M6): in classic,
// with no towers plugin, it is an energizer, and once eaten still no random
// pickup lands there. Pure: no draw.
const PICKUP_CELL = Object.freeze([
  (w, x, y) => dropCell(w, x, y),      // reachable, not the ghost house (nest.js)
  (w, x, y) => openNeighbors(w, x, y).length > 0,
  (w, x, y, key) => !w.towerCells.includes(key) && w.kindAt(key) === undefined,
  // a plugin's set (the artifacts plugin's artFloor) exists only while its layer
  // runs: a set the world does not have holds nothing
  (w, x, y, key) => PICKUP_SETS.every((s) => !(w[s] && w[s].has(key))),
  (w, x, y) => !w.heroes.some((h) => h.alive && onCell(h, x, y)),
  (w, x, y) => !w.ghosts.some((g) => onCell(g, x, y)),
]);
const pickupCell = (w, x, y, key) => PICKUP_CELL.every((ok) => ok(w, x, y, key));

// by "a spot was found" (a random search may find none): act on it, or nothing
const ON_SPOT = {
  true:  (act) => act(),
  false: () => undefined,
};
const found = (acc) => acc !== undefined;

const METHODS = {
  spawnAtGsawns: (acc, { world: w }) => {
    const i = w.gsI ?? 0;                      // undefined until the first nest birth
    w.gsI = i + 1;
    const [x, y] = w.gsawns[i % w.gsawns.length];
    return spotOf(w, x, y);
  },
  teleportFar: (acc, { world: w }, minDist) => {
    const open = w.gsawns.filter(([x, y]) => openNeighbors(w, x, y).length > 0);
    const far = open.filter(([x, y]) => farFrom(w, x, y, minDist));
    const pool = far.length > 0 ? far : open;
    return POOL[pool.length > 0](w, pool);
  },
  spawnFar: (acc, { world }, minDist, tries) => farSpot(world, minDist, tries),
  spawnRest: (acc, { world }, min, span) =>
    ON_SPOT[found(acc)](() => world.addGhost(acc, min + ((world.rnd() * span) | 0))),
  asEyes: (acc, { subject: g }, rest) => ON_SPOT[found(acc)](() => {
    g.x = acc.x * SCALE; g.y = acc.y * SCALE; g.h = acc.h;
    g.moving = true; g.eaten = true; g.rest = rest;
    return g;
  }),
  placePickup: (acc, { world: w }, kind, tries) => {
    const set = w[MAPS.pickups[kind]];
    for (let t = 0; t < tries; t++) {
      const y = drawIn(w, w.ROWS), x = drawIn(w, w.COLS), key = x * CELL_KEY + y;
      if (!pickupCell(w, x, y, key)) continue;
      set.add(key);
      return true;
    }
    return false;
  },
  releaseQueue: (acc, { world: w }) => {
    const [, n] = w.spawnQueue.shift();
    for (let i = 0; i < n; i++) w.machine.value("spawn", "world", "ghost", w, w);
    return acc;
  },
};

// the leading hero: the alive one with the smallest y, the first of equals
// (в арената няма „нагоре“: по-малка y = по-напред)
const leader = (w) => w.heroes.reduce((lead, h) => (h.alive && (!lead || h.y < lead.y) ? h : lead), null);
// the queue's next entry is due: its eaten-dots mark is reached
const queueReady = (w) => {
  const [entry] = w.spawnQueue;
  const [at] = entry ?? [];
  return at !== undefined && w.dots0 - w.dots.size >= at;
};

// the energizers the plugins keep outside the cap (no row: none)
const NONE_RESERVED = 0;
const reserved = (w) => w.machine.value("spawn", "world", "reserved", w, w) ?? NONE_RESERVED;

// The checks the spawn states (states.json) name:
//   gsawnOpen    a nest cell has an open neighbour (pure, no draw);
//   ghostRoom    fewer ghosts than w.maxGhosts;
//   energCapped  the energizers nobody reserves reach energizers.max;
//   conquestRun  a conquest world (w.cq: its towers are the energizers);
//   leads        the subject is the leading hero (Task 13);
//   queueReady   the spawn queue's next release is due (by eaten dots).
const CHECKS = {
  gsawnOpen:   (w) => (w.gsawns ?? []).some(([x, y]) => openNeighbors(w, x, y).length > 0),
  ghostRoom:   (w) => w.ghosts.length < w.maxGhosts,
  energCapped: (w) => w.energ.size - reserved(w) >= w.numbers.ENERG_MAX,
  conquestRun: (w) => !!w.cq,
  leads:       (w, h) => leader(w) === h,
  queueReady,
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as SPAWN_METHODS, CHECKS as SPAWN_CHECKS };
