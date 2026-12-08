// bait.js — ghost-command Task 2: the maze's bait, a real pile on the floor
// ({key, type, count:1, left, hp, bait:1}), at most one. The relay's own
// commands (relay-only, {check, apply}):
//   baitSet{type, count:1, left, hp, x, y}  puts the bait on a free cell and
//     takes the old one away. The cell is NOT in check (free or not, in the
//     map or not): on a busy or outside cell (a pile, a portal, a wall) the new item is given back as a report,
//     so the piece never vanishes.
//   baitClear{}   takes the bait away (nothing: nothing happens, no report).
//   packTake{seat, type}  one piece out of the seat's pack (a slot that is
//     `on` or missing: nothing); the last piece takes the slot's left/hp,
//     else a fresh piece's.
// Reports (like tellPack, into w.reports): {k:"baitBack", type, count, left,
// hp, ref} the item goes back to the owner; {k:"baitTook", seat, type, left,
// hp, ref} one piece left that seat's pack (ref: below, `say`). A hero steps on the bait like on any pile
// (floor.js takeArtifact); then baitOf is null.
// Pure: no DOM, no Math.random, no time.
"use strict";

import { keyOf, keyXY } from "../../core/machine/util.js";
import { CATALOG } from "./catalog.js";
import { fresh, clampSel } from "./pack.js";
import { artOf } from "./layer.js";
import { isFree, inMap } from "./floor.js";

const own = Object.prototype.hasOwnProperty;
const isInt = Number.isInteger;

const baitAt = (s) => s.floor.findIndex((f) => f.bait === 1);
// ref: the report's index in this tick's w.reports (reset each tick, filled
// in the same order on every tablet), so two bait reports of one tick get
// two relay keys (mission-reports.cjs reportKey: tick|k|seat|ref)
const say = (w, r) => { const rs = w.reports ?? []; rs.push({ ...r, ref: String(rs.length) }); };
const back = (w, f) => say(w, { k: "baitBack", type: f.type, count: f.count, left: f.left, hp: f.hp });

// the bait pile as a cell, or null
function baitOf(w){
  const s = artOf(w);
  const i = s === null ? -1 : baitAt(s);
  return BAIT_OF[i >= 0](s, i);
}
const BAIT_OF = {
  true:  (s, i) => { const [x, y] = keyXY(s.floor[i].key); return { key: s.floor[i].key, x, y }; },
  false: () => null,
};

// by "a bait is on the floor": it goes back to the owner
const DROP_OLD = {
  true:  (w, s, i) => { back(w, s.floor[i]); s.floor.splice(i, 1); },
  false: () => undefined,
};
const dropOld = (w, s) => { const i = baitAt(s); DROP_OLD[i >= 0](w, s, i); };

// by "the cell takes a pile": the bait lies there, or the item goes back
const PLACE = {
  true:  (w, s, f) => { s.floor.push(f); },
  false: (w, s, f) => back(w, f),
};
const roomFor = (w, s, x, y) => inMap(w, x, y) && !s.floor.some((f) => f.key === keyOf(x, y))
  && isFree(w, x, y, keyOf(x, y));

function applySet(w, seat, c){
  const s = artOf(w);
  dropOld(w, s);
  const f = { key: keyOf(c.x, c.y), type: c.type, count: 1, left: c.left ?? null, hp: c.hp ?? null, bait: 1 };
  PLACE[roomFor(w, s, c.x, c.y)](w, s, f);
}

// left / hp: missing, null or a count (layer.js isSlot's rule)
const isNullOr = (v) => v === undefined || v === null || (isInt(v) && v >= 0);
const checkSet = (w, seat, c) => artOf(w) !== null && !!c && own.call(CATALOG.types, c.type) && c.count === 1
  && isInt(c.x) && isInt(c.y) && isNullOr(c.left) && isNullOr(c.hp);

// by "the slot has a piece to give": one piece out, told
const slotAt = (w, s, c) => (s.pack[c.seat] ?? []).findIndex((x) => x.type === c.type && x.on !== true);
const GIVE = {
  true:  (w, s, c, i) => {
    const p = s.pack[c.seat], x = p[i];
    const out = LAST[x.count === 1](CATALOG, x);
    x.count -= 1;
    CUT[x.count === 0](p, i);
    s.sel[c.seat] = clampSel(p, s.sel[c.seat] ?? 0);
    say(w, { k: "baitTook", seat: c.seat, type: c.type, left: out.left, hp: out.hp });
  },
  false: () => undefined,
};
const LAST = {
  true:  (cat, x) => ({ left: x.left, hp: x.hp }),
  false: (cat, x) => fresh(cat, x.type),
};
const CUT = {
  true:  (p, i) => { p.splice(i, 1); },
  false: () => undefined,
};
function applyTake(w, seat, c){
  const s = artOf(w), i = slotAt(w, s, c);
  GIVE[i >= 0](w, s, c, i);
}
const checkTake = (w, seat, c) => artOf(w) !== null && !!c && isInt(c.seat) && c.seat >= 0
  && c.seat < w.heroes.length && own.call(CATALOG.types, c.type);

const baitCmds = {
  baitSet:   { check: checkSet, apply: applySet },
  baitClear: { check: (w) => artOf(w) !== null, apply: (w) => dropOld(w, artOf(w)) },
  packTake:  { check: checkTake, apply: applyTake },
};

export { baitCmds, baitOf };
