// probe.js — the copy probe (state machine Task 7): what would a touch of
// a and b do, without doing it.
//
// probeInteraction(machine, a, b, world, ctx) -> leaf: the collide row of
//   the interaction layer for the pair (keys from ctx, as machine.fire) runs
//   on copies of ctx.subj {a, b} and on the caller's scratch ctx.out, so no
//   subject and nothing in the world changes (eatGhost's score lands on the
//   copy; killHero and eatGhost only queue into the scratch out). No draw.
// scratchOut(): a fresh collector {victims, repelled, cool, block} for it.
// walls(out): the verdict the movement layer acts on: the probed touches
//   make a wall when a row blocked and nobody died (a pair where one eats
//   the other is no wall: killCheck kills instead).
"use strict";

const COLLIDE = "collide";

export const scratchOut = () => ({ victims: [], repelled: [], cool: false, block: false });

export function probeInteraction(machine, a, b, world, ctx) {
  const subj = { a: { ...ctx.subj.a }, b: { ...ctx.subj.b } };
  return machine.fire(COLLIDE, a, b, world, { ...ctx, subj });
}

export const walls = (out) => out.block && out.victims.length === 0;
