// src/app/loop-pump.js — the net's own clock (owner 2026-12-18: on a slow
// machine the drawing is heavy, and the net was pumped only once per drawn
// frame, so a long frame held the ticks, the sends and the late turns). The
// net poll and advance (loop-open.js runNet) now run on a timer of their own,
// every PUMP.everyMs; the drawing stays on requestAnimationFrame and draws
// whatever tick the world has reached. runNet keeps its own rules: a hidden
// tab, a dead net or a world that does not step pumps nothing. Only with
// frames on (a page): a test that calls frame() by hand keeps the old way,
// runNet per frame (pumping() is false).
//   installPump(L) -> L.pumpStart(), L.pumpStop(), L.pumping()
//   o.pump: {every(f, ms) -> stop, now() -> ms} (tests; the page: setInterval, performance.now)
import { PUMP } from "../config/pump.js";

const pageTimer = {
  every(f, ms){ const id = setInterval(f, ms); return () => clearInterval(id); },
  now: () => performance.now(),
};

// L: createLoop's context (S = its state); adds this part's functions to L
export function installPump(L){
  const { net, o } = L;
  const timer = o.pump || pageTimer;
  let stop = null, last = 0;

  function tick(){
    const t = timer.now();
    const ms = Math.min(PUMP.maxMs, Math.max(0, t - last));
    last = t;
    try { L.runNet(ms); } catch (e){ console.error("pump: " + (e && e.message)); }
  }

  function pumpStart(){
    if (!net || stop) return;
    last = timer.now();
    stop = timer.every(tick, PUMP.everyMs);
  }
  function pumpStop(){ if (stop) stop(); stop = null; }
  const pumping = () => stop !== null;
  Object.assign(L, { pumpStart, pumpStop, pumping });
}
