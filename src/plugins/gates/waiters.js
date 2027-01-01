// plugins/gates/waiters.js — who waits in a portal: it joins the line, is
// held in the portal's cell, and is let go. Writes heroes and ghosts.
/* A held hero stands with rest > 0: no move, no turn, nothing touches it
   (util.js shieldOn), its spawn shield starts when it is let go. A held
   guard is `eaten` with rest left; the core's own revival frees it. */
import { TICK_MS } from "../../core/units.js";
import { keyOf, keyXY, cellKey } from "../../core/machine/util.js";
import { rotateCamTo } from "../../core/machine/lifecycle.js";
import { centreKey, wayOut } from "./way-out.js";
import { st } from "./layer.js";

const HELD = 1;                       // a held hero's rest (only > 0 counts)
const REST_MIN = 2 * TICK_MS;         // a held guard's rest never runs out

const put = (w, o, key) => { const [x, y] = keyXY(key); o.x = x * w.SCALE; o.y = y * w.SCALE; };
const addTo = (ids, id) => [...ids, id].sort((a, b) => a - b);

const holdShip = (h) => { h.moving = false; h.rest = HELD; };
const holdGuard = (g) => { g.eaten = true; g.moving = true; g.rest = Math.max(g.rest, REST_MIN); };
// stopped: the core starts it again. Out of the centre portal it goes straight
// ahead: what was pressed inside is forgotten (owner 2027-01-01)
function freeShip(h, w, e){
  h.rest = 0;
  if (e.gate === centreKey(w)) h.want = h.h;
}
const freeGuard = (g) => { g.rest = 0; };     // the core revives it this tick

const bodyOf = (w, e) => (e.ship ? w.heroes : w.ghosts)[e.id];
const hold = (w, e) => (e.ship ? holdShip : holdGuard)(bodyOf(w, e));
const free = (w, e) => (e.ship ? freeShip : freeGuard)(bodyOf(w, e), w, e);

const leaveLine = (s, ship, id) => { s.line = s.line.filter((e) => e.ship !== ship || e.id !== id); };
function join(w, ship, id, gate){
  const s = st(w), e = { ship, id, gate, wait: 0 };
  leaveLine(s, ship, id);
  s.line.push(e);
  hold(w, e);
}

// a hero that came alive: on the centre portal's cell it waits there; any
// other place (back after a lost connection) is its own
function meetShip(w, h){
  const s = st(w), gate = centreKey(w);
  s.ships = addTo(s.ships, h.id);
  if (cellKey(h) !== gate) return;
  const d = wayOut(w, "hero", gate);
  put(w, h, gate); rotateCamTo(h, d); h.want = d;
  join(w, true, h.id, gate);
}
// a hero off the scene for good (one parked at an edge portal is not)
function loseShip(w, h){
  const s = st(w);
  s.ships = s.ships.filter((id) => id !== h.id);
  leaveLine(s, true, h.id);
  h.rest = 0;
}
// a guard just born or just eaten: to the centre portal
function takeGuard(w, i){
  const g = w.ghosts[i], gate = centreKey(w);
  put(w, g, gate); g.h = wayOut(w, "ghost", gate);
  join(w, false, i, gate);
}

const isGone = (w, h) => !h.alive && !w.parked?.(h.id);

// who came and who went since the last tick
function meetAll(w){
  const s = st(w);
  for (const h of w.heroes){
    const met = s.ships.includes(h.id);
    if (h.alive && !met) meetShip(w, h);
    if (met && isGone(w, h)) loseShip(w, h);
  }
  w.ghosts.forEach((g, i) => {
    const met = s.guards.includes(i), waits = s.line.some((e) => !e.ship && e.id === i);
    if (!met) s.guards = addTo(s.guards, i);
    if (!met || (g.eaten && !waits)) takeGuard(w, i);
    if (met && waits && !g.eaten) leaveLine(s, false, i);
  });
}

// a hero that came from a neighbour maze waits in that edge portal; it
// already stands in front of it (the plugin portals)
function arrive(w, seat, x, y){
  const s = st(w);
  if (!s.ships.includes(seat)) s.ships = addTo(s.ships, seat);
  join(w, true, seat, keyOf(x, y));
}

// ticks until a waiter may come out at all
const leftOf = (w, e) => (e.ship ? 0 : Math.max(0, Math.ceil(w.ghosts[e.id].rest / TICK_MS) - 1));

export { meetAll, arrive, hold, free, leaveLine, leftOf };
