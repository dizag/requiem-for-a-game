// gates — owner 2027-01-01: everyone comes out of a portal. Ships and
// guards appear at the map's centre portal (legend "C"), a ship from a
// neighbour maze at the edge portal ("@") it came through: the rings turn
// first, then they come out one by one.
/* Files: queue.js (one portal's queue, pure), layer.js (the state),
   waiters.js (who waits, held and let go), way-out.js (straight ahead out
   of the centre portal); here: the tick, the page's view
   and the seams.
   The seams: w.entryCell (the core's start and entry spots stand there),
   w.gateArrive(seat, x, y) (the plugin portals: a ship came from a
   neighbour), w.keepsAhead(h, seen) (the core's input: this ship takes no
   turn now). Numbers: config.json group gates; GATE_OPEN 0 or a map
   without the centre portal = no portals, as before the plugin.
   A ship near a portal also turns its rings, but only on the page: no state
   here (src/app/gates). Clocks are ticks that count down and stand still
   while no ship is alive. Pure: no DOM, no Math.random, no time. */
import { keyOf, keyXY, cellOf, shieldOn } from "../../core/machine/util.js";
import { st, gatesLayer, addGates } from "./layer.js";
import { REST, tickGate, bursts, isIdle } from "./queue.js";
import { meetAll, arrive, hold, free, leaveLine, leftOf } from "./waiters.js";
import { keepsAhead } from "./way-out.js";
import tables from "./tables.json" with { type: "json" };

const clocksOf = (n) => ({ open: n.GATE_OPEN, gap: n.GATE_GAP, hold: n.GATE_HOLD, maxWait: n.GATE_MAX_WAIT,
                           burst: n.GATE_BURST, shield: n.SPAWN_SHIELD });

// a ship that a guard coming out of `gate` could catch at once
function shipClose(w, gate){
  const [x, y] = keyXY(gate);
  return w.heroes.some((h) => {
    const c = cellOf(h);
    return h.alive && !shieldOn(w, h) && Math.abs(c.x - x) + Math.abs(c.y - y) <= w.numbers.GATE_CLEAR;
  });
}

const waitersAt = (w, s, gate) => s.line.filter((e) => e.gate === gate)
  .map((e) => ({ ...e, left: leftOf(w, e) }));

function runGate(w, s, gate, c){
  const { g, out } = tickGate(s.at[gate] || REST, waitersAt(w, s, gate), shipClose(w, gate), c);
  if (isIdle(g)) delete s.at[gate]; else s.at[gate] = g;
  if (!out) return;
  leaveLine(s, out.ship, out.id);
  free(w, out);
}

function runClocks(w, s){
  const c = clocksOf(w.numbers);
  const gates = new Set([...s.line.map((e) => e.gate), ...Object.keys(s.at).map(Number)]);
  for (const gate of [...gates].sort((a, b) => a - b)) runGate(w, s, gate, c);
  // a guard's wait runs once its rest is over and no ship waits before it
  const ships = new Set(s.line.filter((e) => e.ship).map((e) => e.gate));
  const waited = (e) => !e.ship && !ships.has(e.gate) && leftOf(w, e) === 0;
  s.line = s.line.map((e) => ({ ...e, wait: e.wait + (waited(e) ? 1 : 0) }));
}

const methods = {
  gatesTick(acc, { world: w }){
    const s = st(w);
    meetAll(w);
    if (w.heroes.some((h) => h.alive)) runClocks(w, s);
    for (const e of s.line) hold(w, e);
    return acc;
  },
};

// the map's portals with their state now, and who waits inside (the page
// does not draw them). Before the first tick nobody is met yet: all wait.
function viewData(w){
  const s = st(w);
  if (!s || !w.entryCell) return null;
  const c = clocksOf(w.numbers);
  const gate = ([x, y], centre) => {
    const key = keyOf(x, y), g = s.at[key] || REST;
    return { x, y, centre, on: g.on === 1, burst: bursts(g, waitersAt(w, s, key), c) };
  };
  return {
    gates: [gate(w.entryCell, true), ...w.gateCells.edges.map((p) => gate(p, false))],
    ships: w.heroes.filter((h) => h.alive && (h.rest > 0 || !s.ships.includes(h.id))).map((h) => h.id),
    guards: w.ghosts.flatMap((g, i) => (g.eaten || !s.guards.includes(i) ? [i] : [])),
  };
}

const hooks = {
  onCreate(w){
    if (st(w) && w.gateCells.centre && w.numbers.GATE_OPEN > 0){
      w.entryCell = w.gateCells.centre;
      w.gateArrive = (seat, x, y) => arrive(w, seat, x, y);
      w.keepsAhead = (h, seen) => keepsAhead(w, h, seen);
    }
  },
  // a conquest attempt again from the start: everyone is new
  onReset(w){
    const s = st(w);
    if (s) Object.assign(s, { ships: [], guards: [], line: [], at: {} });
  },
  upgradeSnap: addGates,
};

export default {
  id: "gates", version: 1,
  layers: [gatesLayer],
  kinds: [],
  templates: [],
  hooks,
  tables,
  methods,
  checks: { hasGates: (w) => st(w) !== null && !!w.entryCell },
  viewData,
};
