// src/core/sim/walls.js — the movement layer's walls: whether a step of
// a hero or a ghost is blocked by a near body (the copy probe, no draw),
// and the movement row's answer (hitWall). Also each mover's maze view.
"use strict";
import { probeInteraction, scratchOut, walls } from "../machine/probe.js";
import { cellOf } from "../machine/util.js";

// c: {w, MACH, KILL2}, keys: installKeys's -> {hitWall, HERO_MAZE,
// GHOST_MAZE}; sets w.blocksGhost
function installWalls(c, keys){
  const { w, MACH, KILL2 } = c;
  const { heroKeys, ghostKeys } = keys;
  /* ---------- the movement layer (state machine Task 7) ---------------
     A step is blocked when the interaction layer makes a near pair a wall:
     the copy probe (machine/probe.js) runs the pair's collide rows on
     copies and a scratch collector, so nothing in the world changes and
     there is no w.rnd() draw; walls(out) = a row blocked and nobody died
     (killHero "b": one eats the other, killCheck decides). Hero x hero is
     probed both ways (no priority by index, symmetric when both move).
     What a blocked body does is the movement layer's answer
     (src/config/layers/movement.json, movement[state][kind][onBlock]):
     today a hero stops, a ghost turns back (the reverse heading, no draw).
     Near = a body the step brings within KILL2 and closer (an alive
     other hero or a ghost; stepsInto: a pair already
     that close can still part). */
  const probe = (b, keys, out) => probeInteraction(MACH, "hero", b, w, { ...keys, out });
  function heroesBlock(m, o){
    const out = scratchOut();
    probe("hero", heroKeys(m, o), out);
    probe("hero", heroKeys(o, m), out);
    return walls(out);
  }
  function ghostBlocks(h, g){
    const out = scratchOut();
    probe("ghost", ghostKeys(h, g), out);
    return walls(out);
  }
  // a step of m to (x1, y1) that ends within KILL2 of o and closer than m
  // is now (so a pair already that close can still part)
  function stepsInto(m, x1, y1, o){
    const nx = x1 - o.x, ny = y1 - o.y, n2 = nx * nx + ny * ny;
    if (n2 >= KILL2) return false;
    const px = m.x - o.x, py = m.y - o.y;
    return n2 < px * px + py * py;
  }
  // live test 2026-12-06: a ghost on a cell with one way out for a ghost
  // (the cell before a portal: a ghost never steps on one) is cornered.
  // Its one way out is where the hero comes from, so the two stood for
  // good; a cornered ghost is no wall to a hero (the hero walks through)
  const openGhost = w.openFor.ghost;
  function cornered(g){
    const c = cellOf(g);
    let ways = 0;
    for (const [dx, dy] of w.DIRS) if (openGhost(c.x + dx, c.y + dy)) ways++;
    return ways <= 1;
  }
  function heroWall(m, x1, y1){
    // owner 2026-11-28: "да се появим блокирани един в/у друг" — two
    // heroes already that close (a late taker at a start spot another
    // stands on) were walls to each other for good; like a ghost, a step
    // that does not bring them closer is free, so they can part
    for (const o of w.heroes){
      if (o === m || !o.alive) continue;
      if (stepsInto(m, x1, y1, o) && heroesBlock(m, o)) return true;
    }
    for (const g of w.ghosts)
      if (stepsInto(m, x1, y1, g) && !cornered(g) && ghostBlocks(m, g)) return true;
    return false;
  }
  function ghostWall(g, x1, y1){
    for (const h of w.heroes)
      if (h.alive && stepsInto(g, x1, y1, h) && ghostBlocks(h, g)) return true;
    return false;
  }
  // the cell (x, y) holds an alive hero that blocks ghost g (the same probe
  // as ghostWall): the ghost's steering (machine/ghost-aim.js) takes it for
  // a wall, so a ghost goes around its own idle hero instead of turning back
  // and forth into it for ever (the owned freeze, 2026-11-18)
  w.blocksGhost = function(g, x, y){
    return w.heroes.some(h => {
      const c = cellOf(h);
      return h.alive && c.x === x && c.y === y && ghostBlocks(h, g);
    });
  };
  // blocked by kind, and the answer by verdict: the movement row, or none
  const WALL = { hero: heroWall, ghost: ghostWall };
  const ON_WALL = {
    true:  (kind, m) => MACH.value("movement", kind, "onBlock", w, m),
    false: () => undefined,
  };
  // hitWall (controllers/move.js) comes two ways: maze true, the maze wall
  // already stopped the body (no answer); maze false, the pre-step probe of
  // a step to (x, y), answered here
  const HIT_WALL = {
    true:  () => undefined,
    false: (kind, p) => ON_WALL[WALL[kind](p.m, p.x, p.y)](kind, p.m),
  };
  const hitWall = (kind) => (p) => HIT_WALL[p.maze === true](kind, p);
  // the maze each mover sees: its own actor's passage grid, w.openFor (the one
  // name of each grid: ghost-aim and the phase detector read it too)
  const HERO_MAZE = { open: w.openFor.hero, get trace(){ return w.trace; } };
  const GHOST_MAZE = { open: w.openFor.ghost, get trace(){ return w.trace; } };
  return { hitWall, HERO_MAZE, GHOST_MAZE };
}

export { installWalls };
