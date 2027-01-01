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
// tagOf(v) -> v when it is a player's tag (three characters of its ID, the
//   relay's; owner 2027-01-01), else null: nothing else is ever painted.
// createSeatTints().tag(seat) -> the seat's player's tag or null.
const STEP_Y = 3;
const tintOf = (sq) => sq.x + STEP_Y * sq.y;
const tagOf = (v) => (typeof v === "string" && /^[0-9A-F]{3}$/.test(v) ? v : null);
const isSq = (s) => !!s && Number.isInteger(s.x) && Number.isInteger(s.y);

const sameSq = (a, b) => a.x === b.x && a.y === b.y;
// a square's owner's colour square, the one rule for the world map and the
// maze's flags (owner 2026-12-09: a pink maze flew yellow flags): an owned
// square (foreign or mine) by its owner's colour square; none known, or a
// free square: null — nobody's colour ("if it is not clear
// whose it is, it must not be coloured")
const ownerSq = (s) => (isSq(s) && isSq(s.home) ? s.home : null);
// the colour square of the owner of the square `here`, from the map's squares
function ownerHome(msg){
  const here = msg && msg.here, list = msg && Array.isArray(msg.squares) ? msg.squares : [];
  return isSq(here) ? ownerSq(list.find((s) => isSq(s) && sameSq(s, here))) : null;
}

function createSeatTints(){
  let seats = [], tags = [], home = null;
  return {
    onMap(msg){
      seats = Array.isArray(msg?.seats) ? msg.seats : [];
      tags = Array.isArray(msg?.tags) ? msg.tags : [];
      home = ownerHome(msg);
    },
    of(seat){ const s = seats[seat]; return isSq(s) ? tintOf(s) : null; },
    tag(seat){ return tagOf(tags[seat]); },
    owner(){ return home ? tintOf(home) : null; },
  };
}

export { tintOf, tagOf, ownerSq, createSeatTints };
