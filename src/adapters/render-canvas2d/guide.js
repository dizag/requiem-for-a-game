// render-canvas2d/guide.js — the delivery guide (owner 2026-12-06): while I
// carry a mission package, the door (portal cell) to leave by glows in the
// maze with a small package on it, and an arrow by my hero points at it.
// The maze turns with the player, so the arrow is drawn in screen space
// from the door's turned spot: it is always right. Which side to light
// comes from the app (src/app/mission/way.js goalSide); this file finds
// that side's portal cell in the View's maze. Every colour and size is
// the theme's `guide` (assets-pixelnight). No DOM, no globals.
//   doorCell(v, side, portal) -> {x, y} | null: the cell valued `portal` on
//     that border of v.maze (N top row, S bottom, W left column, E right)
//   spotCell(v) -> {x, y} | null: my delivery's goal cell in this maze
//     (the mission plugin's View entry goals, by my hero v.me; owner
//     2026-12-06: the mission ends on that spot, not at the door)
//   guideCell(v, side, portal): the spot when I have one here, else the door
//   arrowAt(anchor, door, gap) -> {x, y, ang} | null: the point `gap` px
//     from the anchor toward the door and the angle there; null when the
//     door is no farther than gap (it is right by the hero)
//   drawDoor(ctx, G, cell, simMs, CELL)  world space
//   drawArrow(ctx, G, at)                screen space
const TAU = Math.PI * 2;

// a side -> the cells of its border, as (i, v) -> [x, y]
const BORDER = {
  N: (i) => [i, 0],
  S: (i, v) => [i, v.rows - 1],
  W: (i, v) => [0, i],
  E: (i, v) => [v.cols - 1, i],
};
const LEN = { N: (v) => v.cols, S: (v) => v.cols, W: (v) => v.rows, E: (v) => v.rows };

function doorCell(v, side, portal){
  if (!v || !Object.hasOwn(BORDER, side) || !Number.isInteger(portal)) return null;
  for (let i = 0; i < LEN[side](v); i++){
    const [x, y] = BORDER[side](i, v);
    if (v.maze[y * v.cols + x] === portal) return { x, y };
  }
  return null;
}

function spotCell(v){
  const goals = v && v.plugins && v.plugins.mission && v.plugins.mission.goals;
  const g = Array.isArray(goals) ? goals.find((o) => o.id === v.me) : null;
  return g ? { x: g.x, y: g.y } : null;
}
const guideCell = (v, side, portal) => spotCell(v) || doorCell(v, side, portal);

function arrowAt(anchor, door, gap){
  const dx = door[0] - anchor[0], dy = door[1] - anchor[1], d = Math.hypot(dx, dy);
  if (!(d > gap)) return null;
  return { x: anchor[0] + dx / d * gap, y: anchor[1] + dy / d * gap, ang: Math.atan2(dy, dx) };
}

// the glow's strength now: between G.low and 1, one beat every G.pulseMs
const pulse = (G, simMs) => G.low + (1 - G.low) * Math.abs(Math.sin(simMs * Math.PI / G.pulseMs));

function drawDoor(ctx, G, cell, simMs, CELL){
  const cx = cell.x * CELL, cy = cell.y * CELL, R = CELL * G.glow, b = CELL * G.box;
  ctx.save();
  ctx.globalAlpha = pulse(G, simMs);
  ctx.fillStyle = G.door;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = G.rim; ctx.lineWidth = G.rimW;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = G.boxBody;
  ctx.fillRect(cx - b / 2, cy - b / 2, b, b);
  ctx.fillStyle = G.boxTape;
  ctx.fillRect(cx - b / 8, cy - b / 2, b / 4, b);
  ctx.fillRect(cx - b / 2, cy - b / 8, b, b / 4);
  ctx.restore();
}

function drawArrow(ctx, G, at){
  const s = G.size;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(at.ang);
  ctx.fillStyle = G.arrow;
  ctx.strokeStyle = G.rim; ctx.lineWidth = G.rimW;
  ctx.beginPath();
  ctx.moveTo(s, 0); ctx.lineTo(-s * 0.6, -s * 0.8); ctx.lineTo(-s * 0.2, 0); ctx.lineTo(-s * 0.6, s * 0.8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export { doorCell, spotCell, guideCell, arrowAt, drawDoor, drawArrow };
