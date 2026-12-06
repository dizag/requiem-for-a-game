// goal.js — owner 2026-12-06: a delivery ends on one cell of the
// destination maze, not at its door. The relay picks the cell and stamps
// carry{seat, on: 1, gx, gy} in the destination room (mission-carry.cjs);
// the mission layer's goal {[heroId]: cellKey} holds it.
//   goalCheck (timers world.tick, state goalClock = hasGoal) at the start
// of each play tick: a live hero standing in its goal cell reports
// {k:"atGoal", seat} once and its goal clears (the relay pays then).
//   A carry without gx/gy, a carry 0 and a carrier's death drop clear it.
//   goalArgsOk(w, c): the carry command names no goal, or a whole cell of
// the maze (both gx and gy).
//   goalsView(w) -> [{id, x, y}] in hero order: the page lights its own.
//   goalSnap(s) -> {} or {goal}: no goal, no key — an old snapshot and its
// hash stay as they were.
// Pure: no DOM, no Math.random, no time.
import { cellOf, keyOf, keyXY } from "../../core/machine/util.js";
import { inMap } from "./parcels.js";

const st = w => (w.layerState && w.layerState.mission) || null;
const report = (w, r) => { (w.reports ?? []).push(r); };
const isInt = Number.isInteger;
const CARRIES = 1;

const namesGoal = c => c.gx !== undefined || c.gy !== undefined;
const goalArgsOk = (w, c) => !namesGoal(c) || (isInt(c.gx) && isInt(c.gy) && inMap(w, c.gx, c.gy));

// by "this carry sets a goal" (on 1 and a cell named)
const SET_GOAL = {
  true:  (s, h, c) => { s.goal[h.id] = keyOf(c.gx, c.gy); },
  false: (s, h) => { delete s.goal[h.id]; },
};
const setGoal = (w, h, c) => SET_GOAL[c.on === CARRIES && namesGoal(c)](st(w), h, c);
const clearGoal = (w, h) => { delete st(w).goal[h.id]; };

const goalOf = (s, h) => s.goal[h.id];
const standsOn = (h, k) => { const c = cellOf(h); return h.alive && keyOf(c.x, c.y) === k; };
// by "the hero stands in its goal cell"
const AT_GOAL = {
  true:  (w, s, h) => { delete s.goal[h.id]; report(w, { k: "atGoal", seat: h.id }); },
  false: () => undefined,
};
function goalCheck(acc, { world: w }){
  const s = st(w);
  for (const h of w.heroes)
    if (goalOf(s, h) !== undefined) AT_GOAL[standsOn(h, goalOf(s, h))](w, s, h);
  return acc;
}

const goalChecks = {
  hasGoal: w => st(w) !== null && Object.keys(st(w).goal).length > 0,
};

const goalsView = w => (w.heroes || []).filter(h => goalOf(st(w), h) !== undefined)
  .map(h => { const [x, y] = keyXY(goalOf(st(w), h)); return { id: h.id, x, y }; });

const sorted = o => Object.fromEntries(Object.keys(o).sort((a, b) => a - b).map(k => [k, o[k]]));
// by "any hero has a goal"
const SNAP = {
  true:  s => ({ goal: sorted(s.goal) }),
  false: () => ({}),
};
const goalSnap = s => SNAP[Object.keys(s.goal).length > 0](s);

export { goalArgsOk, setGoal, clearGoal, goalCheck, goalChecks, goalsView, goalSnap };
