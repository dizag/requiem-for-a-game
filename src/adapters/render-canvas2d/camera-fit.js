// src/adapters/render-canvas2d/camera-fit.js — desktop camera math, pure.
// Fits a north-up maze into the screen area: whole and centred when it
// fits, otherwise the view follows the hero with a dead zone of `edge`
// cells (the hero's cell centre stays inside it; the view moves only the
// minimum needed) and never scrolls past the maze border.
// fitCamera({areaW,areaH,cols,rows,cellMin,cellMax,edge}, hero{x,y}, prev?{ox,oy})
//   -> {cell, ox, oy, whole}; screen x of world x = ox + x*cell (same for y).
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function axis(area, n, cell, h, edge, prevO) {
  const span = n * cell;
  if (span <= area) return { o: (area - span) / 2, fit: true };
  const px = Math.min(edge * cell, area / 2); // cap: the dead zone never inverts
  const lo = px, hi = area - px;
  const s = prevO == null ? area / 2 : prevO + (h + 0.5) * cell; // hero centre on screen
  let o = prevO == null ? area / 2 - (h + 0.5) * cell : prevO;
  if (prevO != null && s < lo) o = prevO + (lo - s);
  else if (prevO != null && s > hi) o = prevO - (s - hi);
  return { o: clamp(o, area - span, 0), fit: false };
}

export function fitCamera(spec, hero, prev) {
  const { areaW, areaH, cols, rows, cellMin, cellMax, edge } = spec;
  const cell = clamp(Math.floor(Math.min(areaW / cols, areaH / rows)), cellMin, cellMax);
  const x = axis(areaW, cols, cell, hero.x, edge, prev ? prev.ox : null);
  const y = axis(areaH, rows, cell, hero.y, edge, prev ? prev.oy : null);
  return { cell, ox: x.o, oy: y.o, whole: x.fit && y.fit };
}
