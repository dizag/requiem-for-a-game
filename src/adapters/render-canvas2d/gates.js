// src/adapters/render-canvas2d/gates.js — the maze's portals in the flat
// look: a ring that lies still at rest; active, its signs turn and plasma
// fills it, brighter as someone is about to come out. World space.
//   gateState(gate, near)  -> "rest" | "active" | "burst" (pure)
//   drawGates(ctx, P, gates, near, simMs, CELL)   P: the theme's "gates"
const TAU = Math.PI * 2;

export const gateState = (gate, near) => {
  if (gate.burst) return "burst";
  return gate.on || near ? "active" : "rest";
};

const turnOf = (P, look, simMs) => (look.turns ? (simMs % P.turnMs) / P.turnMs * TAU : 0);

function drawGate(ctx, P, look, { x, y, r }, turn){
  ctx.save();
  ctx.translate(x, y); ctx.rotate(turn);
  ctx.globalAlpha = look.fill;
  ctx.fillStyle = P.plasma;
  ctx.beginPath(); ctx.arc(0, 0, r * P.inner, 0, TAU); ctx.fill();
  ctx.globalAlpha = look.alpha;
  ctx.strokeStyle = P.stone; ctx.lineWidth = P.stoneW;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  ctx.strokeStyle = P.sign; ctx.lineWidth = P.signW;
  for (let i = 0; i < P.signs; i++){
    const a = i / P.signs * TAU;
    ctx.beginPath(); ctx.arc(0, 0, r, a, a + P.signArc); ctx.stroke();
  }
  ctx.restore();
}

export function drawGates(ctx, P, gates, near, simMs, CELL){
  gates.forEach((g, i) => {
    const look = P.look[gateState(g, !!near?.[i])];
    const r = CELL * (g.centre ? P.centreR : P.edgeR);
    drawGate(ctx, P, look, { x: g.x * CELL, y: g.y * CELL, r }, turnOf(P, look, simMs));
  });
}
