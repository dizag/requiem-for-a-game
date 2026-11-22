// pack.js — the hero's backpack (artifacts spec 2026-11-22): a list of slots
// {type, count, left, hp, on} in pickup order. `on` (follow-up 2026-11-22,
// owner: nothing starts by itself) is true once the player turned the
// current piece of a timed slot on (the use button); a new slot and every
// fresh piece start off. Piles on the floor and the relay's kits carry no
// `on`: a slot made from them starts off. `left` (ticks of the current
// piece) is null for a type whose catalog row has no durTicks; `hp` is the
// current piece's durability, only for a type that absorbs (its row has
// `blocks`: the shield), else null (life's row hp is a heal amount, read
// from the catalog, never from the slot). Only the current piece is partly used;
// the pieces behind it are full and start with fresh().
//
// fresh(cat, type) -> {left, hp} of one full piece.
// addTo(slots, cat, type, count, left?, hp?) -> leftover: stacks onto the
//   slot of `type` or appends one; capped at the row's `max` (no max: no
//   cap). A dropped pile's own left/hp set the current piece only when the
//   slot is new (it was empty).
// spendOne(slots, i, cat): one piece used up; the next starts fresh and
//   off; at count 0 the slot is removed.
// turnOn(slots, i) -> bool: the slot's current piece on; false when it
//   already was (nothing happened).
// nextSel(slots, sel) / clampSel(slots, sel): a valid index, 0 when empty.
// tickSlot(slots, i, cat): the current piece's left - 1; at 0 it is spent.
// absorb(slots, i, cat, amount) -> leftover: the shield takes min(hp,
//   amount); at hp 0 the piece is spent and the rest goes on (never to the
//   next piece of the stack). A slot with hp null takes nothing.
//
// Pure and integer-only: lockstep code. They mutate only `slots`.

const own = Object.prototype.hasOwnProperty;
const valueOf = (row, field) => (own.call(row, field) ? row[field] : null);
const capOf = (row) => (own.call(row, "max") ? row.max : Number.MAX_SAFE_INTEGER);

// by "the row absorbs" (has blocks): its hp is the piece's durability
const DURABILITY = {
  true:  (row) => row.hp,
  false: () => null,
};

export function fresh(cat, type) {
  const row = cat.types[type];
  return { left: valueOf(row, "durTicks"), hp: DURABILITY[own.call(row, "blocks")](row) };
}

const given = (v, full) => (v === undefined || v === null ? full : v);

export function addTo(slots, cat, type, count, left, hp) {
  let i = slots.findIndex((s) => s.type === type);
  if (i < 0) {
    const full = fresh(cat, type);
    slots.push({ type, count: 0, left: given(left, full.left), hp: given(hp, full.hp), on: false });
    i = slots.length - 1;
  }
  const slot = slots[i];
  const took = Math.max(0, Math.min(count, capOf(cat.types[type]) - slot.count));
  slot.count += took;
  if (slot.count === 0) slots.splice(i, 1);
  return count - took;
}

export function spendOne(slots, i, cat) {
  const slot = slots[i];
  slot.count -= 1;
  if (slot.count <= 0) { slots.splice(i, 1); return; }
  Object.assign(slot, fresh(cat, slot.type), { on: false });
}

export function turnOn(slots, i) {
  const slot = slots[i];
  if (slot.on === true) return false;
  slot.on = true;
  return true;
}

export const nextSel = (slots, sel) => (slots.length === 0 ? 0 : (sel + 1) % slots.length);

export const clampSel = (slots, sel) => Math.max(0, Math.min(sel, slots.length - 1));

export function tickSlot(slots, i, cat) {
  const slot = slots[i];
  if (slot.left === null) return;
  slot.left -= 1;
  if (slot.left <= 0) spendOne(slots, i, cat);
}

export function absorb(slots, i, cat, amount) {
  const slot = slots[i];
  if (slot.hp === null) return amount;
  const took = Math.min(slot.hp, amount);
  slot.hp -= took;
  if (slot.hp <= 0) spendOne(slots, i, cat);
  return amount - took;
}
