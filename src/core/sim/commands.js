// src/core/sim/commands.js — the world's deterministic inputs besides
// movement: the plugins' commands (applyCmd), the seat events (applySys),
// the owned entry (w.enterOwned) and the owned clock reset (rebase, grow).
"use strict";
import { SEAT_KINDS } from "../machine/seats.js";

// c: {w, MACH, nHeroes}, spots: {freeSpots, newHero} -> {applyCmd,
// applySys, rebase, grow}; sets w.enterOwned
function installCommands(c, spots){
  const { w, MACH, nHeroes } = c;
  const { freeSpots, newHero } = spots;
  /* ---------- owned (B0 T9) -------------------------------------------
     Спечелен conquest-лабиринт става спокойно място. The lifecycle layer
     (state machine Task 13, machine/lifecycle.js): world.enterOwned is the
     shared part of the command own (core-cmds, w.enterOwned) and
     owned:true (world.owned: the won shape without a w.rnd() draw, then
     enterOwned): mode, play, no power, no fright, no templates, the dots
     full again (cq.start.dots), no spawn queue (Fix round 1, I1: the
     ghosts stay as many as at conquest), then onEnterOwned. cq stays:
     t0/coolUntil/attempt are in the hash. */
  w.enterOwned = () => { MACH.value("lifecycle", "world", "enterOwned", w, w); };
  /* applyCmd(seat, c) -> boolean: командите, вторият детерминистичен вход
     до движението. Приложението/релето ги подава в началото на тика, преди
     stepTick, по ред на мястото, после по ред на пристигане. Командите са
     на добавките (PB.cmds, мрежов протокол §6.2): c.k избира записа, check
     решава правата, apply пипа света — the lifecycle layer's seat.cmd
     (state machine Task 13): cmdAllowed applies it (true); no row =
     false and nothing changes, the same on every machine. */
  const applyCmd = (seat, c) => MACH.value("lifecycle", "seat", "cmd", w, { seat, cmd: c }) === true;
  /* applySys(seat, ev): a seat event (net protocol §6.1): the seat came
     in, went out, went away or came back. The net only says what happened;
     the machine's seats layer decides what it means (state machine Task 12,
     was the hooks onSeatIn/Out/Away/Back): a plugin's state that takes the
     event (siege), else the core's row seatFree: in/back put the hero on
     the scene, out/away take it off, moving=false either way: exactly the
     old stage write. A seat without a hero is a no-op; an unknown kind
     throws (the same on every machine). */
  function applySys(seat, ev){
    const k = ev && ev.k;
    if (!SEAT_KINDS.includes(k)) throw new Error("applySys: unknown kind " + k);
    const h = w.heroes[seat];
    if (!h) return;
    MACH.value("seats", "hero", k, w, { hero: h, seat, kind: k });
  }
  // часовникът на owned-лабиринта отначало (за снапа на релето, T11/T16).
  // Siege Task 12: a snap with fewer heroes than this world's seats (the
  // owner's 1-seat conquest room) grows to nHeroes here: each missing seat
  // gets its start spot, off the scene (alive false) until it comes in.
  // Page and relay both restore then rebase, so both grow the same way.
  function rebase(){
    if (w.mode !== "owned") throw new Error("rebase: only in owned");
    w.tick = 0; w.simMs = 0;
    w.cq.t0 = 0; w.cq.coolUntil = -1;
    grow();
  }
  // Siege Task 18 fix round 1: the growth half of rebase alone, in any
  // mode and with the clock kept — the relay turns the live 1-seat room of
  // a win into its SIEGE_SEATS room from the win snap (restore + grow);
  // the page only restores the grown data (the wake bundle's base).
  function grow(){
    if (w.heroes.length < nHeroes){
      const sp = freeSpots(nHeroes);
      for (let i = w.heroes.length; i < nHeroes; i++){
        const h = newHero(i, sp[i]);
        h.alive = false;
        w.heroes.push(h);
      }
    }
  }
  return { applyCmd, applySys, rebase, grow };
}

export { installCommands };
