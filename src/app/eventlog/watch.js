// src/app/eventlog/watch.js — the events the maze itself shows, for the event
// log: it compares my loop's View with the one before and says what changed
// for me (my death, a flag taken or lost). Display only: a read of two Views.
//   say(key, args): the log's line (EventLog.say).
// view(v, info) once per frame; info.away: my hero is parked at a portal or
// due back (alive false, but no death). A View of another maze (other size,
// another seat, an older tick) starts the comparison anew.
const towersOf = (v) => (v.plugins && v.plugins.towers && v.plugins.towers.towers)
  || (v.siege && v.siege.towers) || [];
const held = (v) => towersOf(v).filter((tw) => tw.holder === v.me).length;
const sameGame = (a, b) => !!a && a.cols === b.cols && a.rows === b.rows && a.me === b.me
  && a.tick <= b.tick && a.mode === b.mode;
const watcher = (v) => Number.isInteger(v.watching) || !!(v.net && v.net.watch);

// each rule: (before, now, info) -> [key, args] or null
const RULES = [
  function died(a, b, info){
    const was = a.heroes[a.me], is = b.heroes[b.me];
    // in play before: a conquest death turns the maze to "cool" on the same tick
    const fell = a.state === "play" && !!was && was.alive && !!is && !is.alive;
    return fell && !info.away && !watcher(b) ? ["log.died", null] : null;
  },
  function flags(a, b){
    const k0 = held(a), k = held(b), n = towersOf(b).length;
    const key = { true: "log.flagTaken", false: "log.flagLost" }[k > k0];
    return k !== k0 && !watcher(b) ? [key, { k, n }] : null;
  },
];

export function createEventWatch(say){
  let last = null;
  return {
    view(v, info = {}){
      if (!v || !v.heroes) return;
      if (sameGame(last, v)) for (const rule of RULES){
        const line = rule(last, v, info);
        if (line) say(line[0], line[1]);
      }
      last = v;
    },
  };
}
