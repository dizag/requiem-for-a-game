// src/app/worldmap/scroll.js — owner 2026-12-08: the world map grows with
// the players, so it sits in a box that scrolls instead of shrinking. When
// the map opens, the box shows my square in its middle. Pure.
//
// centreOn(model, cellPx, box) -> {left, top}: the box's scroll position
//   that puts the "here" cell in its middle (box = {w, h}, the box's inner
//   size in px); null with no here cell (the admin's map, between rooms).
//   Never below 0; the browser clamps the top end itself.
function centreOn(model, cellPx, box){
  const c = model && Array.isArray(model.cells) ? model.cells.find((k) => k.here === true) : null;
  return c ? at(model.bounds, c, cellPx, box) : null;
}
const at = (b, c, px, box) => ({ left: Math.max(0, (c.x - b.x0 + 0.5) * px - box.w / 2),
                                 top: Math.max(0, (c.y - b.y0 + 0.5) * px - box.h / 2) });

// owner 2026-12-09: the key of my square ("x,y"), "" with none — the view
// centres again when it changes (the map is always open now)
function hereKey(model){
  const c = model && Array.isArray(model.cells) ? model.cells.find((k) => k.here === true) : null;
  return c ? c.x + "," + c.y : "";
}

export { centreOn, hereKey };
