// src/app/view-mode/desk-scale.js — desktop mode Task 7: the desktop numbers as
// the renderer reads them. config's cellMin / cellMax are CSS px; the desktop
// canvas's backing store is CSS px x devicePixelRatio (surface.js), so they are
// read x dpr() (live: a window moved to another screen), rounded to whole px.
// edgeCells counts squares, not px: it stays. uiScale = dpr(): the renderer
// draws its screen texts and the minimap that much bigger, so they keep
// their CSS size (render-canvas2d/ui-scale.js).
export function scaledDesk(desk, dpr){
  const px = (n) => Math.max(1, Math.round(n * (dpr() || 1)));
  return Object.freeze({
    get cellMin(){ return px(desk.cellMin); },
    get cellMax(){ return px(desk.cellMax); },
    get edgeCells(){ return desk.edgeCells; },
    get uiScale(){ return dpr() || 1; },
  });
}
