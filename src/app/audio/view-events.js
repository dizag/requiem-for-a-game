// src/app/audio/view-events.js — the change detector for the sound: it
// compares my loop's View with the one before (and the ghosts' events the
// frame carries) and says which game events happened for me. Display only:
// a read of two Views; the core knows nothing of it. Like the event log's
// watch, a View of another game (other size, seat or mode, an older tick)
// starts the comparison anew, so entering a maze makes no sound.
//   emit(name): an event name (cue-map.js's table); view(v, info) once per
//   frame; info.away: my hero is parked / due back (no death), info.orders:
//   ordersOf(world).
const sameGame = (a, b) => !!a && a.cols === b.cols && a.rows === b.rows && a.me === b.me
  && a.tick <= b.tick && a.mode === b.mode;
const watcher = (v) => Number.isInteger(v.watching) || !!(v.net && v.net.watch);
const mine = (v) => v.heroes[v.me];
const eatenOf = (v) => v.ghosts.filter((g) => g.eaten).length;
const scored = (a, b) => !!mine(a) && !!mine(b) && mine(b).score > mine(a).score;

// event name -> (before, now, info) -> true when it happened for me
const RULES = {
  pellet: (a, b) => Array.isArray(a.dots) && a.dots.length > b.dots.length && scored(a, b),
  power: (a, b) => !!mine(a) && !!mine(b) && mine(b).pow > mine(a).pow,
  ghostEaten: (a, b) => eatenOf(b) > eatenOf(a) && scored(a, b),
  died: (a, b, info) => a.state === "play" && !!mine(a) && mine(a).alive && !!mine(b) && !mine(b).alive
    && !info.away && !watcher(b),
  // a classic maze cleared (a conquest maze's win comes as the relay's "taken")
  cleared: (a, b) => b.mode === "classic" && a.state !== "win" && b.state === "win" && !watcher(b),
};

// the ghosts' events by kind -> the sound's event name
const ORDER_EVENT = Object.freeze({ ambush: "ambush", flee: "flee" });

const maxId = (list) => list.reduce((m, e) => Math.max(m, e.id), 0);

export function createViewEvents(emit){
  let last = null, seen = 0;
  return {
    view(v, info = {}){
      if (!v || !v.heroes) return;
      const orders = info.orders || [];
      if (sameGame(last, v)){
        for (const name of Object.keys(RULES)) if (RULES[name](last, v, info)) emit(name);
        for (const e of orders)
          if (e.id > seen && Object.hasOwn(ORDER_EVENT, e.kind)) emit(ORDER_EVENT[e.kind]);
      }
      seen = Math.max(sameGame(last, v) ? seen : 0, maxId(orders));
      last = v;
    },
  };
}
