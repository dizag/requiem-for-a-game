// src/core/sim/step.js — the clock: tick (the timers' phases, the input,
// the 10 substeps) and substep (heroes, then ghosts, then the touches, then
// the phase detector), with the movers' event listeners.
"use strict";
import { TICK_MS, SUB_MS, PERMILLE, INTENT, PHASE_STEPS } from "../units.js";
import { moveHero, heroBudgetMil } from "../controllers/hero-move.js";
import { moveGhost, ghostBudgetMil } from "../controllers/ghost-move.js";
import { TIMER } from "../machine/timers.js";
import { cellOf } from "../machine/util.js";
import { lateTurn } from "../controllers/late-turn.js";
import { earlyTurn } from "../controllers/early-turn.js";
import { seenTurn } from "../controllers/seen-turn.js";
import { intentOf, seenOf } from "../input-code.js";

const TURNS = new Set(["left", "right", "back"]);

// c: {w, MACH, HK}; f: {hitWall, HERO_MAZE, GHOST_MAZE, heroAtCenter,
// aimGhost, killCheck, setPowAtTick} -> {tick}
function installStep(c, f){
  const { w, MACH, HK } = c;
  const { hitWall, HERO_MAZE, GHOST_MAZE, heroAtCenter, aimGhost, killCheck, setPowAtTick } = f;
  /* ---------- MOVE-ЪТ: the controllers (controllers/*-move.js) --------
     They move a body by a budget (integer mc per substep, at least 1) and
     emit atCenter / enterCell / hitWall; the decisions are these listeners
     (state machine Task 3, until the layers take them). A body with rest
     spends it and does not move. */
  const HERO_ON = {
    atCenter:  (p) => { heroAtCenter(p.m); },
    enterCell: () => undefined,
    hitWall:   hitWall("hero"),
  };
  const GHOST_ON = {
    atCenter:  (p) => aimGhost(p.m),
    enterCell: () => undefined,
    hitWall:   hitWall("ghost"),
  };
  const heroEmit = (ev, p) => HERO_ON[ev](p);
  const enterHero = (x, y) => w.canEnter("hero", x, y);
  const walkHero = (h, mc) => moveHero(h, mc, HERO_MAZE, heroEmit);
  const ghostEmit = (ev, p) => GHOST_ON[ev](p);

  /* ---------- substep: ЕДНАКВА стъпка за всеки ========================*/
  // state machine Task 5: every hero and every ghost has its own pace and
  // factor from the speed layer ({pace, k}, w.machine). Each keeps a carry
  // in ‰ of a mc (h.bacc / g.bacc): the whole mc move, the rest waits for the
  // next substep, so no ground is lost to rounding. The ghosts no longer
  // follow the hero: they move while every hero stands; the world is frozen
  // only with no hero alive, or out of play.
  const speedOf = (kind, o) => MACH.value("speed", kind, "pace", w, o);
  function carry(o, mil){
    o.bacc = (o.bacc || 0) + mil;
    const mc = (o.bacc / PERMILLE) | 0;
    o.bacc -= mc * PERMILLE;
    return mc;
  }
  // the phase detector's question: may this actor ("hero" / "ghost") be on
  // the body's cell — its own passage grid, the one it moves on, not w.cell
  // (open for every actor): a cell only a hero may enter is a hero's ground
  const inOpenFor = (who) => (m) => { const c = cellOf(m); return w.openFor[who](c.x, c.y); };
  const heroInOpen = inOpenFor("hero"), ghostInOpen = inOpenFor("ghost");
  function substep(){
    let lead = null;
    for (const h of w.heroes) if (h.alive){ lead = h; break; }
    if (lead === null) return;
    // w.ct (effects layer) = the first alive hero's pace, as before
    w.ct = speedOf("hero", lead).pace;
    // state machine Task 9: the hero's power countdown is timers.hero.substep
    for (const h of w.heroes) MACH.value("timers", "hero", "substep", w, h);
    // state machine Task 13: the lifecycle layer's hero.resume (an idle
    // hero: alive and stopped; at a centre by want or heading, off it along
    // its axis only, the want waits for the next centre)
    for (const h of w.heroes) MACH.value("lifecycle", "hero", "resume", w, h);
    for (const h of w.heroes){
      if (!h.alive || !h.moving) continue;
      const hbud = carry(h, heroBudgetMil(speedOf("hero", h)));
      if (hbud > 0) moveHero(h, hbud, HERO_MAZE, heroEmit);
    }
    if (w.state !== "play") return;
    // state machine Task 9, timers.world.substep: the panic w.frt (while one
    // alive hero has power, as in the original; a plugin may hold it off,
    // a timers world.hold row: siege in owned, spec §7.1) and the scatter window w.sct (from
    // the start of the ATTEMPT in conquest, cq.t0; classic: w.tick). Both
    // derived: no new mutable layer, no hole in the snapshot.
    MACH.value("timers", "world", "substep", w, w);
    // timers.ghost.substep: a resting ghost counts down and waits; an eaten
    // one whose rest ran out revives (from the nest) and moves
    for (const g of w.ghosts){
      if (!g.moving) continue;
      if (MACH.value("timers", "ghost", "substep", w, g) === TIMER.wait) continue;
      const gb = carry(g, ghostBudgetMil(speedOf("ghost", g)));
      if (gb > 0) moveGhost(g, gb, GHOST_MAZE, ghostEmit);
    }
    killCheck();
    // ФАЗА-детектор:>= 3 последователни стъпки в стена = летене
    for (const m of w.heroes){
      if (!m.alive) continue;
      if (heroInOpen(m)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= PHASE_STEPS && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + m.x + "," + m.y +
                    " h=" + m.h + (m.side === 0 ? " ИГРАЧ" : " страж");
      }
    }
    for (const g of w.ghosts){
      if (ghostInOpen(g)) g.inWall = 0;
      else if ((g.inWall = (g.inWall || 0) + 1) >= PHASE_STEPS && !w.loopErr){
        w.loopErr = "ФАЗА: точка в стена " + g.x + "," + g.y +
                    " h=" + g.h + " страж";
      }
    }
  }

  // seat i's input code this tick, 0 = none. A turn (left, right, back) of a
  // ship that a portal sends straight ahead is no code at all (the seam
  // w.keepsAhead(h, seen), plugins/gates; without it every code counts)
  function codeOf(frame, i){
    const code = frame ? ((frame[i] | 0) || 0) : 0;
    const turns = TURNS.has(INTENT[intentOf(code)]);
    return turns && w.keepsAhead?.(w.heroes[i], seenOf(code, w.COLS, w.ROWS)) ? 0 : code;
  }

  /* ---------- tick: входът влиза ПЪРВИ, после 10 substep-а -------------
     frame = масив кодове по герой (0..4); отсъстващ/undefined = 0. */
  // state machine Task 9: the timers layer's phases, in this fixed order
  // (the note in src/config/layers/timers.json): cool -> world.cool; play ->
  // world.tick (the plugins' timers), world.schedule (the energizer), the
  // input, the substeps (hero.substep, world.substep, ghost.substep).
  function tick(frame){
    w.out = [];
    if (w.state === "cool"){
      // conquest-изчакване: тиковете вървят, нищо не се движи и не се чете
      // вход; timers.world.cool: reset-ът на опита, щом дойде coolUntil
      w.tick++;
      MACH.value("timers", "world", "cool", w, w);
      return;
    }
    if (w.state !== "play") return;
    // the plugins' per-tick timers (returning dots/energizers; were onTick)
    MACH.value("timers", "world", "tick", w, w);
    // периодичен енерджър: на всеки energizers.recharge тика (ако има място)
    // conquest: графикът е спрямо началото на опита (cq.t0) — опит 2+ също
    // взима бонуса на първия си play-тик, както опит 1
    // Task 8 bombs (controller ruling): only while the tick is still in play
    // — a flame death in world.tick (over / cool) draws no energizer or box
    if (w.state === "play") MACH.value("timers", "world", "schedule", w, w);
    for (let i = 0; i < w.heroes.length; i++){
      const h = w.heroes[i];
      if (!h.alive) continue;
      // the seat's input code through the intent layer (final review:
      // turn left / right, turn back; machine/intent.js), by its name;
      // the code's intent is its low bits (input-code.js)
      const code = codeOf(frame, i);
      MACH.value("intent", "hero", INTENT[intentOf(code)] ?? INTENT[0], w, h);
    }
    // the seen turn (controllers/seen-turn.js): a turn code that carries
    // the junction its press was made at turns there, if the hero ran past it;
    // else the late turn (controllers/late-turn.js): a side want that came just
    // after the hero passed a centre open that way turns there after all
    // and its mirror (controllers/early-turn.js): a side want just before a centre open that way
    // walks on to it and turns now, not "QUEUED"
    for (let i = 0; i < w.heroes.length; i++){
      const h = w.heroes[i];
      const seen = seenOf(codeOf(frame, i), w.COLS, w.ROWS);
      seenTurn(h, seen, w.numbers.SEEN_TURN_MC, enterHero, walkHero) ||
        lateTurn(h, w.numbers.LATE_TURN_MC, enterHero, walkHero) ||
        earlyTurn(h, w.numbers.EARLY_TURN_MC, enterHero, walkHero);
    }
    setPowAtTick(w.heroes.map(h => h.pow > 0));   // hero x hero, owned (heroPowState)
    for (let s = 0; s < TICK_MS / SUB_MS && w.state === "play"; s++){
      substep();
      w.simMs += SUB_MS;
    }
    w.tick++;
    ENDED[w.state !== "play"](w);
  }
  // artifacts Task 9 fix 1 (spec §6.9 "never doubles"): a play tick that
  // ended the run (win / over / cool, wherever in the tick) fires onEnd, so
  // a plugin can tell what the tick changed before the world stops
  const ENDED = {
    true:  (w) => { for (const f of HK.onEnd) f(w); },
    false: () => undefined,
  };
  return { tick };
}

export { installStep };
