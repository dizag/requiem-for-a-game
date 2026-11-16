// base-rules.js — the core game rules as decision-table rows (spec: B0 Task 5).
// Rows here are the base game; plugins add their own rows later.
//
// ctx for event "enterCell" (fired from decideHero, at a hero's cell center):
//   dims  event:"enterCell", a:"hero", b:"dot"|"energizer"|<plugin kind>;
//         mode  w.mode (Siege Task 13; the base rows leave it "*");
//         aState, bState and rel are left undefined, so only "*" rows
//         match on them. An energizer cell a plugin claims (hook kindAt, e.g.
//         towers -> "tower") fires with that kind instead of "energizer", at
//         the same spot, so its row (takeTower) runs where eatEnergizer did;
//         since Siege Task 13 a claimed cell fires on every pass, energizer
//         there or not (takeTower finds none and does nothing).
//   refs  hero: the hero object; key: the cell key (x*1000+y).
// Actions are the old decideHero branches moved verbatim; the caller fires
// a dot or a plain energizer only when it is present, in the old order (dot,
// then energizer).
//
// ctx for event "touch" (B0 Task 6; fired from killCheck for every hero x
// ghost pair closer than KILL2, heroes then ghosts in array order):
//   dims  event:"touch", a:"hero", b:"ghost";
//         aState "alive" | "dead" (h.alive);
//         bState "eyes" (g.eaten) | "fright" (w.frt) | "normal";
//         mode   w.mode ("classic" | "conquest" | "owned");
//         rel    (B0 T9) "none" in classic; otherwise "own" when
//                hero.id === w.ownerSeat, else "foreign" (ownerSeat is 0,
//                the creator's seat, in conquest and owned). Rows before T9
//                leave rel "*", so classic/conquest touches are unchanged.
//   refs  hero, ghost; out: the pass collector {victims, repelled, cool}.
// Touch actions only queue into ctx.out. killCheck applies the queue after
// the pass, in the old order: eaten ghosts teleport (w.rnd()), victims die,
// then the end check (classic over/win, conquest cool). A ctx with no row
// (dead hero and live ghost) is a no-op — the old loop skipped dead heroes.
// Fright is world-wide (w.frt: any alive hero on pow), so an alive hero meets
// a "fright" ghost with or without power of its own (R12, B0 T8): the guard
// heroPowered (ctx.hero.pow > 0) picks heroEatsGhost (prio 1); without it
// the explicit row frightPass (prio 0, nothing to do) wins — the hero just
// passes the frightened ghost, as in the old code. eatGhost has no pow check.
// Owned (B0 T9): ownedTouchOwn / ownedTouchForeign (mode "owned", rel, and
// aState "alive") do nothing — the owned maze is calm. aState "alive" makes
// them specificity 6, above every mode-free touch row (5) and next to
// ghostKillsHeroConquest (6, mode "conquest"), so they never tie (overlap)
// and win any alive touch in owned, fright included (no eating there either).
// A dead hero in owned meets no row (no-op), as everywhere. Siege Task 15
// (plugins/siege) overrides both for a normal ghost with specificity-7 rows
// (bState "normal"): ghostKillsForeign / foreignPoweredEatsGhost / ownBlocksGhost;
// owned never sets w.frt then, so these two keep only the eyes.
// The wall probe (sim.js heroWall/ghostWall) also fires this event, on copies
// of the hero and ghost and a scratch out, before a step that would bring
// them within KILL2: a row with heroBlock makes the pair a wall.
//         gTpl  (B0 T10, a dim the ghost-patrol plugin registers; filled at
//               the touch site) the ghost's template value: "none" without a
//               template, outside owned and for eyes; else the template's
//               gTpl(), "patrol-passive" | "patrol-aggressive". No row reads
//               it since siege Task 15 (the general siege rows decide). Owned
//               deaths never reach the cool branch (resolveEnd returns in owned).
//
// ctx for event "touch" with b "hero" (siege Task 14, spec §2.2/§7.1): two
// alive heroes closer than KILL2 (killCheck), or a hero's next step that
// would end that close to another (heroWall, sim.js). Fired for the ordered
// pair (a, b), in seat order; killCheck fires both (a, b) and (b, a).
//   dims  event:"touch", a:"hero", b:"hero";
//         aState / bState  "powered" | "plain" (the hero's power; in owned a
//               power that ran out during the current tick still counts as
//               "powered" until the tick ends, so two powers that end in the
//               same tick only block: spec §2.2);
//         rel   b relative to a: "own" when both are on the same side (the
//               owner, w.ownerSeat, or the attackers), else "foreign";
//               "none" in classic, as for hero x ghost;
//         mode  w.mode.
//   refs  hero (a), other (b); out: {victims, repelled, cool, block}.
//   poweredEatsHero  a powered, b plain -> killHero on b, by "П<a+1> с
//               енерджър", no score (the old hard-coded pass, unchanged);
//   heroBlocks  the default for the pair -> heroBlock (out.block = true).
// A pair blocks unless one of the two eats the other: heroWall fires both
// orders and treats any queued victim as "no wall". With rel and mode "*",
// a later, more specific row (a clan that does not eat its own, or the
// siege entry shield) overrides either row without touching these.
//
// ctx for event "enterCell" with b "portal" (B0 T8, a seam: no layout has a
// PORTAL cell yet, so nothing fires it in B0):
//   dims  event:"enterCell", a:"hero", b:"portal";
//         rel   the same values as for touch (filled since T9 at the touch
//               site): "own" = this maze w is the hero's own maze,
//               w.ownerSeat === the hero's seat (hero.id, its index in
//               w.heroes, the seat world.js place() gives); "foreign" for
//               any other hero; "none" in classic (w.ownerSeat null).
//         The firing site (decideHero, at the cell center, when a later
//         phase adds portals) fills rel the same way; aState, bState, mode
//         undefined.
//   refs  hero, key (the portal cell).
//   guard heroConqueredOwn = w.conquered: the hero's own maze (w, since rel
//         is "own") is conquered. Unconquered: no row, the portal is a no-op.
//   enterMaze (moving the hero into another maze) is not built in B0: throws.
//
// Guards (rows' `guard` field, ruling R2) are pure: read w/ctx only, never
// w.rnd(), never write.

import { DEFAULTS } from "../../config/numbers.js";

const BASE_DIMS = ["event", "a", "b", "aState", "bState", "mode", "rel"];

// POW_MS (energizer power window) and POW_SHORT_MS (conquest: a random,
// non-tower energizer) are read from the world (w.numbers, see
// src/config/numbers.js); the exports are the defaults, for importers.
const POW_MS = DEFAULTS.POW_MS;
const POW_SHORT_MS = DEFAULTS.POW_SHORT_MS;

const BASE_ROWS = Object.freeze([
  { id: "eatDot", when: { event: "enterCell", a: "hero", b: "dot" },
    then: [["eatDot", {}]] },
  { id: "eatEnergizer", when: { event: "enterCell", a: "hero", b: "energizer" },
    then: [["eatEnergizer", {}]] },
  { id: "ghostKillsHero",
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal" },
    then: [["killHero", {}]] },
  { id: "ghostKillsHeroConquest",
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "normal",
            mode: "conquest" },
    then: [["killHero", {}], ["startCool", {}]] },
  { id: "heroEatsGhost", guard: "heroPowered", prio: 1,
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "fright" },
    then: [["eatGhost", {}]] },
  { id: "frightPass",                    // без собствен pow: минава покрай духа
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "fright" },
    then: [] },
  { id: "eyesPass",                      // „очите" не убиват и не се ядат
    when: { event: "touch", a: "hero", b: "ghost", bState: "eyes" },
    then: [] },
  { id: "ownedTouchOwn",                 // owned: calm, the owner is safe
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive",
            mode: "owned", rel: "own" },
    then: [] },
  { id: "ownedTouchForeign",             // ghost-patrol adds the aggressive row
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive",
            mode: "owned", rel: "foreign" },
    then: [] },
  { id: "poweredEatsHero",
    when: { event: "touch", a: "hero", b: "hero", aState: "powered", bState: "plain" },
    then: [["killHero", { on: "b" }]] },
  { id: "heroBlocks",                    // brick wall: nobody steps into the other
    when: { event: "touch", a: "hero", b: "hero" },
    then: [["heroBlock", {}]] },
  { id: "enterPortal", guard: "heroConqueredOwn",
    when: { event: "enterCell", a: "hero", b: "portal", rel: "own" },
    then: [["enterMaze", {}]] },
]);

function registerBaseActions(actions){
  actions.register("eatDot", (w, ctx) => {
    if (w.dots.delete(ctx.key)) ctx.hero.score += 10;
  });
  actions.register("eatEnergizer", (w, ctx) => {
    if (w.energ.delete(ctx.key)){
      // прозорче: яде духове + убива играчи. Conquest: случаен енерджър =
      // късо прозорче (кулата е добавка: редът takeTower дава пълното).
      ctx.hero.pow = w.cq ? w.numbers.POW_SHORT_MS : w.numbers.POW_MS; ctx.hero.score += 100;
    }
  });
  // touch: the effects are queued; killCheck applies them after the pass
  // params.on "b": hero x hero, a (ctx.hero) eats b (ctx.other); the marker
  // names the eater's seat as the old hard-coded pass did
  actions.register("killHero", (w, ctx, p) => {
    const onB = p && p.on === "b";
    const h = onB ? ctx.other : ctx.hero, v = ctx.out.victims;
    const by = onB ? "П" + (ctx.hero.id + 1) + " с енерджър" : "дух";
    if (!v.some(q => q.h === h)) v.push({ h, by });
  });
  actions.register("heroBlock", (w, ctx) => { ctx.out.block = true; });
  // conquest: the death fails the attempt — killCheck's end check turns this
  // into cool once no hero is left alive (a living team-mate keeps playing)
  actions.register("startCool", (w, ctx) => { ctx.out.cool = true; });
  // only reached through heroEatsGhost, whose guard heroPowered already
  // checked the hero's own pow (R12)
  actions.register("eatGhost", (w, ctx) => {
    const h = ctx.hero, g = ctx.ghost, r = ctx.out.repelled;
    if (r.indexOf(g) < 0){ r.push(g); h.score += 150; }
  });
  actions.register("enterMaze", () => {
    throw new Error("enterMaze: not built in B0");
  });
}

function registerBaseGuards(guards){
  guards.register("heroPowered", (w, ctx) => ctx.hero.pow > 0);
  guards.register("heroConqueredOwn", (w) => w.conquered === true);
}

export { BASE_DIMS, BASE_ROWS, registerBaseActions, registerBaseGuards, POW_MS, POW_SHORT_MS };
