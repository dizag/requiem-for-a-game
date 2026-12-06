// src/plugins/siege/siege-rules.js — the siege's rules over the world: the
// portals seams, who is in (siegeOn, entering, attackOn), the seat events
// (SEAT, seatChecks), a fall, the win and the end of a siege.
import { st } from "./siege-layer.js";

// the portals plugin's seams (world map Task 2, fix round 1, R2; Task 3,
// R1), set by that plugin's onCreate (absent without it: nobody is parked,
// nobody is in transit):
//   w.parked(seat)       a hero parked at a portal is off the board but not
//                        gone, so it is present for the siege's end;
//   w.portalsLeave(seat) the seat fell: no longer parked, no longer in
//                        transit (its truce over);
//   w.transit(seat)      the seat came in by paid transit.
const NOT_PARKED = Object.freeze({ parked: () => false, portalsLeave: () => undefined, transit: () => false });
const portalsSeam = (w, name) => (typeof w[name] === "function" ? w[name] : NOT_PARKED[name]);
const present = (w, h) => h.alive || portalsSeam(w, "parked")(h.id);

// true when someone other than the owner is in the owned maze (alive, or
// parked at a portal)
function siegeOn(w){
  return w.mode === "owned" && w.heroes.some(h => present(w, h) && h.id !== w.ownerSeat);
}

// the siege layer when this world is owned, else null
const owned = w => (w.mode === "owned" ? st(w) : null);

// the siege layer for a seat's "in" in owned, else null (the core's
// default then): an attacker always; the owner only with its re-enter
// marker (eaten or dead by deadMs; spec §2.2 "the eaten owner may come in
// again"). The relay's reference replay sends the owner "out" then "in" at
// tick 0 (net seat start); a never-eaten owner has no marker, so that pair
// stays the core's default and the owner stays where the snapshot has it.
const entering = (w, seat) => {
  const s = owned(w);
  return s && (seat !== w.ownerSeat || s.reenter[seat] === 1) ? s : null;
};

// an attack is on: some hero other than the owner is alive in the maze
// (spec §7.1, net §6.7 "При нападение"). Read once, when a seat goes away:
// that decides whether the away is the siege's (stays in, deadMs) or the
// core's default (off the scene), and the decision holds until back.
const attackOn = w => w.heroes.some((h, i) => i !== w.ownerSeat && h.alive);

// the owner back from the core's away (no attack then, no marker): the
// core's back puts it on again; any other back is the siege's
const ownerBackPlain = (w, seat) => {
  const s = owned(w);
  return !!s && seat === w.ownerSeat && s.away[seat] === -1 && s.reenter[seat] === 0;
};

// What each seat event does once a siege state took it (state machine Task
// 12, the old hooks' bodies after their guard, the writes in the same
// order); s is the siege layer, the event's state made sure it is there.
const SEAT = {
  in(w, s, seat){
    const h = w.heroes[seat], [x, y] = w.entrySpot(seat);
    // a new life: every per-life field as the core's newHero has it
    h.x = x * w.SCALE; h.y = y * w.SCALE; h.h = 0; h.want = 0;
    h.alive = true; h.moving = false; h.rest = 0; h.inWall = 0;
    h.pow = 0; h.deadTo = null; h.lastTurnDir = -1; h.camTarget = 0;
    h.hp = w.numbers.HERO_HP;
    s.reenter[seat] = 0;
    if (seat !== w.ownerSeat){ s.eaten[seat] = 0; s.on = 1; }
    s.shield[seat] = w.tick + w.numbers.SHIELD_TICKS;
    s.away[seat] = -1;
  },
  // a parked seat that goes out is gone: fall leaves the portals' state
  out(w, s, seat){ fall(w, s, seat); },
  away(w, s, seat){
    if (w.heroes[seat].alive && s.away[seat] === -1) s.away[seat] = w.tick;
  },
  back(w, s, seat){ s.away[seat] = -1; },
};

// The checks the seat states name (pure: they only read). The subject is
// the seats layer's {hero, seat, kind}:
//   seatEnters      the siege's "in": entering(w, seat);
//   attackOn        an attack is on (above);
//   ownerBackPlain  the owner back from the core's away (above).
const seatChecks = {
  seatEnters:     (w, o) => entering(w, o.seat) !== null,
  attackOn:       (w) => attackOn(w),
  ownerBackPlain: (w, o) => ownerBackPlain(w, o.seat),
};

// a hero's death in the siege (out, exit, eaten, away past deadMs): off the
// scene; an attacker loses its counter and its flags, the owner keeps its
// flags (it goes on as commander)
function fall(w, s, seat){
  const h = w.heroes[seat];
  h.alive = false; h.moving = false;
  s.away[seat] = -1;
  portalsSeam(w, "portalsLeave")(seat);
  if (seat === w.ownerSeat) return;
  s.eaten[seat] = 0;
  for (let i = 0; i < s.flags.length; i++) if (s.flags[i] === seat) s.flags[i] = -1;
}

// a foreign hero who has eaten enough and holds every flag takes the maze
// (spec §7.1 "Победа"): the first such seat by number
function win(w, s){
  for (let seat = 0; seat < w.heroes.length; seat++){
    const h = w.heroes[seat];
    if (!h.alive || seat === w.ownerSeat || s.eaten[seat] < s.need) continue;
    // a transit never takes the maze, not even by dots alone on a map with
    // no towers (world map Task 3, owner's ruling): the portals seam
    if (portalsSeam(w, "transit")(seat) === true) continue;
    // no towers and no dots to eat (siege.needPct 0): nothing to win by,
    // so the maze is not handed to whoever walks in
    if (s.flags.length === 0 && s.need === 0) continue;
    if (!s.flags.every(f => f === seat)) continue;
    takeOver(w, s, seat);
    return;
  }
}

// the seat takes the maze: the new owner starts with no orders (each
// template cleared through w.tplSet, so onTplSet drops that ghost's order
// too, ghost-orders); the relay hears {k:"owner"}
function takeOver(w, s, seat){
  w.ownerSeat = seat;
  for (let i = 0; i < w.tpl.length; i++) w.tplSet(i, null);
  s.eaten.fill(0);
  w.msg = "siege.mazeTaken"; w.msgArgs = null;
  w.out.push({ k: "owner", seat });
}

// owner's rule (2026-12-06): the owner dies while a foreign hero holds even
// one flag -> that hero takes the maze (the most flags; a tie: the lowest
// seat). A transit never takes it. Returns the seat or -1.
function heirOf(w, s){
  const count = new Map();
  for (const f of s.flags)
    if (f >= 0 && f !== w.ownerSeat && w.heroes[f] && portalsSeam(w, "transit")(f) !== true)
      count.set(f, (count.get(f) || 0) + 1);
  let best = -1;
  for (const [seat, n] of count)
    if (best < 0 || n > count.get(best) || (n === count.get(best) && seat < best)) best = seat;
  return best;
}
function ownerFell(w, s){
  const seat = heirOf(w, s);
  if (seat >= 0) takeOver(w, s, seat);
}

// the siege is over (spec §2.6.3, §7.1 "Край на нападението"): the maze
// goes back whole to its owner
function endSiege(w, s){
  w.dots = new Set(w.cq.start.dots);
  s.dotBack = [];
  s.towerBack.fill(-1);
  s.flags.fill(w.ownerSeat);
  s.on = 0;
}

export { portalsSeam, siegeOn, owned, SEAT, seatChecks, fall, win, ownerFell, endSiege };
