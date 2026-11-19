"use strict";
// relay-roommap.cjs — final fix 3: the map a room code is built on, for an
// entry by code (a BACK link, ?room=, the lobby) whose room /rooms does not
// list (a starter, a grey square, a live conquest room). A pure module.
//
// roomMapOf(code, { rooms, grid }) -> { code, map? }: the code without its
// seat tail, and the map name of its live room, else of its square (the
// square's form); neither = no map (the page keeps the URL's). Only a map
// name goes out: never a CID, an owner or a seed.
const SQUARE = /^MAZE-/;
// where a code's map is looked up, in order; the first name wins
const SOURCES = [
  (code, w) => { const r = w.rooms && w.rooms.get(code); return r && r.map; },
  (code, w) => { const s = w.grid && SQUARE.test(code) ? w.grid.byCode(code) : null; return s && s.form; },
];

function roomMapOf(raw, world) {
  const code = String(raw || "").split("@")[0].slice(0, 16).toUpperCase();
  for (const src of SOURCES) {
    const map = code ? src(code, world || {}) : "";
    if (map) return { code, map: String(map) };
  }
  return { code };
}

module.exports = { roomMapOf };
