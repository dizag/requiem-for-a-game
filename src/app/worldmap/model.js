// src/app/worldmap/model.js — world-map Task 11: the world map as plain
// data. Pure: no DOM, no socket, no time.
//
// mapModel(msg) -> {cells, bounds}
//   msg: the relay's {t:"map", here, squares, fog} (net-server.js mapOf):
//     here = my room's square {x, y} or null; squares = my known squares
//     {x, y, whose, label}; fog = their unknown neighbours {x, y}.
//   cells: [{x, y, fill, ownerIdx, here, label}] — fill is "mine",
//     "foreign", "empty" or "fog"; ownerIdx = one index per distinct label
//     of the foreign squares (in their order), the colour; null otherwise.
//     Only the label is kept of an owner (never a CID).
//   bounds: {x0, y0, x1, y1} over every cell ({0, 0, -1, -1} with none).

// a square's whose -> its fill (an unknown whose reads empty)
const FILL = { mine: "mine", foreign: "foreign", empty: "empty" };
const fillOf = (whose) => (Object.hasOwn(FILL, String(whose)) ? FILL[whose] : "empty");
const list = (a) => (Array.isArray(a) ? a.filter((c) => c && Number.isInteger(c.x) && Number.isInteger(c.y)) : []);

function mapModel(msg){
  const m = msg || {};
  const here = m.here && Number.isInteger(m.here.x) && Number.isInteger(m.here.y) ? m.here : null;
  const isHere = (c) => !!here && c.x === here.x && c.y === here.y;
  const owners = new Map();
  // the owner's colour index: foreign squares only, by label
  const IDX = {
    foreign: (label) => { if (!owners.has(label)) owners.set(label, owners.size); return owners.get(label); },
  };
  const idxOf = (fill, label) => (Object.hasOwn(IDX, fill) ? IDX[fill](label) : null);

  const cells = [];
  for (const s of list(m.squares)){
    const fill = fillOf(s.whose), label = String(s.label || "");
    cells.push({ x: s.x, y: s.y, fill, ownerIdx: idxOf(fill, label), here: isHere(s), label });
  }
  for (const f of list(m.fog))
    cells.push({ x: f.x, y: f.y, fill: "fog", ownerIdx: null, here: isHere(f), label: "" });

  const bounds = cells.length === 0 ? { x0: 0, y0: 0, x1: -1, y1: -1 } : {
    x0: Math.min(...cells.map((c) => c.x)), y0: Math.min(...cells.map((c) => c.y)),
    x1: Math.max(...cells.map((c) => c.x)), y1: Math.max(...cells.map((c) => c.y)),
  };
  return { cells, bounds };
}

export { mapModel };
