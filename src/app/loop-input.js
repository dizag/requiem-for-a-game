// src/app/loop-input.js — the loop's input side: the intents (turn, dir,
// use, next, cmd, start) with the double tap, the solo code queue and runSolo
// (pac-io.js), and the harness's tap / step / cmd / begin / deadMs.
import { createNetSteer } from "./net-steer.js";
import { TICK, USE, NEXT, DBL_MS, otherWin } from "./loop-rules.js";
import { nextsTo } from "./pick-slot.js";
import { dirCodes } from "./dir-codes.js";
import { seenCell } from "./seen-cell.js";
import { STEER } from "../config/steer.js";

// the turn codes on the wire (1 left, 2 right, 3 back); a new turn tap replaces them
const TURN_CODES = new Set([1, 2, 3]);

// L: createLoop's context (S = its state); adds this part's functions to L
export function installInput(L) {
  const { S, net, inputs, hooks, now } = L;
  // ---- intents ----
  function startOrNext(){
    if (net && !S.opened){ if (!L.netDead()) net.startNow(); return; }
    if (S.world.state === "ready" && (!net || (L.netSeat() && !L.netDead()))){
      S.world.start(); S.acc = 0; return;    // solo start / next conquest attempt
    }
    if (S.world.state !== "play" && !otherWin(S.world, S.seat) && hooks.onEnd) hooks.onEnd();
  }
  // net: every code goes through one queue, at most one per stamped tick
  // (the lockstep keeps one code of mine per tick; net-steer.js)
  // a side turn that really went out is told to the drawing (ports/steer.js SentTurn)
  const steer = net ? createNetSteer(S, net, { onSent: (sent) => { if (L.turnSent) L.turnSent(sent); } }) : null;
  /** the pressed compass direction d -> [cx, cy] the junction the press means, or null: where my
      hero is in the WORLD at the latest tick run here, with the input side's own windows
      (seen-cell.js, config/steer.js). The drawing is never asked: no lag of the graphics changes
      what a key does. Net only (pressDir): solo has no input delay, its codes stay as they were */
  function sawCell(d){
    const w = S.world, h = w.heroes[S.seat];
    if (!h) return null;
    return seenCell({ x: h.x, y: h.y, h: h.h }, d, (cx, cy) => w.canEnter("hero", cx, cy), STEER.earlyMc, STEER.lateMc);
  }
  // owner 2027-01-02: while a portal sends my ship straight ahead (plugins/gates
  // w.keepsAhead) a turn is dropped at the press: sent, it would land a few
  // ticks later, at the first crossing outside, and turn the ship there
  function keptAhead(){
    const w = S.world, h = w.heroes[S.seat];
    return !!h && !!w.keepsAhead?.(h, null);
  }
  // a net press to compass direction d: queued with the junction it means (none = null);
  // the code is worked out when it is sent (net-steer.js)
  const pressDir = (d) => steer.push({ d, seen: L.sawCell(d) });
  function turn(s){
    if (!L.playing()){ L.startOrNext(); return; }
    if (keptAhead()) return;
    const gap = S.world.simMs - S.tapT;
    const dbl = gap >= 0 && gap < DBL_MS && S.tapDir === s;
    S.tapT = S.world.simMs; S.tapDir = s;
    if (dbl){
      if (net){ steer.push({ code: 3 }); return; }
      S.pending = [3]; return;
    }
    // owner 2026-12-12: a slow second tap does not add to the first (two
    // lefts are not a turn back): the want goes one side of the heading NOW,
    // so only the last tap counts; a quick double tap still turns back
    const h = S.world.heroes[S.seat];
    if (!h) return;
    const d = (h.h + s + 4) % 4;
    if (net){ pressDir(d); return; }
    const kept = S.pending.filter((c) => !TURN_CODES.has(c));
    const codes = dirCodes({ h: h.h, want: h.want }, d);
    S.pending = [...kept, ...codes].slice(0, 8);
  }
  // s: solo only, another hero of this world (the dev visit's bot, seat 1)
  function dir(d, s){
    if (!L.playing() || !(d >= 0 && d < 4)) return;
    if (!(s >= 0) && keptAhead()) return;
    if (!net){ S.wantQ.push([s >= 0 ? s | 0 : S.seat, d | 0]); return; }
    // the net carries codes only: net-steer.js works them out when each is
    // sent, against the hero's heading then and the codes already stamped
    pressDir(d | 0);
  }
  // bombs Task 6 (Ruling 15): use outside play = start / next, like a
  // turn; in play the net sends code 4, solo it replaces the unconsumed
  // queue (the two-thumb tap's first turn is dropped with it). It also
  // ends a double tap: the next single tap is not code 3.
  function use(){
    if (!L.playing()){ L.startOrNext(); return; }
    S.tapT = -9e9; S.tapDir = 0;
    if (net){ steer.push({ code: USE }); return; }
    S.pending = [USE];
  }
  // artifacts Task 3: next (the next backpack slot) does nothing outside
  // play; in play the net sends code 5, solo it is queued like a turn
  function next(){
    if (!L.playing()) return;
    if (net){ steer.push({ code: NEXT }); return; }
    if (S.pending.length < 8) S.pending.push(NEXT);
  }
  // owner 2026-12-08: a backpack slot picked directly = that many next codes.
  // A key's pick ({k:"pick", i} with no from / n) counts from the last View.
  function pick(it){
    const a = S.lastView && S.lastView.plugins && S.lastView.plugins.artifacts;
    const from = it.from ?? (a ? a.sel : 0), n = it.n ?? (a ? a.pack.length : 0);
    for (let k = nextsTo(from, it.i, n); k > 0; k--) L.next();
  }
  const INTENTS = {
    turn: (it) => (L.watching() ? L.look(it.s < 0 ? -1 : 1) : L.turn(it.s < 0 ? -1 : 1)),
    dir: (it) => L.dir(it.d, it.seat),
    cmd: (it) => L.cmd(it.c),         // net: applied when its tick comes (onTick)
    start: () => L.startOrNext(),
    use: () => L.use(),
    next: () => (L.watching() ? L.look(1) : L.next()),
    pick: (it) => { if (!L.watching()) L.pick(it); },
  };
  function onIntent(it){
    // the result goes back to the input (the panel keeps an order until
    // its send is accepted; net: the stamped tick or false)
    if (it && Object.hasOwn(INTENTS, it.k)) return INTENTS[it.k](it);
  }
  for (const inp of inputs) inp.onIntent(L.onIntent);
  const poll = () => { for (const inp of inputs) if (inp.poll) inp.poll(S.world, S.seat); };

  // ---- solo (pac-io.js runSim) ----
  function runSolo(ms){
    // a command on a world that no longer steps (COMMAND -> own on the win
    // screen) is applied at once; own turns it back into play
    if (!L.steps() && S.cmdQ.length){
      for (const c of S.cmdQ) S.world.applyCmd(S.seat, c);
      S.cmdQ = [];
    }
    S.acc += ms;
    while (S.acc >= TICK && L.steps()){
      S.acc -= TICK;
      S.world.beginTick();          // solo: no relay hears the reports
      L.poll();
      const codes = [];
      for (const [s, d] of S.wantQ){
        const h = S.world.heroes[s];
        if (!h) continue;
        // another seat (the dev visit's bot): a turn back is code 3, as the
        // net's dir does it — the core turns back anywhere, a want only at a centre
        if (s !== S.seat && d === (h.h + 2) % 4) codes[s] = 3;
        else S.world.setWant(s, d);
      }
      for (const c of S.cmdQ) S.world.applyCmd(S.seat, c);
      S.wantQ = []; S.cmdQ = [];
      codes[S.seat] = S.pending.length ? S.pending.shift() : 0;
      S.world.stepTick(codes);
      L.ticked(S.acc);              // loop-draw.js: the control points of this tick
    }
    if (!L.steps()){ S.pending = []; S.wantQ = []; S.acc = 0; }
  }
  // ---- the test harness's hooks (src/harness/pac.js; the old pac-harness.js
  // reached the page globals instead) ----
  // tap: the old tapTurn(dir) with the raw dir (its double tap compares the
  // raw value); step: the old runSim(ms), solo only; cmd: a command intent
  // (net: the stamped tick or false); begin: the solo world.start()
  const tap = (d) => L.turn(d);
  function step(ms){ if (!net) L.runSolo(ms); return S.world.loopErr; }
  function cmd(c){
    if (!net){ S.cmdQ.push(c); return true; }
    const t = net.sendCmd(c);
    // a number = the stamped tick; true = a watcher's XC went out (net §6.2)
    if (typeof t === "number" && t > S.cmdHold) S.cmdHold = t;
    return t;
  }
  function begin(){ if (net) return false; S.world.start(); S.acc = 0; S.pending = []; return true; }
  // siege В4: ms since my own hero died (deathAt), null while alive or with
  // no seat — the leave tells the relay, whose cool counts from the death
  function deadMs(){ return S.seat >= 0 && S.deathAt ? Math.max(0, now() - S.deathAt) : null; }
  // owner 2026-11-29: my hero lies dead by a killer of its own (the core's
  // marker): the relay does not count that as a siege death
  const SELF_KILL = new Set(["by.ownBomb"]);
  function selfDeath(){
    const h = S.seat >= 0 ? S.world.heroes[S.seat] : null;
    return !!h && !h.alive && !!h.deadTo && SELF_KILL.has(h.deadTo.key);
  }
    // the net tick ran: free the next code; the reset on a new world
  const steerTick = (t) => { if (steer) steer.tick(t); };
  const steerReset = () => { if (steer) steer.reset(); };
  Object.assign(L, { steerTick, steerReset, sawCell, startOrNext, turn, dir, use, next, pick, onIntent, poll, runSolo, tap, step, cmd, begin, deadMs, selfDeath });
  for (const inp of inputs) inp.onIntent(L.onIntent);
}
