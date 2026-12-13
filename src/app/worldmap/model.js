// src/app/worldmap/model.js — world-map Task 11: the world map as plain
// data. Pure: no DOM, no socket, no time.
//
// mapModel(msg, goal) -> {cells, bounds}
//   msg: the relay's {t:"map", here, squares, fog} (net-server.js mapOf):
//     here = my room's square {x, y} or null; squares = my known squares
//     {x, y, whose, label, home}; fog = their unknown neighbours {x, y}.
//   goal: the square my carried package goes to {x, y}, or null (owner
//     2026-12-06: a star on it); a cell's goal is true on that square.
//   cells: [{x, y, fill, ownerIdx, emblem, here, goal, label, tempo}] — fill is "mine",
//     "foreign", "empty" or "fog"; ownerIdx = a foreign square's owner's
//     colour, the tint of its home square (tint.js); a mine square's my
//     home square's tint (null without one: the palette's "mine"); null
//     otherwise.
//     Only the label is kept of an owner (never a CID).
//     tempo = the square's tempo percent when it is off the normal speed
//     (maze tempo Task 9: the badge), null otherwise and in the fog.
//     code = my maze's code ("" without one); attacked = my maze whose code is
//     in marks.attacked; viewing = code is marks.viewing (remote command Task 3).
//     clan = the owner's clan frame colour "#rrggbb" (clans part 2), else null.
//     no = the maze's number (number.js mazeNo; owner 2026-12-08), null on fog.
//   bounds: {x0, y0, x1, y1} over every cell ({0, 0, -1, -1} with none).
//   note: marks.note, a lang key for the line under the map (owner
//     2026-12-13: my picked maze is empty), or null.
import { tintOf, emblemOf, ownerSq } from "./tint.js";
import { mazeNo } from "./number.js";
import { TEMPO_PCT } from "../../config/tempo.js";

// a square's whose -> its fill (an unknown whose reads empty)
const FILL = { mine: "mine", foreign: "foreign", empty: "empty", market: "market" };
const fillOf = (whose) => (Object.hasOwn(FILL, String(whose)) ? FILL[whose] : "empty");
// a square's tempo for the badge: its percent off its normal speed (the
// square's "normal", the map's base; TEMPO_PCT without one), or null
const normalOf = (s) => (Number.isInteger(s.normal) ? s.normal : TEMPO_PCT);
const tempoOf = (s) => (Number.isInteger(s.tempo) && s.tempo !== normalOf(s) ? s.tempo : null);
// clans part 2: only a plain "#rrggbb" ever reaches the painter
const clanOf = (s) => (typeof s.frame === "string" && /^#[0-9a-f]{6}$/i.test(s.frame) ? s.frame : null);
const isSq = (c) => !!c && Number.isInteger(c.x) && Number.isInteger(c.y);
const list = (a) => (Array.isArray(a) ? a.filter((c) => c && Number.isInteger(c.x) && Number.isInteger(c.y)) : []);

// marks: {attacked: Set<code>, viewing: code} — my mazes under attack, and the one watched
const NO_MARKS = { attacked: new Set(), viewing: "" };

function mapModel(msg, goal = null, marks = NO_MARKS){
  const attackedSet = marks.attacked || NO_MARKS.attacked, viewingCode = marks.viewing || "";
  const m = msg || {};
  const here = m.here && Number.isInteger(m.here.x) && Number.isInteger(m.here.y) ? m.here : null;
  const isHere = (c) => !!here && c.x === here.x && c.y === here.y;
  const isGoal = (c) => isSq(goal) && c.x === goal.x && c.y === goal.y;
  // the owner's colour index, by the owner's colour square (tint.js ownerSq);
  // owner 2026-12-09: none known -> null, the painter's grey (no square's own)
  // owner 2026-12-05: my squares too, in my colour (my home square's), as
  // the others see them; without a home they keep the palette's "mine"
  const known = (f) => (s) => { const o = ownerSq(s); return o ? f(o) : null; };
  const IDX = { foreign: known(tintOf), mine: known(tintOf) };
  const idxOf = (fill, s) => (Object.hasOwn(IDX, fill) ? IDX[fill](s) : null);
  // the owner's emblem index (tint.js emblemOf), by the same square as its colour
  const EMB = { foreign: known(emblemOf), mine: known(emblemOf) };
  const embOf = (fill, s) => (Object.hasOwn(EMB, fill) ? EMB[fill](s) : null);

  const cells = [];
  for (const s of list(m.squares)){
    const fill = fillOf(s.whose), label = String(s.label || "");
    const code = typeof s.code === "string" ? s.code : "";
    cells.push({ x: s.x, y: s.y, fill, ownerIdx: idxOf(fill, s), emblem: embOf(fill, s), here: isHere(s), goal: isGoal(s), label,
                 tempo: tempoOf(s), no: mazeNo(s), code, clan: clanOf(s), attacked: fill === "mine" && code !== "" && attackedSet.has(code),
                 viewing: code !== "" && code === viewingCode });
  }
  for (const f of list(m.fog))
    cells.push({ x: f.x, y: f.y, fill: "fog", ownerIdx: null, emblem: null, here: isHere(f), goal: isGoal(f), label: "", tempo: null, no: null, clan: null,
                 code: "", attacked: false, viewing: false });

  const bounds = cells.length === 0 ? { x0: 0, y0: 0, x1: -1, y1: -1 } : {
    x0: Math.min(...cells.map((c) => c.x)), y0: Math.min(...cells.map((c) => c.y)),
    x1: Math.max(...cells.map((c) => c.x)), y1: Math.max(...cells.map((c) => c.y)),
  };
  return { cells, bounds, note: typeof marks.note === "string" && marks.note !== "" ? marks.note : null };
}

// a canvas pixel -> the cell under it, or null (bounds' corner is pixel 0,0;
// cell (x0+i, y0+j) covers pixels [i*cellPx, (i+1)*cellPx) across, same down)
function cellAt(model, cellPx, px, py){
  const b = model.bounds;
  if (!(px >= 0 && py >= 0) || !(cellPx > 0)) return null;
  const x = b.x0 + Math.floor(px / cellPx), y = b.y0 + Math.floor(py / cellPx);
  return model.cells.find((c) => c.x === x && c.y === y) || null;
}

export { mapModel, cellAt };
