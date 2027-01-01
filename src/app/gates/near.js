// src/app/gates/near.js — which portals have a ship close by. A picture
// only: every page works it out for itself from the View, the core never
// reads it. On when a ship is within `near` cells of walking, off only when
// every ship is beyond `far` — so a ship on the border does not make it blink.
// An edge portal turns on from farther away than the centre one (owner
// 2027-01-01): ships fly into it at full speed.
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const WALL = 1;
const CENTRE = { near: "GATE_NEAR", far: "GATE_FAR" };
const EDGE = { near: "GATE_EDGE_NEAR", far: "GATE_EDGE_FAR" };

// how far a portal looks for a ship, in steps
const reachOf = (gate, lit, numbers) => numbers[(gate.centre ? CENTRE : EDGE)[lit ? "far" : "near"]];

const cellOf = (h) => ({ x: Math.round(h.x), y: Math.round(h.y) });

// the ships that count: flying, and not still inside a portal
export const flyingShips = (view) => {
  const inside = view.plugins?.gates?.ships ?? [];
  return view.heroes.filter((h) => h.alive && !h.done && !inside.includes(h.id)).map(cellOf);
};

// the walking distance from a portal to the nearest of the cells, looked for
// no further than `limit` steps; Infinity when none is that close
export function walkTo(view, from, cells, limit){
  const close = cells.filter((c) => Math.abs(c.x - from.x) + Math.abs(c.y - from.y) <= limit);
  if (!close.length) return Infinity;
  const key = (x, y) => y * view.cols + x;
  const wanted = new Set(close.map((c) => key(c.x, c.y)));
  const open = (x, y) => x >= 0 && y >= 0 && x < view.cols && y < view.rows && view.maze[key(x, y)] !== WALL;
  const seen = new Set([key(from.x, from.y)]);
  let edge = [from];
  for (let d = 0; d <= limit && edge.length; d++){
    if (edge.some((c) => wanted.has(key(c.x, c.y)))) return d;
    const next = [];
    for (const c of edge) for (const [dx, dy] of STEPS){
      const x = c.x + dx, y = c.y + dy, k = key(x, y);
      if (seen.has(k) || !open(x, y)) continue;
      seen.add(k);
      next.push({ x, y });
    }
    edge = next;
  }
  return Infinity;
}

// -> step(view, {GATE_NEAR, GATE_FAR, GATE_EDGE_NEAR, GATE_EDGE_FAR}) -> a boolean per portal, in the View's order
export function createGateSight(){
  const lit = new Set();   // the portals that are on, by place
  return {
    step(view, numbers){
      const gates = view.plugins?.gates?.gates ?? [];
      const ships = gates.length ? flyingShips(view) : [];
      const places = gates.map((g) => g.x + "," + g.y);
      for (const p of lit) if (!places.includes(p)) lit.delete(p);   // another maze
      return gates.map((g, i) => {
        const on = walkTo(view, g, ships, reachOf(g, lit.has(places[i]), numbers)) < Infinity;
        lit[on ? "add" : "delete"](places[i]);
        return on;
      });
    },
  };
}
