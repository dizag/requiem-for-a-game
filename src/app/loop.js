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
//  * pac-render.js: the camera eases to the hero's camTarget with
//    exp(-dt/105) (here, in the app; the core stays without time).
//
// Injected (hexagonal): core, net (or null), render, hud, inputs, makeWorld,
// replay (the net adapter's replayBundle), now (wall clock), hooks.
import { buildView } from "../core/view.js";
import { stepFollow, clampFollow } from "./follow.js";
import { t } from "../lang/index.js";
import { SIEGE_SEATS } from "../plugins/siege/index.js";
import { INTENT } from "../core/units.js";

const TICK = 50;
const USE = INTENT.indexOf("use");     // bombs Ruling 16: intent code 4 on the wire
const NEXT = INTENT.indexOf("next");   // artifacts Task 3: intent code 5
const DBL_MS = 350;               // pac-io.js: double tap window (sim ms)
const DEATH_EXIT_MS = 8000;       // pac-loop.js: net seat leaves 8 s after death
const WIN_MENU_MS = 2500;         // pac-loop.js: conquest win -> menu
const SNAP_TICKS = 600;           // Task 9 (net §6.6): the steward's snapshot period
const SNAP_MAX = 65536;            // snap data: at most 64 KiB of JSON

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
 * @param {{onEnd?:Function, onExit?:Function, onDead?:Function,
 *          owned?:Function, hidden?:Function, away?:Function,
 *          frame?:Function}} [o.hooks]
 *        onEnd: the round is over (once per end); onExit: a net seat's
 *        8 s after death; onDead(msg): the net died (once); away(): my
 *        hero is off the board at a portal (world-map Task 10: parked or
 *        on the way out), not a death: no exit timer, no death text,
 *        render.frame gets {away: true}; frame(): once per drawn frame,
 *        after the step and before the death checks (the portal
 *        controller's readout)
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

  let world = makeWorld(net ? 0 : (o.seed >>> 0), 1, net ? {} : rules);
  let seat = 0;
  let follow = 0;                  // a watcher's hero (follow.js)
  let opened = !net;               // net: the welcome / bundle arrived
  let acc = 0, pending = [], wantQ = [], cmdQ = [];
  let tapT = -9e9, tapDir = 0;
  let lastView = null;
  let camA = 0, deathAt = 0, exited = false, cqWinAt = 0, endFired = false, deadFired = false;
  let running = false, rafId = 0, dogId = 0;
  // B0 T16: the owned maze. cmdHold = the last tick a command of mine was
  // stamped for (the net keeps pumping a won world until it runs);
  // restored = what the welcome's snap gave back; snapsSent / lastSnap =
  // the steward snaps sent to the relay (Task 9); snapSoon = send one at the
  // next tick (a snap from the welcome that did not fit)
  let cmdHold = -1, restoredInfo = null, snapsSent = 0, lastSnap = null, snapSoon = false;

  const steps = () => world.state === "play" || (!!world.cq && world.state === "cool");
  const playing = () => world.state === "play";
  const netSeat = () => !!net && opened && seat >= 0 && !net.status().watch;
  const netDead = () => !!net && net.status().dead;
  // no hero of my own (a WATCH, the admin's watch): the turn buttons and E
  // pick the player I follow (follow.js)
  const watching = () => !!world && !world.heroes[seat];
  const look = (s) => { follow = stepFollow(world.heroes, clampFollow(world.heroes, follow), s); };

  // ---- intents ----
  function startOrNext(){
    if (net && !opened){ if (!netDead()) net.startNow(); return; }
    if (world.state === "ready" && (!net || (netSeat() && !netDead()))){
      world.start(); acc = 0; return;    // solo start / next conquest attempt
    }
    if (world.state !== "play" && !otherWin(world, seat) && hooks.onEnd) hooks.onEnd();
  }
  function turn(s){
    if (!playing()){ startOrNext(); return; }
    const gap = world.simMs - tapT;
    const dbl = gap >= 0 && gap < DBL_MS && tapDir === s;
    tapT = world.simMs; tapDir = s;
    const code = dbl ? 3 : (s < 0 ? 1 : 2);
    if (net){ net.sendCode(code); return; }
    if (dbl) pending = [3];
    else if (pending.length < 8) pending.push(code);
  }
  // s: solo only, another hero of this world (the dev visit's bot, seat 1)
  function dir(d, s){
    if (!playing() || !(d >= 0 && d < 4)) return;
    if (!net){ wantQ.push([s >= 0 ? s | 0 : seat, d | 0]); return; }
    // the net carries codes only: turn relative to the queued direction
    const h = world.heroes[seat];
    if (!h) return;
    const rel = (d - h.want + 4) % 4;
    if (rel) net.sendCode(rel === 1 ? 2 : rel === 3 ? 1 : 3);
  }
  // bombs Task 6 (Ruling 15): use outside play = start / next, like a
  // turn; in play the net sends code 4, solo it replaces the unconsumed
  // queue (the two-thumb tap's first turn is dropped with it). It also
  // ends a double tap: the next single tap is not code 3.
  function use(){
    if (!playing()){ startOrNext(); return; }
    tapT = -9e9; tapDir = 0;
    if (net){ net.sendCode(USE); return; }
    pending = [USE];
  }
  // artifacts Task 3: next (the next backpack slot) does nothing outside
  // play; in play the net sends code 5, solo it is queued like a turn
  function next(){
    if (!playing()) return;
    if (net){ net.sendCode(NEXT); return; }
    if (pending.length < 8) pending.push(NEXT);
  }
  const INTENTS = {
    turn: (it) => (watching() ? look(it.s < 0 ? -1 : 1) : turn(it.s < 0 ? -1 : 1)),
    dir: (it) => dir(it.d, it.seat),
    cmd: (it) => cmd(it.c),         // net: applied when its tick comes (onTick)
    start: () => startOrNext(),
    use: () => use(),
    next: () => (watching() ? look(1) : next()),
  };
  function onIntent(it){
    if (it && Object.hasOwn(INTENTS, it.k)) INTENTS[it.k](it);
  }
  for (const inp of inputs) inp.onIntent(onIntent);
  const poll = () => { for (const inp of inputs) if (inp.poll) inp.poll(world, seat); };

  // ---- solo (pac-io.js runSim) ----
  function runSolo(ms){
    // a command on a world that no longer steps (COMMAND -> own on the win
    // screen) is applied at once; own turns it back into play
    if (!steps() && cmdQ.length){
      for (const c of cmdQ) world.applyCmd(seat, c);
      cmdQ = [];
    }
    acc += ms;
    while (acc >= TICK && steps()){
      acc -= TICK;
      world.beginTick();          // solo: no relay hears the reports
      poll();
      const codes = [];
      for (const [s, d] of wantQ){
        const h = world.heroes[s];
        if (!h) continue;
        // another seat (the dev visit's bot): a turn back is code 3, as the
        // net's dir does it — the core turns back anywhere, a want only at a centre
        if (s !== seat && d === (h.h + 2) % 4) codes[s] = 3;
        else world.setWant(s, d);
      }
      for (const c of cmdQ) world.applyCmd(seat, c);
      wantQ = []; cmdQ = [];
      codes[seat] = pending.length ? pending.shift() : 0;
      world.stepTick(codes);
    }
    if (!steps()){ pending = []; wantQ = []; acc = 0; }
  }

  // ---- net ----
  // a bundle (open / resume) that replayed the win: the relay may not have
  // the seat's O (it was lost with the old socket) — report it again until
  // the relay says owned; a repeat is answered, never counted twice
  // world-map Task 7 (R5): a win names the seat that finished it (the
  // portals layer's finisher); none known = the owner's win, as before
  const finisherOf = (w) => {
    const f = w.layerState && w.layerState.portals ? w.layerState.portals.finisher : -1;
    return Number.isInteger(f) && f >= 0 ? f : -1;
  };
  const withSeat = (w, e) => (e && e.k === "conquered" && finisherOf(w) >= 0
                              ? { ...e, seat: finisherOf(w) } : e);
  function reportWon(){
    const by = finisherOf(world) >= 0 ? finisherOf(world) : world.ownerSeat;
    if (net && world.cq && world.state === "win" && world.conquered && netSeat() &&
        seat === by && !net.status().owned)
      net.sendOutcome(world.tick - 1, withSeat(world, { k: "conquered" }), world.wireHash());
  }
  function onTick(tick, codes, cmds, stage, needHash){
    const w = world;
    // economy Task 5 (pre-flight F1): the reports cover the whole net tick,
    // its sys and cmds included — cleared here, before them
    w.beginTick();
    for (const [s, k] of stage) w.applySys(s, { k });
    for (const [s, c] of cmds) w.applyCmd(s, c);
    w.stepTick(codes);
    // net §6.5: every result of this tick, with the world's wireHash. O for
    // tick T leaves here, while T runs, before H for T and before the codes
    // for T + D + 1 — the relay counts a seat whose codes passed T + O_LAG
    // without O for T as a dissent (Task 8 fix round 2, I2)
    if (w.out.length){
      const oh = w.wireHash();
      for (const e of w.out) net.sendOutcome(tick, withSeat(w, e), oh);
    }
    // economy Task 5: each agreed report as {t:"K"} with the same tick and
    // wireHash; a report alone makes no snap (only w.out below)
    if (w.reports.length){
      const kh = w.wireHash();
      for (const e of w.reports) net.sendReport(tick, e, kh);
    }
    const h = needHash ? w.wireHash() : undefined;       // net §6.3
    // Task 9 (net §6.6): the steward snaps every SNAP_TICKS net ticks and at
    // the tick of every result (the relay checks it against the H / O of
    // another live seat for the same tick)
    if (isSteward() && ((tick + 1) % SNAP_TICKS === 0 || w.out.length || snapSoon)){
      snapSoon = false;
      sendSnap(tick);
    }
    return h;
  }
  const isSteward = () => netSeat() && net.status().steward === seat;
  // the world after net tick `tick` (= the world now) to the relay
  function sendSnap(tick){
    const w = world;
    const json = w.serialize();
    if (json.length > SNAP_MAX) return false;     // the relay's cap: it would refuse it
    const s = { tick: tick, h: w.wireHash() >>> 0, data: JSON.parse(json) };
    if (!net.sendSnap || !net.sendSnap(s)) return false;
    snapsSent++; lastSnap = { tick: s.tick, hash: s.h };
    return true;
  }
  // Task 9 (net §6.8: exit cmd -> snap -> leave; follow-up ruling): the
  // session closes. The last live seat's steward stamps its exit at tick t,
  // runs the world on (synchronously: every other seat is out, so each tick
  // is ready at once) until t has run, then snaps the world after t — the
  // snap holds the exit. Then the caller closes. No stamp, or t not reached:
  // no snap (one without the exit would bring the hero back alive). The
  // name stays (main.js, page-close.js).
  const EXIT_RUN_MAX = 64;          // ticks the close may run ahead at most
  function saveOwned(){
    if (!net || !opened || !isSteward() || net.status().stewardLive > 1) return false;
    const t = net.sendCmd({ k: "exit" });
    if (typeof t !== "number") return false;
    if (t > cmdHold) cmdHold = t;
    for (let i = 0; i < EXIT_RUN_MAX && net.status().exec <= t; i++)
      if (net.pump(1) < 1) break;
    if (net.status().exec !== t + 1 || netDead()) return false;
    return sendSnap(t);
  }
  // MY MAZE again: the welcome carries the relay's snap. Restore it, check
  // its wireHash against snap.hash, then rebase (the relay's catch-up does
  // restore + rebase too). A snap that does not fit -> a clean owned maze.
  // Siege Task 12: the owned world has SIEGE_SEATS seats (the relay's owned
  // room has N = SIEGE_SEATS too) and the ghost count of the conquest: the
  // relay puts it in worldOpts.ghosts; without it, the count of the 1-seat
  // conquest world of the same rules and seed (what the relay computes).
  function fromSnap(op){
    const r = ownedRules(op), snap = op.snap;
    let h = 0;
    try {
      const w = makeWorld(op.seed, SIEGE_SEATS, r);
      w.restore(snap.data);
      h = w.wireHash() >>> 0;
      if (h !== (snap.hash >>> 0)) throw new Error("hash " + h + " ≠ " + (snap.hash >>> 0));
      if (w.mode !== "owned") throw new Error("not owned");
      restoredInfo = { ok: true, hash: h, dots: w.dots.size, tpl0: JSON.stringify(w.tpl[0] ?? null),
                       tpl: JSON.stringify(w.tpl) };
      w.rebase();
      restoredInfo.tick = w.tick;
      return w;
    } catch (e){
      const w = makeWorld(op.seed, SIEGE_SEATS, { ...r, mode: "conquest", owned: true });
      w.msg = "owned.snapMismatch"; w.msgArgs = null;   // the banner: t(key)
      restoredInfo = { ok: false, hash: h, why: String((e && e.message) || e), tick: w.tick };
      return w;
    }
  }
  // the room is the authority on its rules (pac-net.js netRoomRules): the
  // welcome / bundle carries its worldOpts and plugin ids as envelopes
  // (net §6.8); they reach createWorld as they are. The requested ones only
  // go into the create.
  function roomRules(m){
    return { ...(m.worldOpts || {}), ...(m.plugins ? { plugins: m.plugins } : {}) };
  }
  function ownedRules(m){
    const r = roomRules(m);
    if (r.ghosts !== undefined) return r;
    const { owned, ...c } = r;
    return { ...r, ghosts: makeWorld(m.seed, 1, { ...c, mode: "conquest" }).cq.start.n0 };
  }
  function fromBundle(b){
    const w = makeWorld(b.seed, b.N, roomRules(b));
    if (b.mapId && w.mazeId() !== b.mapId)
      throw new Error("BROKEN RESUME: different map (room " + b.mapId + " ≠ yours " + w.mazeId() + ")");
    const r = o.replay(w, b);
    if (!r.ok) throw new Error(r.why);
    return w;
  }
  async function open(){
    net.onTick(onTick);
    net.onResume((b) => { world = fromBundle(b); reportWon(); });
    // net §6.2: I am the carrier of the commander's command
    if (net.onCarry) net.onCarry((req) => {
      const t = net.sendCmdAs(req.seat, req.c, req.id);
      if (typeof t === "number" && t > cmdHold) cmdHold = t;
      return t;
    });
    const op = await net.open(room.code, room.opts);
    const w = op.bundle ? fromBundle(op.bundle)
      : op.snap ? fromSnap(op) : makeWorld(op.seed, op.N, roomRules(op));
    if (!op.bundle && !op.snap) w.start();          // pac-net.js netInit
    world = w; seat = op.seat; opened = true; acc = 0;
    reportWon();
    // a snap that did not fit: the clean maze replaces it on the relay at
    // the next tick (if I am the steward), so the next MY MAZE does not get
    // the bad one again
    if (restoredInfo && !restoredInfo.ok) snapSoon = true;
    return op;
  }
  function runNet(ms){
    if (!opened || netDead()) return;
    if (hooks.hidden && hooks.hidden()) return;
    if (seat < 0 && world.cq && world.state === "ready") world.start();  // watcher: cqAutoStart
    // a won world stands still, unless a command of mine (own) waits for its
    // tick, or other seats are in it (Task 19: an attacker came in before the
    // owner's own — every live seat's codes carry the lock to that tick)
    if (!steps() && !(cmdHold >= net.status().exec) &&
        !(world.cq && world.state === "win" && net.status().stewardLive > 1)) return;
    poll();
    net.advance(ms);
  }

  // ---- one frame ----
  // the banner names the killer through the language file; the core's
  // marker (h.deadTo) is a key with its arguments ({key: "by.ghost"} or
  // {key: "by.heroPowered", n}), null while nobody killed the hero
  const KILLER = { true: (by) => t(by.key, by), false: () => "" };
  const killerName = (by) => KILLER[!!(by && by.key)](by);
  function deathText(){
    if (isAway()) return "";        // parked at a portal: no death (Task 10 I1)
    const left = deathAt && netSeat() && !netDead()
      ? Math.ceil((DEATH_EXIT_MS - (now() - deathAt)) / 1000) : 0;
    const mh = seat >= 0 ? world.heroes[seat] : null;
    const by = mh && !mh.alive ? killerName(mh.deadTo) : "";
    return t("death.banner") + (by ? " · " + t("death.by", { by }) : "") +
      (left > 0 ? " · " + t("death.leaving", { s: left }) : "");
  }
  // while my hero lies dead in a running round: {text: the banner (the
  // harness's DEATH_TXT), by: the core's killer marker}; else null
  function deathNow(){
    const mh = seat >= 0 ? world.heroes[seat] : null;
    return world.state === "play" && mh && !mh.alive && !isAway()
      ? { text: deathText(), by: mh.deadTo } : null;
  }
  // world-map Task 10: my hero is parked at a portal (the app's word)
  const isAway = () => !!(hooks.away && hooks.away());
  function afterStep(){
    if (net && netDead() && !deadFired){
      deadFired = true;
      if (hooks.onDead) hooks.onDead(net.status().msg);
    }
    const mh = seat >= 0 ? world.heroes[seat] : null;
    const away = isAway();
    if (world.state === "play" && mh && !mh.alive && !away){
      if (!deathAt) deathAt = now();
      else if (!exited && netSeat() && !netDead() && now() - deathAt > DEATH_EXIT_MS){
        exited = true;
        if (hooks.onExit) hooks.onExit();
      }
    } else if ((mh && mh.alive) || away) deathAt = 0;
    if (!opened) return;
    if (otherWin(world, seat)) cqWinAt = 0;
    else if (world.cq && world.state === "win"){
      if (!cqWinAt) cqWinAt = now();
      else if (cqWinAt > 0 && now() - cqWinAt > WIN_MENU_MS){
        cqWinAt = -1;
        if (hooks.onEnd) hooks.onEnd();
      }
    } else {
      cqWinAt = 0;
      const end = world.state === "over" || world.state === "win";
      if (end && !endFired && hooks.onEnd) hooks.onEnd();
      endFired = end;
    }
  }
  function frame(dt){
    dt = Math.min(250, Math.max(0, dt));
    try {
      if (net) runNet(dt); else runSolo(dt);
      if (hooks.frame) hooks.frame();     // before afterStep: away() is this frame's
      afterStep();
      const st = net ? net.status() : null;
      const me = world.heroes[seat] || world.heroes[clampFollow(world.heroes, follow)];
      if (me) camA = easeCam(camA, me.camTarget, dt);
      // Task 19: the commander = a watcher of a maze this tab owns (the app
      // knows which: hooks.commander); its commands go out as XC. The View
      // shows it the ghosts as it does the owner's seat (a STEALTH one on
      // the minimap too).
      const commander = !!net && opened && !!st.watch && !netDead() &&
        !!(hooks.commander && hooks.commander());
      const v = buildView(world, seat, {
        net: st ? { dead: st.dead, watch: st.watch, lobby: !opened } : undefined,
        camera: { angle: camA },
        deathText: deathText(),
        panelOpen: !!(hooks.panelOpen && hooks.panelOpen()),
        commander,
        follow: clampFollow(world.heroes, follow),
      });
      lastView = v;
      render.frame(v, 0, { away: isAway() });
      const sg = world.mode === "owned" && world.layerState && world.layerState.siege;
      hud.update(v, { owned: !!(st && st.owned) || !!(hooks.owned && hooks.owned()),
                      net: st ? st.msg : t("hud.solo"),
                      cmd: !net || (netSeat() && !netDead()) || commander,
                      commander,
                      siege: sg ? { flags: sg.flags.slice(), eaten: sg.eaten.slice(), need: sg.need } : null });
    } catch (e){ world.loopErr = String((e && e.stack) || e); }
  }

  // ---- clock (pac-loop.js) ----
  function start(opt){
    const frames = !(opt && opt.frames === false) && typeof requestAnimationFrame === "function";
    running = true;
    if (frames){
      let prev = performance.now(), lastWall = prev;
      const raf = () => {
        rafId = requestAnimationFrame((t) => {
          if (!running) return;
          lastWall = performance.now();
          const dt = Math.min(100, Math.max(0, t - prev)); prev = t;
          frame(dt);
          raf();
        });
      };
      raf();
      dogId = setInterval(() => {
        const n = performance.now();
        if (running && n - lastWall > 600){
          const dt = Math.min(100, n - lastWall) || 40;
          lastWall = n; prev = n;
          frame(dt);
        }
      }, 40);
    }
    return net ? open() : Promise.resolve({ seat: 0, N: 1, seed: o.seed >>> 0 });
  }
  function stop(){
    running = false;
    if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    if (dogId) clearInterval(dogId);
    rafId = dogId = 0;
  }
  // live = the round still runs for this seat (the adapter's reconnect test,
  // pac-net.js onclose live())
  function live(){
    return world.state === "play" ||
      (!!world.cq && (world.state === "cool" || world.state === "ready" || world.state === "win"));
  }

  // ---- the test harness's hooks (src/harness/pac.js; the old pac-harness.js
  // reached the page globals instead) ----
  // tap: the old tapTurn(dir) with the raw dir (its double tap compares the
  // raw value); step: the old runSim(ms), solo only; cmd: a command intent
  // (net: the stamped tick or false); begin: the solo world.start()
  const tap = (d) => turn(d);
  function step(ms){ if (!net) runSolo(ms); return world.loopErr; }
  function cmd(c){
    if (!net){ cmdQ.push(c); return true; }
    const t = net.sendCmd(c);
    // a number = the stamped tick; true = a watcher's XC went out (net §6.2)
    if (typeof t === "number" && t > cmdHold) cmdHold = t;
    return t;
  }
  function begin(){ if (net) return false; world.start(); acc = 0; pending = []; return true; }
  // siege В4: ms since my own hero died (deathAt), null while alive or with
  // no seat — the leave tells the relay, whose cool counts from the death
  function deadMs(){ return seat >= 0 && deathAt ? Math.max(0, now() - deathAt) : null; }

  return { start, stop, frame, live, world: () => world, seat: () => seat,
           opened: () => opened, tap, step, cmd, begin, cam: () => camA,
           view: () => lastView, deathNow, deadMs, acc: () => acc,
           saveOwned, restored: () => restoredInfo,
           snaps: () => ({ sent: snapsSent, last: lastSnap }) };
}
