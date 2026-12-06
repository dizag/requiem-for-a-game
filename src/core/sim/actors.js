// src/core/sim/actors.js — what a hero does at a cell centre (the cell's
// enterCell rows, the release, the goals, the turn), the ghosts' aim,
// templates, tags and birth: the world functions the layers call.
"use strict";
import { SCALE, DIRS, CELL_KEY, REST_FOREVER } from "../units.js";
import { GOAL } from "../machine/goals.js";
import { steerAway } from "../controllers/ghost-steer.js";
import { cellOf, cellKey } from "../machine/util.js";

// c: {w, MACH, PB, HK, TPL, NUM, openNeighbors}, maze: {GHOST_MAZE} ->
// {heroAtCenter, aimGhost, spawnGhost}; sets w.placeHero, templateValid,
// tplSet, fleeCell, machine, spawnEnerg, runHooks, cmds, ghostTags, addGhost
function installActors(c, maze){
  const { w, MACH, PB, HK, TPL, NUM, openNeighbors } = c;
  const { GHOST_MAZE } = maze;
  /* -------- герой на център: събитията, решават слоевете -------------
     state machine Task 13: the listener only measures the cell and fires,
     in the old order: what is in the cell (interaction enterCell: the dot,
     then the energizer or the kind a plugin claims), the spawn queue's
     release (spawn hero.release), the goals' world.dots, and, unless that
     ended the run, the turn (lifecycle hero.atCenter: turn by want, stop at
     a wall, or the heading goes on). The camera turn is lifecycle.js
     rotateCamTo. */
  // after the goals' world.dots: a row that ended the run stops here
  // (решава се ПРЕДИ killCheck на същия substep, substep спира при state !==
  // "play" => ако героят би умрял в substep-а, в който взима последното,
  // победата стои)
  const AFTER_GOALS = {
    [GOAL.end]: () => undefined,
  };
  const turnAtCenter = (h) => MACH.value("lifecycle", "hero", "atCenter", w, h);
  function heroAtCenter(h){
    const key = cellKey(h);
    // mode (Siege Task 13): an owned row (the siege's dot and tower rows) is
    // more specific than the base/towers row; the energizer's power window
    // is by mode too (classic the full one, conquest/owned the short one)
    const at = { mode: w.mode, subj: { a: h }, key };
    // cells-as-data Task 3: each [layer, kind] of the cell (w.at, in
    // cells.json enterOrder: terrain, dot, item) is an enterCell for its
    // rules; a kind with no row does nothing (the terrain's, today).
    // енерджър-клетка, която добавка е взела (кула) = нейният вид и ред.
    // A cell a plugin claims (kindAt) fires on every pass, energizer or not:
    // its row decides (takeTower is a no-op once the energizer is gone; the
    // siege flag changes hands on every pass).
    const c = cellOf(h);
    for (const [, kind] of w.at(c.x, c.y)) w.fire("enterCell", "hero", kind, at);
    // Spawn-тригерите са по ОБРАНИ ТОЧКИ (в арената няма „нагоре").
    MACH.value("spawn", "hero", "release", w, h);
    // Победа = ВСИЧКИ точки обрани (goals world.dots: classicCleared;
    // conquestCleared also wants every plugin goal met; owned has no row).
    (AFTER_GOALS[MACH.value("goals", "world", "dots", w, w)] ?? turnAtCenter)(h);
  }
  // artifacts Task 3: hero h set on cell (cx, cy) at its centre, facing and
  // wanting `heading`, the move carry dropped; `moving` stays as it is. It
  // enters the cell the way normal movement does (heroAtCenter), so what
  // lies there is picked up.
  w.placeHero = function(h, cx, cy, heading){
    h.x = cx * SCALE; h.y = cy * SCALE;
    h.h = heading; h.want = heading;
    h.bacc = 0;
    heroAtCenter(h);
  };

  /* -------- духове ------------------------------------------------------*/
  // The heading comes from the steering controller (controllers/ghost-steer.js,
  // state machine Task 4); which target (order, template, chase, flee,
  // wander) the ghostBehavior layer says (Task 8: its states and methods in
  // src/core/machine/ghost-aim.js, its rows in config/layers/ghostBehavior.json).
  // The leading hero (spawn queue) is the spawn layer's check leads (Task 13).
  // B0 T10: съхранен шаблон (от снап) — валиден ли е за този свят? why|null.
  // Проверката е на шаблона (template.valid); без valid() = отказ.
  // Ghost modifiers T1: an entry with its own `mod` key needs a loaded mod
  // (PB.mods), checked before the template's valid(); no key = no modifier.
  w.templateValid = function(p){
    if (Object.hasOwn(p, "mod") && PB.mods.indexOf(p.mod) < 0) return "bad mod";
    const t = typeof p.kind === "string" ? TPL.get(p.kind) : undefined;
    if (!t) return "bad kind";
    return t.valid ? t.valid(w, p) : "not restorable";
  };
  // ambush-pincer Task 1: the owner's template for ghost `ghost` changes
  // (entry = the template's params, or null = cleared); then every onTplSet
  w.tplSet = function(ghost, entry){
    w.tpl[ghost] = entry;
    for (const f of HK.onTplSet) f(w, ghost);
  };
  // B0 T10: съседната клетка, към която духът g би бягал от героя h
  // (ключ x*1000+y), null = няма накъде. Бягството (scatterMode "flee"):
  // кандидатът с най-голямо BFS разстояние от героя, до SEARCH_DEPTH.
  w.fleeCell = function(g, h){
    const d = steerAway(g, cellOf(h), GHOST_MAZE, NUM.SEARCH_DEPTH);
    if (d < 0) return null;
    const c = cellOf(g);
    return (c.x + DIRS[d][0]) * CELL_KEY + c.y + DIRS[d][1];
  };
  // state machine Task 5: the world's machine (the layers: speed, states,
  // interaction, movement, ghostBehavior and the plugins'), a function
  // object: not in serialize, snapshot or hashes.
  w.machine = MACH;
  // state machine Task 9: what the timers layer's rows call (machine/timers.js):
  // spawnEnergizer. A function: not serialized. (The check frightHeld reads
  // the timers layer's world.hold rows itself since Task 16.)
  // w.spawnEnerg draws from rnd: the core and the machine only, never a View.
  w.spawnEnerg = () => MACH.value("spawn", "world", "energizer", w, w);
  // state machine Task 13: the plugins' data hooks the lifecycle layer's
  // methods run (onReset, onOwned, onEnterOwned: machine/lifecycle.js), and
  // the plugins' commands (PB.cmds: data, {k: {check, apply}}) its states
  // check and its method applies. Functions and frozen data: not serialized.
  w.runHooks = (name) => { for (const f of HK[name]) f(w); };
  w.cmds = PB.cmds;
  // ghost modifiers T3: the ghost's tags (state machine Task 16: the rows of
  // the layer ghostTemplate at ghost.tags, each adding its plugin's tags, in
  // plugin order; was the hook ghostTags), no repeats; owned + template
  // only, else []. The View reads them (src/core/visibility.js); the sim
  // never does.
  w.ghostTags = function(g){
    if (w.mode !== "owned" || !w.tpl[g.ci]) return [];
    return [...new Set(MACH.value("ghostTemplate", "ghost", "tags", w, g) ?? [])];
  };
  // a ghost at a cell center: trapped (no open neighbour) = it stays for
  // good; else the ghostBehavior layer turns it (g.h, g.rest) and answers
  // true = stay this tick (no step now). Owned: obeying (the order, layer
  // ghostOrder) → templated (the template, layer ghostTemplate) → defending
  // (no template: an intruder it sees, the default defence) → roaming;
  // the fright does not stop a template (in owned it is only speed, nobody
  // eats ghosts). Classic: panicking → fleeing / straying → chasing →
  // wanderDot / wanderOpen. g.ci = its index in w.ghosts (never removed).
  function aimGhost(g){
    const { x: gx, y: gy } = cellOf(g);
    if (!openNeighbors(gx, gy).length){ g.rest = REST_FOREVER; return false; }   // капан: стои
    return MACH.value("ghostBehavior", "ghost", "target", w, g) === true;
  }

  // B0 T10: дух, роден в owned, получава изричен празен шаблон (null) —
  // w.tpl е по един запис на дух, не разчита на undefined
  function ownedSlot(){
    if (w.mode === "owned") w.tpl[w.ghosts.length - 1] = null;
  }
  // state machine Task 10: the spawn layer's world.ghost (machine/spawn.js):
  // the nest in turn on a fixed map, else a far random cell; then its rest
  function spawnGhost(){
    return MACH.value("spawn", "world", "ghost", w, w);
  }
  // the new ghost at the spot s = {x, y, h} (cells), resting `rest` ms; the
  // spawn layer's spawnRest calls it. Returns the ghost.
  w.addGhost = function(s, rest){
    const g = { x: s.x * SCALE, y: s.y * SCALE, h: s.h, ci: w.ghosts.length,
                moving: true, rest, side: 1, inWall: 0 };
    w.ghosts.push(g);
    ownedSlot();
    return g;
  };
  return { heroAtCenter, aimGhost, spawnGhost };
}

export { installActors };
