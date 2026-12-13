"use strict";
// relay-world.cjs — the world grid (world-map Task 5). A pure module: no I/O,
// no time, no Math.random; the seed source `rnd() -> int in [0, 2^31)` is
// injected (the relay passes crypto.randomInt).
//
// Squares sit on a square spiral around (0,0) (y grows to the south). A square
// record is plain JSON: {x, y, code, form, owner, seed, gen, idx, placed}, with
//   code = "MAZE-" + fnv1a("sq:" + x + "," + y + "#" + gen), 8 upper hex digits;
//   placed = the pid place() gave this square to, while he still owns it, else
//   null (so ruling R8's home survives a restart: it is rebuilt from squares).
// The grid never creates a `fee` or a `tempo` slot: the store adds the fee
// (null = default); the tempo (maze tempo 2026-12-06: the owner's slider, in
// %) is there only once an owner set it (none or null = no slider = 100).
// A market square (Market T2) also has kind: "market", owner null; place never takes it.
// Fields a restored square carries beyond these (such as `fee`, `tempo`) are kept.
//
// A new player takes the vacated square with the lowest idx, else the next
// spiral square, so the squares always fill spiral 0..n-1 and stay connected.
// Home (ruling R8): the square the player was placed on while he still owns
// it, else his owned square with the lowest idx, else none. A square is freed
// per player (vacate) or one at a time (vacateAt, ruling R13).
const PacCore = require("./legacy-core.js");

const hex8 = (n) => n.toString(16).padStart(8, "0").toUpperCase();
const squareCode = (x, y, gen) => "MAZE-" + hex8(PacCore.fnv1a("sq:" + x + "," + y + "#" + gen));

// Ring r >= 1 has 8r cells, in four legs of 2r: each leg's first cell and step.
const LEGS = [
  (r) => [[r, 1 - r], [0, 1]],      // +y to (r, r)
  (r) => [[r - 1, r], [-1, 0]],     // -x to (-r, r)
  (r) => [[-r, r - 1], [0, -1]],    // -y to (-r, -r)
  (r) => [[1 - r, -r], [1, 0]],     // +x to (r, -r)
];

function ringOf(i) {
  // the smallest r with (2r+1)^2 > i
  let r = Math.max(0, Math.floor((Math.sqrt(i) - 1) / 2));
  while ((2 * r + 1) ** 2 <= i) r++;
  return r;
}

function spiralAt(i) {
  if (i === 0) return [0, 0];
  const r = ringOf(i);
  const k = i - (2 * r - 1) ** 2;
  const [[sx, sy], [dx, dy]] = LEGS[Math.floor(k / (2 * r))](r);
  const m = k % (2 * r);
  return [sx + m * dx, sy + m * dy];
}

// How a new square takes its form (world.json `pick`), out of the forms
// world.json `newForms` names (all of `forms` when it has none)
const newFormsOf = (world) => Array.isArray(world.newForms)
  ? world.forms.filter((f) => world.newForms.includes(f.map)) : world.forms;
const PICKS = {
  byOrder: (forms, idx) => forms[idx % forms.length].map,
};

const cellKey = (x, y) => x + "," + y;
const copy = (sq) => ({ ...sq });

function createGrid({ world, squares = [], rnd }) {
  const pick = PICKS[world.pick];
  if (!pick) throw new Error("relay-world: unknown pick " + JSON.stringify(world.pick));
  if (typeof rnd !== "function") throw new Error("relay-world: rnd is required");

  const byCell = new Map();     // "x,y" -> sq (the grid's own records)
  const byCodeMap = new Map();  // code -> sq
  const touched = new Set();    // cell keys changed since changed()
  let nextIdx = 0;

  const index = (sq) => {
    byCell.set(cellKey(sq.x, sq.y), sq);
    byCodeMap.set(sq.code, sq);
    nextIdx = Math.max(nextIdx, sq.idx + 1);
  };
  /* owner 2026-12-13: a saved square of a form's old name (world.json
     renamed) loads under its name now and is written back */
  const renamed = world.renamed || {};
  const migrated = [];
  for (const s of squares) {
    const sq = copy(s);
    if (Object.hasOwn(renamed, sq.form)) { sq.form = renamed[sq.form]; migrated.push(sq); }
    index(sq);
  }

  const touch = (sq) => touched.add(cellKey(sq.x, sq.y));
  migrated.forEach(touch);
  const find = (x, y) => byCell.get(cellKey(x, y)) || null;
  const out = (sq) => (sq ? copy(sq) : null);
  const owned = (pid) => [...byCell.values()].filter((s) => s.owner === pid).sort((a, b) => a.idx - b.idx);

  function home(pid) {
    const mine = owned(pid);
    return mine.find((s) => s.placed === pid) || mine[0] || null;
  }

  function lowestFree() {
    let best = null;
    for (const s of byCell.values()) if (s.owner === null && s.kind !== "market" && (!best || s.idx < best.idx)) best = s;
    return best;
  }

  function fresh() {
    const idx = nextIdx;
    const [x, y] = spiralAt(idx);
    const sq = { x, y, code: squareCode(x, y, 0), form: pick(newFormsOf(world), idx), owner: null, seed: rnd(), gen: 0, idx, placed: null };
    index(sq);
    return sq;
  }

  function place(pid) {
    const have = home(pid);
    if (have) return out(have);
    const sq = lowestFree() || fresh();
    sq.owner = pid;
    sq.placed = pid;
    touch(sq);
    return out(sq);
  }

  function give(x, y, pid) {
    const sq = find(x, y);
    if (!sq || sq.kind === "market") return null;   // Market T2: the market is never anyone's
    // owner's answer (2026-11-21): a conquered square starts at the default fee
    if (sq.owner !== pid && sq.fee != null) sq.fee = null;
    sq.owner = pid;
    sq.placed = sq.placed === pid ? pid : null;   // given away: no longer anyone's placed home
    touch(sq);
    return out(sq);
  }

  /* economy Task 12: the owner's transit fee on the square at code (the
     caller clamps it); a freed square forgets it (free, below) */
  function setFee(code, fee) {
    const sq = byCodeMap.get(code);
    if (!sq) return null;
    sq.fee = fee;
    touch(sq);
    return out(sq);
  }

  /* maze tempo (2026-12-06): the owner's tempo slider on the square at code
     (the caller checks owner, bounds and step). give keeps it: the new owner
     inherits the running tempo; a freed square forgets it (free, below) */
  function setTempo(code, v) {
    const sq = byCodeMap.get(code);
    if (!sq) return null;
    sq.tempo = v;
    touch(sq);
    return out(sq);
  }

  // owner null, gen+1, a new code and a new seed; the old code no longer resolves
  // (economy Task 12: and an owner's fee goes back to the default; maze tempo:
  // and the slider is gone, a gray maze runs at its map's base)
  function free(sq) {
    byCodeMap.delete(sq.code);
    if (sq.fee != null) sq.fee = null;
    if (sq.tempo != null) sq.tempo = null;
    sq.owner = null;
    sq.placed = null;
    sq.gen += 1;
    sq.code = squareCode(sq.x, sq.y, sq.gen);
    sq.seed = rnd();
    byCodeMap.set(sq.code, sq);
    touch(sq);
    return out(sq);
  }

  /* Market T2: the market is an ordinary square with kind "market" and no
     owner. The first one stays; else the spot's square if free, else the
     nearest free square (|dx|+|dy|, tie -> lowest idx), else a fresh one. */
  const markets = () => [...byCell.values()].filter((s) => s.kind === "market").sort((a, b) => a.idx - b.idx);

  /* grow the spiral (every new square saved, owner null) until the spot's cell
     exists; the spot's square if it is free, else the last one made. At most
     world.json marketGrowCap squares (a spot never reached, or a taken one,
     falls back to the last one made; one square at least). */
  function grow(spot) {
    const cap = Math.max(1, Number.isFinite(world.marketGrowCap) ? world.marketGrowCap : 1);   // a bad config still makes one square
    let sq = null, at = find(spot.x, spot.y);
    for (let n = 0; n < cap && (!sq || !at); n++) {
      sq = fresh();
      touch(sq);
      at = find(spot.x, spot.y);
    }
    return at && at.owner === null ? at : sq;
  }

  /* the first market stays; else (a) the spot's square if free, (b) a spot
     with no square yet: the spiral grows to it (free squares elsewhere do not
     count), (c) a taken spot: the nearest free square (|dx|+|dy|, tie ->
     lowest idx), else grow */
  function nearestFree(spot) {
    let best = null, bestD = Infinity;
    for (const s of byCell.values()) {
      if (s.owner !== null) continue;
      const d = Math.abs(s.x - spot.x) + Math.abs(s.y - spot.y);
      if (d < bestD || (d === bestD && s.idx < best.idx)) { best = s; bestD = d; }
    }
    return best;
  }

  function ensureMarket(spot) {
    if (!spot) return null;
    const have = markets()[0];
    if (have) return out(have);
    const at = find(spot.x, spot.y);
    const sq = (at ? nearestFree(spot) : null) || grow(spot);
    sq.kind = "market";
    touch(sq);
    return out(sq);
  }

  /* owner 2026-12-13: the admin adds n free squares by hand, at the next
     spiral cells, in the given form (the caller checks it is a world form) */
  function addFree(n, form) {
    const made = [];
    for (let i = 0; i < n; i++) {
      const sq = fresh();
      sq.form = form;
      touch(sq);
      made.push(copy(sq));
    }
    return made;
  }

  const vacate = (pid) => owned(pid).map(free);

  function vacateAt(x, y) {
    const sq = find(x, y);
    if (!sq || sq.kind === "market") return null;
    return free(sq);
  }

  function neighbour(x, y, side) {
    const step = Object.hasOwn(world.sides, side) ? world.sides[side] : null;
    return step ? out(find(x + step[0], y + step[1])) : null;
  }

  /* containers-login Task 7: every square of `from` goes to `to`; a home
     placed for `from` becomes `to`'s placed home. Not marked changed: the
     caller writes the returned copies in its own commit. */
  function moveOwner(from, to) {
    return owned(from).map((sq) => {
      sq.owner = to;
      if (sq.placed === from) sq.placed = to;
      return copy(sq);
    });
  }

  function changed() {
    const list = [...touched].map((k) => out(byCell.get(k)));
    touched.clear();
    return list;
  }

  return {
    place,
    at: (x, y) => out(find(x, y)),
    byCode: (code) => out(byCodeMap.get(code)),
    homeOf: (pid) => out(home(pid)),
    ownedBy: (pid) => owned(pid).map(copy),
    neighbour,
    give,
    vacate,
    vacateAt,
    moveOwner,
    setFee,
    setTempo,
    ensureMarket,
    addFree,
    markets: () => markets().map(copy),
    changed,
    all: () => [...byCell.values()].sort((a, b) => a.idx - b.idx).map(copy),
  };
}

module.exports = { spiralAt, squareCode, createGrid };
