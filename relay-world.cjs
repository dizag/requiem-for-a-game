"use strict";
// relay-world.cjs — the world grid (world-map Task 5). A pure module: no I/O,
// no time, no Math.random; the seed source `rnd() -> int in [0, 2^31)` is
// injected (the relay passes crypto.randomInt).
//
// Squares sit on a square spiral around (0,0) (y grows to the south). A square
// record is plain JSON: {x, y, code, form, owner, seed, gen, idx}, with
//   code = "MAZE-" + fnv1a("sq:" + x + "," + y + "#" + gen), 8 upper hex digits.
// The grid never creates a `fee` slot: the store adds it (null = default).
// Fields a restored square carries beyond these (such as `fee`) are kept.
//
// A new player takes the vacated square with the lowest idx, else the next
// spiral square, so the squares always fill spiral 0..n-1 and stay connected.
// Home (ruling R8): the square the player was placed on while he still owns
// it, else his owned square with the lowest idx, else none.
const PacCore = require("./pacman-core.js");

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

// How a new square takes its form (world.json `pick`).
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
  const placed = new Map();     // pid -> idx of the square place() gave him
  const touched = new Set();    // cell keys changed since changed()
  let nextIdx = 0;

  const index = (sq) => {
    byCell.set(cellKey(sq.x, sq.y), sq);
    byCodeMap.set(sq.code, sq);
    nextIdx = Math.max(nextIdx, sq.idx + 1);
  };
  for (const s of squares) index(copy(s));

  const touch = (sq) => touched.add(cellKey(sq.x, sq.y));
  const find = (x, y) => byCell.get(cellKey(x, y)) || null;
  const out = (sq) => (sq ? copy(sq) : null);
  const owned = (pid) => [...byCell.values()].filter((s) => s.owner === pid).sort((a, b) => a.idx - b.idx);

  function home(pid) {
    const idx = placed.get(pid);
    const mine = owned(pid);
    return mine.find((s) => s.idx === idx) || mine[0] || null;
  }

  function lowestFree() {
    let best = null;
    for (const s of byCell.values()) if (s.owner === null && (!best || s.idx < best.idx)) best = s;
    return best;
  }

  function fresh() {
    const idx = nextIdx;
    const [x, y] = spiralAt(idx);
    const sq = { x, y, code: squareCode(x, y, 0), form: pick(world.forms, idx), owner: null, seed: rnd(), gen: 0, idx };
    index(sq);
    return sq;
  }

  function place(pid) {
    const have = home(pid);
    if (have) return out(have);
    const sq = lowestFree() || fresh();
    sq.owner = pid;
    placed.set(pid, sq.idx);
    touch(sq);
    return out(sq);
  }

  function give(x, y, pid) {
    const sq = find(x, y);
    if (!sq) return null;
    sq.owner = pid;
    touch(sq);
    return out(sq);
  }

  function vacate(pid) {
    placed.delete(pid);
    return owned(pid).map((sq) => {
      byCodeMap.delete(sq.code);
      sq.owner = null;
      sq.gen += 1;
      sq.code = squareCode(sq.x, sq.y, sq.gen);
      sq.seed = rnd();
      byCodeMap.set(sq.code, sq);
      touch(sq);
      return out(sq);
    });
  }

  function neighbour(x, y, side) {
    const step = Object.hasOwn(world.sides, side) ? world.sides[side] : null;
    return step ? out(find(x + step[0], y + step[1])) : null;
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
    changed,
    all: () => [...byCell.values()].sort((a, b) => a.idx - b.idx).map(copy),
  };
}

module.exports = { spiralAt, squareCode, createGrid };
