// render-canvas2d/world-map-goal.js — the world map's destination pulse
// (owner 2026-12-14: "the maze that is the destination should have something
// pulsing"). Rings in the goal colour spread from the goal square's middle
// and fade, P.goalPulse.rings of them spaced evenly over one period; the
// caller gives the phase (0..1) of its clock (worldMap.goalMs). Sizes are a
// part of the square: from P.goalPulse.from to P.goalPulse.to (past its edge).
//   goalPulse(ctx, P, r, phase)  r: the square {x, y, s}
function goalPulse(ctx, P, r, phase){
  const G = P.goalPulse, cx = r.x + r.s / 2, cy = r.y + r.s / 2;
  ctx.strokeStyle = P.goal; ctx.lineWidth = G.w;
  for (let i = 0; i < G.rings; i++){
    const k = (phase + i / G.rings) % 1;
    ctx.globalAlpha = 1 - k;
    ctx.beginPath();
    ctx.arc(cx, cy, r.s * (G.from + (G.to - G.from) * k), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export { goalPulse };
