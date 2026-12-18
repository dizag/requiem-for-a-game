// src/app/loop.js — the app loop (B0 T14): one game session = one world,
// stepped either locally (solo, the old pac-io.js runSim) or from the Net
// port's onTick (the old pac-net.js runNet step). Every frame it builds one
// View (src/core/view.js) and hands it to the renderer and the HUD. It owns
// the world; the net adapter never touches it.
//
// Ported from the old page:
//  * pac-loop.js: real time -> whole 50 ms ticks (accumulator, a frame's dt
//    capped at 250 ms), rAF + a 40 ms watchdog when rAF stalls > 600 ms,
//    the death timer (my hero dead in play: the banner, and on a net seat
//    the exit after 8 s), the conquest win (the menu 2.5 s after it) and
//    the end of a round (state over/win -> the menu);
//  * pac-io.js: tapTurn's double tap on the SIM clock (two taps of one side
//    within 350 ms = code 3), the solo code queue (one code per tick, at
//    most 8, a double tap replaces it), runSim;
//  * bombs Task 6: the use intent (Space / two thumbs; was drop) = code 4,
//    which replaces the solo queue and ends a double tap; artifacts Task 3:
//    the next intent (E) = code 5, in play only, queued like a turn;
//  * pac-net.js: the welcome starts the world (netInit), a bundle is
//    replayed before the first pump, the per-tick order stage -> cmds ->
//    stepTick, the next conquest attempt started locally (netStartAttempt),
//    no ticks while a conquest world waits in "ready";
//  * siege Task 8 (net §6.5): the world's results (w.out, e.g. the conquest
//    win) go to the relay as O after every step, and the win once more
//    after a bundle replayed it while the relay has not said owned (the old
//    {t:"conquered"} is gone); net §6.2: a carry request of the commander's
//    command (onCarry) is stamped with sendCmdAs;
//  * the camera turns behind the hero AS DRAWN and eases there (draw/camera.js,
//    in the app; the core stays without time).
//
// Injected (hexagonal): core, net (or null), render, hud, inputs, makeWorld,
// replay (the net adapter's replayBundle), now (wall clock), hooks.
//
// The parts live next to this file (split by job; this file keeps the
// exports): loop-rules (numbers, otherWin, ownerFell, exitPick),
// loop-input (intents, solo), loop-net (net tick, snaps),
// loop-open (open, runNet), loop-frame (one frame), loop-clock (rAF),
// loop-win (my conquest win becomes the owned maze, no button),
// loop-draw (the world's control points -> the drawn actors and camera,
// through the Track port; the junction the player saw, for the turn codes).
// They share one context L; its S holds the loop's state.
import { stepFollow, clampFollow } from "./follow.js";
import { otherWin, ownerFell, exitPick } from "./loop-rules.js";
import { installInput } from "./loop-input.js";
import { installNet } from "./loop-net.js";
import { installOpen } from "./loop-open.js";
import { installFrame } from "./loop-frame.js";
import { installClock } from "./loop-clock.js";
import { installWin } from "./loop-win.js";
import { installDraw } from "./loop-draw.js";
import { installPump } from "./loop-pump.js";

export { otherWin, ownerFell, exitPick };

// here, not in loop-rules.js: relay-siege.test.mjs reads it from this file
const DEATH_EXIT_MS = 8000;       // pac-loop.js: net seat leaves 8 s after death

/**
 * @param {Object} o
 * @param {Object} o.core            src/core/index.js
 * @param {Object|null} o.net        a Net (src/ports/net.js) or null = solo
 * @param {Object} o.render          a Renderer (src/ports/render.js)
 * @param {Object} o.hud             a Hud (src/ports/hud.js)
 * @param {Array<Object>} [o.inputs] Inputs (src/ports/input.js)
 * @param {number} [o.seed]          solo world seed
 * @param {{code:string, opts:Object}} [o.room]  net: what to open
 * @param {function(number, number, Object): Object} [o.makeWorld]
 *        (seed, nHeroes, {...worldOpts, plugins?, owned?}) -> world
 * @param {function(Object, Object): {ok:boolean, why?:string}} [o.replay]
 * @param {function(): number} [o.now]   wall clock ms (death/win timers)
 * @param {{every:Function, now:Function}} [o.pump]  the net's own clock
 *        (loop-pump.js; default setInterval and performance.now)
 * @param {{onEnd?:Function, onExit?:Function, onDead?:Function,
 *          owned?:Function, hidden?:Function, away?:Function,
 *          frame?:Function, onConquered?:Function}} [o.hooks]
 *        onEnd: the round is over (once per end); onExit: a net seat's
 *        8 s after death; onDead(msg): the net died (once); away(): my
 *        hero is off the board at a portal (world-map Task 10: parked or
 *        on the way out), not a death: no exit timer, no death text,
 *        render.frame gets {away: true}; frame(): once per drawn frame,
 *        after the step and before the death checks (the portal
 *        controller's readout); onConquered(): my seat conquered the
 *        maze (once per loop; play goes on, loop-win.js)
 */
export function createLoop(o){
  const core = o.core, net = o.net || null, render = o.render, hud = o.hud;
  const inputs = o.inputs || [];
  const hooks = o.hooks || {};
  const now = o.now || (() => Date.now());
  const room = o.room || { code: "", opts: {} };
  // solo: the requested world options; net: the room's (roomRules)
  const rules = (room.opts && room.opts.worldOpts) || {};
  const makeWorld = o.makeWorld || ((seed, n, r) => core.createWorld({
    ...(r || {}),
    seed: seed >>> 0,
    ...(n > 1 ? { nHeroes: n } : {}),
  }));

  const S = {
    world: makeWorld(net ? 0 : (o.seed >>> 0), 1, net ? {} : rules),
    seat: 0,
    follow: 0,                  // a watcher's hero (follow.js)
    opened: !net,               // net: the welcome / bundle arrived
    acc: 0, pending: [], wantQ: [], cmdQ: [],
    tapT: -9e9, tapDir: 0,
    netQ: [], netWant: null, netUntil: -1,   // net-steer.js: queued intents, want after the stamped codes, last stamped tick
    lastView: null,
    camA: 0, deathAt: 0, exited: false, cqWinAt: 0, endFired: false, deadFired: false,
    running: false, rafId: 0, dogId: 0,
    // B0 T16: the owned maze. cmdHold = the last tick a command of mine was
    // stamped for (the net keeps pumping a won world until it runs);
    // restored = what the welcome's snap gave back; snapsSent / lastSnap =
    // the steward snaps sent to the relay (Task 9); snapSoon = send one at the
    // next tick (a snap from the welcome that did not fit)
    cmdHold: -1, restoredInfo: null, snapsSent: 0, lastSnap: null, snapSoon: false,
  };
  const L = { S, core, net, render, hud, inputs, hooks, now, room, rules, makeWorld, o, DEATH_EXIT_MS };

  const steps = () => S.world.state === "play" || (!!S.world.cq && S.world.state === "cool");
  const playing = () => S.world.state === "play";
  const netSeat = () => !!net && S.opened && S.seat >= 0 && !net.status().watch;
  const netDead = () => !!net && net.status().dead;
  // review m6: my hero is due back by its BACK (net status reviving), not dead
  const reviving = () => !!net && !!net.status().reviving;
  // no hero of my own (a WATCH, the admin's watch): the turn buttons and E
  // pick the player I follow (follow.js)
  const watching = () => !!S.world && !S.world.heroes[S.seat];
  const look = (s) => { S.follow = stepFollow(S.world.heroes, clampFollow(S.world.heroes, S.follow), s); };
  Object.assign(L, { steps, playing, netSeat, netDead, reviving, watching, look });
  installDraw(L); installInput(L); installNet(L); installOpen(L); installWin(L); installFrame(L); installPump(L); installClock(L);

  return { start: L.start, stop: L.stop, frame: L.frame, live: L.live, world: () => S.world, seat: () => S.seat,
           opened: () => S.opened, tap: L.tap, step: L.step, cmd: L.cmd, begin: L.begin, cam: () => S.camA,
           view: () => S.lastView, deathNow: L.deathNow, deadMs: L.deadMs, selfDeath: L.selfDeath, acc: () => S.acc,
           saveOwned: L.saveOwned, restored: () => S.restoredInfo,
           snaps: () => ({ sent: S.snapsSent, last: S.lastSnap }) };
}
