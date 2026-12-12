// src/app/view-mode/surface.js — desktop mode Task 7: the game canvas's backing
// store per view. desktop(): watches the box (observe(box, f) -> stop; main.js:
// a ResizeObserver) and sizes the canvas to the box's CSS size x devicePixelRatio.
// mobile(): stops watching and puts back the canvas's own size (index.html: 460x640) — unless
// fillMobile (the 3D city: any shape fits its camera), then it watches the box there too.
// The box must take its size from the layout, not from the canvas (Task 8's CSS).
export function createSurface({ canvas, box, observe, dpr, fillMobile = false }){
  const home = { width: canvas.width, height: canvas.height };
  let stop = null;
  const set = (w, h) => {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  };
  // r: the box's content rect in CSS px
  const fit = (r) => {
    const d = dpr() || 1;
    set(Math.max(1, Math.round(r.width * d)), Math.max(1, Math.round(r.height * d)));
  };
  return {
    desktop(){ if (!stop) stop = observe(box, fit); },
    mobile(){
      if (fillMobile) { if (!stop) stop = observe(box, fit); return; }
      if (stop) stop();
      stop = null;
      set(home.width, home.height);
    },
  };
}
