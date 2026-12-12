// render-three-city/gpu-loss.js — when the phone takes the graphics card away (iOS does it when
// memory runs out), the 3D canvas goes black. Asks the browser to give it back (three.js then
// rebuilds its side); if it is not back within afterS seconds, reload() (the page starts again).
/** @returns stop(): stops watching */
export function watchContextLoss(canvas, afterS, reload, timers = globalThis) {
  let wait = null;
  const lost = (e) => { e.preventDefault(); if (wait === null) wait = timers.setTimeout(reload, afterS * 1000); };
  const back = () => { if (wait !== null) timers.clearTimeout(wait); wait = null; };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", back);
  return () => { back(); canvas.removeEventListener("webglcontextlost", lost); canvas.removeEventListener("webglcontextrestored", back); };
}
