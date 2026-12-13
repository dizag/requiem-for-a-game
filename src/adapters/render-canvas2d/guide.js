// render-canvas2d/guide.js — the delivery guide (owner 2026-12-06): while I
// carry a mission package, the door (portal cell) to leave by glows in the
// maze with a small package on it; the arrow toward it hangs on a ring
// round my hero (guide-ring.js, owner 2026-12-14). Which side to light
// comes from the app (src/app/mission/way.js goalSide); this file finds
// that side's portal cell in the View's maze. Every colour and size is
// the theme's `guide` (assets-pixelnight). No DOM, no globals.
//   doorCell(v, side, portal) -> {x, y} | null: the cell valued `portal` on
//     that border of v.maze (N top row, S bottom, W left column, E right)
//   spotCell(v) -> {x, y} | null: my delivery's goal cell in this maze
//     (the mission plugin's View entry goals, by my hero v.me; owner
//     2026-12-06: the mission ends on that spot, not at the door)
//   guideCell(v, side, portal): the spot when I have one here, else the door
//   drawDoor(ctx, G, cell, simMs, CELL)  world space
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

export { doorCell, spotCell, guideCell, drawDoor };
