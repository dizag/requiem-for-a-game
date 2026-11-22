// relay-cmds.js — artifacts plan Task 9 (spec §6.9): the backpack between
// the relay and the world. The relay's book (KitBook) holds every player's
// pack; the world takes it on a join and tells every change back.
//
// Commands (relay-only, net §6.2 {check, apply}; `shared`: the mission
// plugin reads the same command for its `rescue`, plugins.js merges them,
// every check must allow it, artifacts applies first):
//   kit{seat, pack, hp, rescue}  the pack set absolutely after the in-world
//     check (catalog.js cleanPack: unknown types dropped, counts capped at
//     max, left / hp clamped to the full piece, order kept), h.hp clamped
//     to 1..HERO_HP_MAX (none: HERO_HP), sel 0. A missing pack is an empty
//     one; a pack that is not a list or an hp that is not an integer is
//     refused. The kit is the relay's own value: the told mark follows it
//     (no report back). A zero kit on a seat with no pack entry writes no
//     entry (a woken round skips the zero kits its base shows, base-holds:
//     the world must be the same either way).
//   give{seat, type, count}  a shop purchase: addTo (stacks, or a new slot
//     at the end: the selected slot stays selected); a leftover over the
//     row's max reports {k:"capped", seat, item:type, ref:type, n}. No type
//     is no purchase here (a rescue alone is mission's).
// Reports: {k:"pack", seat, pack, hp} with the absolute pack (the relay's
// agreed set is idempotent): tellPacks(w) (timers world.tick, after the
// bombs) tells every hero whose mark changed since the last report;
// tellPack(w, h) one hero (hook onHeroDie, after the scatter: a death is
// told at once, even when the world stops there). markOf = sumOf(pack) +
// hp (uint32): sel alone is no change.
// Pure: no DOM, no Math.random, no time.
"use strict";

import { sumOf } from "../../core/hash.js";
import { CATALOG, cleanPack } from "./catalog.js";
import { addTo } from "./pack.js";
import { artOf } from "./layer.js";

const own = Object.prototype.hasOwnProperty;
const isInt = Number.isInteger;
const isCount = (v) => isInt(v) && v >= 0;
const NO_SLOTS = Object.freeze([]);
const NOTHING = 0;

const isSeat = (w, s) => isInt(s) && s >= 0 && s < w.heroes.length;
const slotsOf = (s, id) => s.pack[id] ?? NO_SLOTS;
const copySlot = (x) => ({ type: x.type, count: x.count, left: x.left, hp: x.hp });

// the mark of a pack and an hp; no entry in told = an empty pack, HERO_HP
const markOf = (slots, hp) => (sumOf(slots) + hp) >>> 0;
const startMark = (w) => markOf(NO_SLOTS, w.numbers.HERO_HP);
const toldOf = (s, w, id) => s.told[id] ?? startMark(w);
// by "the mark is the start one": no entry (one shape for "none")
const PUT_MARK = {
  true:  (s, id) => { delete s.told[id]; },
  false: (s, id, m) => { s.told[id] = m; },
};
const keepMark = (w, s, id, m) => PUT_MARK[m === startMark(w)](s, id, m);

// by "the mark changed": told, or nothing
const TELL = {
  true:  (w, s, h, m) => {
    (w.reports ?? []).push({ k: "pack", seat: h.id, pack: slotsOf(s, h.id).map(copySlot), hp: h.hp });
    keepMark(w, s, h.id, m);
  },
  false: () => undefined,
};
function tellHero(w, s, h){
  const m = markOf(slotsOf(s, h.id), h.hp);
  TELL[m !== toldOf(s, w, h.id)](w, s, h, m);
}
// by "the world runs the artifacts layer"
const WITH_LAYER = {
  true:  (w, fn) => fn(artOf(w)),
  false: () => NOTHING,
};
const tellPack = (w, h) => WITH_LAYER[artOf(w) !== null](w, (s) => tellHero(w, s, h));
const tellPacks = (w) => WITH_LAYER[artOf(w) !== null](w, (s) => {
  for (const h of w.heroes) tellHero(w, s, h);
});

// by "the hero ends with slots or already had an entry": stored with sel
// 0; else no entry (a zero kit on a new seat writes nothing)
const PUT_PACK = {
  true:  (s, id, slots) => { s.pack[id] = slots; s.sel[id] = 0; },
  false: () => undefined,
};
const storeKit = (s, id, slots) => PUT_PACK[slots.length > NOTHING || own.call(s.pack, id)](s, id, slots);

function applyKit(w, c){
  const h = w.heroes[c.seat];
  const hero = { hp: w.numbers.HERO_HP, hpMax: w.numbers.HERO_HP_MAX };
  const { pack, hp } = cleanPack(CATALOG, c.pack ?? NO_SLOTS, c.hp, hero);
  h.hp = hp;
  WITH_LAYER[artOf(w) !== null](w, (s) => {
    storeKit(s, h.id, pack);
    keepMark(w, s, h.id, markOf(pack, hp));
  });
}

// by "the purchase did not all fit": capped
const CAPPED = {
  true:  (w, seat, type, n) => (w.reports ?? []).push({ k: "capped", seat, item: type, ref: type, n }),
  false: () => undefined,
};
const PUT_SLOTS = {
  true:  (s, id, slots) => { s.pack[id] = slots; },
  false: () => undefined,
};
// a give with a type: into the pack (a copy: an empty result on a new seat
// writes no entry)
function addPurchase(w, s, h, c){
  const slots = slotsOf(s, h.id).map(copySlot);
  const cut = addTo(slots, CATALOG, c.type, c.count);
  PUT_SLOTS[slots.length > NOTHING || own.call(s.pack, h.id)](s, h.id, slots);
  CAPPED[cut > NOTHING](w, h.id, c.type, cut);
}
// by "the give names a type"
const GIVE = {
  true:  (w, c) => WITH_LAYER[artOf(w) !== null](w, (s) => addPurchase(w, s, w.heroes[c.seat], c)),
  false: () => undefined,
};

const isKit = (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat) &&
  (c.pack === undefined || Array.isArray(c.pack)) && (c.hp === undefined || isInt(c.hp));
const isGive = (w, seat, c) => isSeat(w, seat) && !!c && isSeat(w, c.seat) &&
  (c.type === undefined || (own.call(CATALOG.types, c.type) && isCount(c.count)));

const relayCmds = {
  kit:  { shared: true, check: isKit, apply: (w, seat, c) => applyKit(w, c) },
  give: { shared: true, check: isGive, apply: (w, seat, c) => GIVE[c.type !== undefined](w, c) },
};

export { relayCmds, tellPack, tellPacks };
