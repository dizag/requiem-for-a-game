// src/app/loop-win.js — owner 2026-12-06: a conquest win does not wait for
// a button. Once my seat's win stands (loop-rules myWin), the loop sends the
// command own itself, on the same command path COMMAND used (net: a stamped
// X every peer runs at its tick; solo: the local queue), so the maze turns
// into its owned shape and play goes on. hooks.onConquered() fires once per
// loop (the page's fading line). A send the net refuses (no lock yet, the
// window) is tried again on the next frame; a world replaced by a bundle
// (the relay's swap to the sieged room replays the win) is claimed anew.
import { myWin } from "./loop-rules.js";

const NOT_SENT = -1;
// what L.cmd answered -> the tick to wait past before another try
const HOLD = {
  number: (tick) => tick,                         // net: the stamped tick
  boolean: (ok) => (ok ? Infinity : NOT_SENT),    // solo: queued, runs next frame
};
const holdOf = (r) => (Object.hasOwn(HOLD, typeof r) ? HOLD[typeof r](r) : NOT_SENT);

// L: createLoop's context (S = its state); adds this part's functions to L
export function installWin(L) {
  const { S, net, hooks } = L;
  const own = { world: null, hold: NOT_SENT, said: false };
  const canSend = () => !net || (L.netSeat() && !L.netDead());
  function claimWin(){
    const w = S.world;
    if (!S.opened || !myWin(w, S.seat) || !canSend()) return false;
    if (own.world !== w){ own.world = w; own.hold = NOT_SENT; }
    if (!own.said){ own.said = true; if (hooks.onConquered) hooks.onConquered(); }
    if (w.tick <= own.hold) return false;
    own.hold = holdOf(L.cmd({ k: "own" }));
    return own.hold !== NOT_SENT;
  }
  Object.assign(L, { claimWin });
}
