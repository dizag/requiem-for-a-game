// render-canvas2d/guide-ring.js — the delivery sight (owner 2026-12-14: "the
// arrow is hard to see; put it on the ship as a big circle with a thin line,
// the arrow hung on it, like a futuristic interface"). A big thin ring round
// my ship with slowly turning ticks; while the target is outside the ring, a
// brighter arc and an arrowhead on the ring point at it. Screen space, so
// both the 2D canvas (render.js) and the 3D city's HUD layer (hud-layer.js)
// draw it the same way, in every look. Every colour and size is the theme's
// `guide` (G.arrow, G.rim, G.rimW) and `guide.ring` (assets-pixelnight).
//   ringAt(anchor, target, r) -> {x, y, ang} | null: the ring's centre (the
//     anchor) and the angle toward the target; ang null when the target is
//     inside the ring (or on the ship); null with no anchor or target
//   drawRing(ctx, G, ring, simMs): the ring, its ticks, and the arrow
const TAU = Math.PI * 2;

function ringAt(anchor, target, r){
  if (!anchor || !target) return null;
  const dx = target[0] - anchor[0], dy = target[1] - anchor[1];
  return { x: anchor[0], y: anchor[1], ang: Math.hypot(dx, dy) > r ? Math.atan2(dy, dx) : null };
}

function circle(ctx, R){
  ctx.beginPath(); ctx.arc(0, 0, R.r, 0, TAU); ctx.stroke();
}

// the ticks: R.ticks marks round the ring's inside, every R.majorEvery a
// longer one; they turn once per R.spinMs (drawn by angle, not by rotate)
function ticks(ctx, R, simMs){
  const spin = TAU * ((simMs % R.spinMs) / R.spinMs);
  ctx.globalAlpha = R.tickAlpha;
  ctx.beginPath();
  for (let i = 0; i < R.ticks; i++){
    const a = spin + i * TAU / R.ticks, len = i % R.majorEvery ? R.tickLen : R.majorLen;
    const c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(c * R.r, s * R.r); ctx.lineTo(c * (R.r - len), s * (R.r - len));
  }
  ctx.stroke();
}

// toward the target: a brighter, thicker arc and an arrowhead on the ring
function pointer(ctx, G, R, ang){
  const half = R.arcDeg * Math.PI / 360, s = R.arrow;
  ctx.globalAlpha = 1; ctx.lineWidth = R.arcW;
  ctx.beginPath(); ctx.arc(0, 0, R.r, ang - half, ang + half); ctx.stroke();
  ctx.rotate(ang); ctx.translate(R.r + R.lift, 0);
  ctx.fillStyle = G.arrow; ctx.strokeStyle = G.rim; ctx.lineWidth = G.rimW;
  ctx.beginPath();
  ctx.moveTo(s, 0); ctx.lineTo(-s * 0.6, -s * 0.8); ctx.lineTo(-s * 0.2, 0); ctx.lineTo(-s * 0.6, s * 0.8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
const POINTER = { true: pointer, false: () => undefined };

function drawRing(ctx, G, ring, simMs){
  const R = G.ring;
  ctx.save();
  ctx.translate(ring.x, ring.y);
  ctx.strokeStyle = G.arrow; ctx.shadowColor = G.arrow; ctx.shadowBlur = R.glow;
  ctx.lineWidth = R.w; ctx.globalAlpha = R.alpha;
  circle(ctx, R);
  ticks(ctx, R, Number.isFinite(simMs) ? simMs : 0);
  POINTER[ring.ang !== null](ctx, G, R, ring.ang);
  ctx.restore();
}

export { ringAt, drawRing };
