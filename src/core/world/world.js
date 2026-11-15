// world.js — the world of mazes (B0 Task 8): seams only, nothing playable.
// A game world holds several maze worlds (each a createWorld from sim.js,
// with its own layers, rules bundle and RNG chain) and the players' places:
//   createGameWorld({seed, mazes:[{mazeId, opts}]}) ->
//     {mazes: Map<mazeId, w>, players: Map<pid, {mazeId, seat}>,
//      place(pid, mazeId, seat), step(inputsByPid), mazeOf(pid)}
// Seeds: maze index 0 runs on `seed` as-is, so a one-maze game world is
// bit-identical to createWorld({seed, ...opts}); maze k>0 runs on
// fnv1a(seed + ":" + mazeId). opts.seed of a maze is ignored.
// step(inputsByPid) ticks, in maze order, only the mazes with at least one
// player; a maze's frame is [code by seat] (0 = no input), from
// inputsByPid[pid] (plain object or Map). An empty maze does not tick.
// Moving between mazes (the portal row enterPortal -> enterMaze) is not
// built in B0; place() is the only way a player changes maze.
// Pure: no Math.random, no time, no I/O.
import { createWorld } from "../sim.js";
import { fnv1a } from "../hash.js";

function createGameWorld(spec){
  spec = spec || {};
  if (spec.seed === undefined) throw new Error("createGameWorld: seed required");
  const list = spec.mazes || [];
  if (!list.length) throw new Error("createGameWorld: at least one maze");
  const mazes = new Map();
  list.forEach(({ mazeId, opts }, k) => {
    if (mazes.has(mazeId)) throw new Error("createGameWorld: maze twice: " + mazeId);
    const seed = k === 0 ? spec.seed : fnv1a(spec.seed + ":" + mazeId);
    mazes.set(mazeId, createWorld({ ...(opts || {}), seed }));
  });
  const players = new Map();

  function place(pid, mazeId, seat){
    const w = mazes.get(mazeId);
    if (!w) throw new Error("place: unknown maze " + mazeId);
    if (!Number.isInteger(seat) || seat < 0 || seat >= w.nHeroes)
      throw new Error("place: bad seat " + seat + " in " + mazeId);
    for (const [q, p] of players)
      if (q !== pid && p.mazeId === mazeId && p.seat === seat)
        throw new Error("place: seat " + seat + " in " + mazeId + " taken by " + q);
    players.set(pid, { mazeId, seat });
  }

  function step(inputsByPid){
    const get = inputsByPid instanceof Map ? pid => inputsByPid.get(pid)
      : pid => (inputsByPid ? inputsByPid[pid] : undefined);
    const frames = new Map();
    for (const [pid, p] of players){
      if (!frames.has(p.mazeId)) frames.set(p.mazeId, new Array(mazes.get(p.mazeId).nHeroes).fill(0));
      frames.get(p.mazeId)[p.seat] = get(pid) | 0;
    }
    for (const [mazeId, w] of mazes)
      if (frames.has(mazeId)) w.stepTick(frames.get(mazeId));
  }

  function mazeOf(pid){
    const p = players.get(pid);
    return p ? mazes.get(p.mazeId) : null;
  }

  return { mazes, players, place, step, mazeOf };
}

export { createGameWorld };
