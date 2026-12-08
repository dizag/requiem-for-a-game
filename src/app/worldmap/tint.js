// src/app/worldmap/tint.js — one colour per player on both maps (the world
// map and the minimap). A player's colour is its home square's tint, so it
// is the same on every viewer's screen and on all the squares it owns.
// Pure: no DOM, no socket.
//
// tintOf({x, y}) -> an integer colour index (the painter takes it modulo
//   its owner palette): x + 3y, so with 6 colours every neighbouring square,
//   diagonals too, differs (steps 1, 3, 2, 4).
// createSeatTints() -> { onMap(msg), of(seat), owner() }: keeps the last
//   map's seats (each seat's player's home square, or null) -> of(seat) the
//   seat's tint, null when unknown; owner() the tint of the owner of the
//   square I am in (its home square), null when free or unknown — the
//   colour of that maze's flags while its owner is away.
//
// emblemOf({x, y}) -> an integer emblem index (owner 2026-12-08: a small
//   sign over each pacman and on its squares, so two players of one colour
//   still differ; the painter takes it modulo its emblem list): 6y - x.
//   With 8 colours and 8 emblems, (colour, emblem) is one of 64 pairs and no
//   two colour squares in any 8 x 8 block share a pair; neighbours,
//   diagonals too, never share an emblem either. Set by the colour square,
//   so it never changes, like the colour.
// createSeatTints().emblem(seat) -> the seat's emblem index or null.
const STEP_Y = 3, EMBLEM_Y = 6;
const tintOf = (sq) => sq.x + STEP_Y * sq.y;
const emblemOf = (sq) => EMBLEM_Y * sq.y - sq.x;
const isSq = (s) => !!s && Number.isInteger(s.x) && Number.isInteger(s.y);

const sameSq = (a, b) => a.x === b.x && a.y === b.y;
// the home square of the owner of the square `here`, from the map's squares
function ownerHome(msg){
  const here = msg && msg.here, list = msg && Array.isArray(msg.squares) ? msg.squares : [];
  const sq = isSq(here) ? list.find((s) => isSq(s) && sameSq(s, here)) : null;
  return sq && isSq(sq.home) ? sq.home : null;
}

function createSeatTints(){
  let seats = [], home = null;
  return {
    onMap(msg){ seats = msg && Array.isArray(msg.seats) ? msg.seats : []; home = ownerHome(msg); },
    of(seat){ const s = seats[seat]; return isSq(s) ? tintOf(s) : null; },
    emblem(seat){ const s = seats[seat]; return isSq(s) ? emblemOf(s) : null; },
    owner(){ return home ? tintOf(home) : null; },
  };
}

export { tintOf, emblemOf, createSeatTints };
