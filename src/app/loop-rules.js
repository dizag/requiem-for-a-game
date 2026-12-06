// src/app/loop-rules.js — the loop's numbers and its small pure rules (whose
// win, the owner fell, DEFEND / EXIT picks, the camera ease).
import { INTENT } from "../core/units.js";
import { winnerSeat } from "../core/machine/util.js";

export const TICK = 50;
export const USE = INTENT.indexOf("use");     // bombs Ruling 16: intent code 4 on the wire
export const NEXT = INTENT.indexOf("next");   // artifacts Task 3: intent code 5
export const DBL_MS = 350;               // pac-io.js: double tap window (sim ms)
export const WIN_MENU_MS = 2500;         // pac-loop.js: conquest win -> menu
export const SNAP_TICKS = 600;           // Task 9 (net §6.6): the steward's snapshot period
export const SNAP_MAX = 65536;            // snap data: at most 64 KiB of JSON
export const SMOOTH_MAX_STEP = 1;        // smooth.js: a tick's move longer than this (cells) is drawn at once

/**
 * Siege Task 19: someone else's win. An attacker that came into a won maze
 * before its owner pressed COMMAND gets the conquest world in its win
 * state (the room already has SIEGE_SEATS seats). That win is the owner's,
 * not this seat's end: no end menu, no conquered report; the round goes on
 * once the owner's own turns it into the owned maze.
 */
export function otherWin(w, seat){
  return !!w.cq && w.state === "win" && seat >= 0 && w.nHeroes > 1 && seat !== w.ownerSeat;
}
/** Owner 2026-12-06: my own conquest win — this seat finished the maze and
 *  it still stands on its win state. The loop turns it into the owned maze
 *  itself (loop-win.js), no button. */
export function myWin(w, seat){
  return !!w.cq && w.mode === "conquest" && w.state === "win" && !!w.conquered &&
    seat >= 0 && seat === winnerSeat(w);
}
/** Siege Task 19 (spec §2.2): the owner's hero fell in its owned maze -> commander mode */
export function ownerFell(w, seat){
  const h = seat >= 0 ? w.heroes[seat] : null;
  return w.mode === "owned" && seat === w.ownerSeat && !!h && !h.alive;
}

/** Siege Task 21: DEFEND on an alert — my MY MAZE code opens MY MAZE;
 *  another owned maze is joined as a conquest room (its welcome says
 *  conquest; a classic join dies on DIFFERENT RULES). */
export function defendPick(code, homeCode){
  return code === homeCode ? { kind: "maze" } : { kind: "join", code, mode: "conquest" };
}
/** Siege Task 19: EXIT — the owner eaten in its maze (a net room with a
 *  code) goes on as the commander outside: a watcher of that code; null =
 *  back to the list. */
export function exitPick(net, w, seat, code){
  return net && w && code && ownerFell(w, seat) ? { kind: "watch", code, mode: "conquest" } : null;
}

/** pac-render.js camera: ease camA toward target, snapping when close. */
export function easeCam(camA, target, dt){
  if (Math.abs(target - camA) < 0.003) return target;
  return camA + (target - camA) * (1 - Math.exp(-(dt || 16) / 105));
}
