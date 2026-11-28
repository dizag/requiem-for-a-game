// src/app/worldmap/tint.js — one colour per player on both maps (the world
// map and the minimap). A player's colour is its home square's tint, so it
// is the same on every viewer's screen and on all the squares it owns.
// Pure: no DOM, no socket.
//
// tintOf({x, y}) -> an integer colour index (the painter takes it modulo
//   its owner palette): x + 3y, so with 6 colours every neighbouring square,
//   diagonals too, differs (steps 1, 3, 2, 4).
// createSeatTints() -> { onMap(msg), of(seat) }: keeps the last map's
//   seats (each seat's player's home square, or null) -> of(seat) the
//   seat's tint, null when unknown.
const STEP_Y = 3;
const tintOf = (sq) => sq.x + STEP_Y * sq.y;
const isSq = (s) => !!s && Number.isInteger(s.x) && Number.isInteger(s.y);

function createSeatTints(){
  let seats = [];
  return {
    onMap(msg){ seats = msg && Array.isArray(msg.seats) ? msg.seats : []; },
    of(seat){ const s = seats[seat]; return isSq(s) ? tintOf(s) : null; },
  };
}

export { tintOf, createSeatTints };
