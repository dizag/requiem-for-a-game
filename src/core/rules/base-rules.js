// base-rules.js — the core game rules as decision-table rows (spec: B0 Task 5).
// Rows here are the base game; plugins add their own rows later.
//
// ctx for event "enterCell" (fired from decideHero, at a hero's cell center):
//   dims  event:"enterCell", a:"hero", b:"dot"|"energizer"|<plugin kind>;
//         aState, bState, mode and rel are left undefined, so only "*" rows
//         match on them. An energizer cell a plugin claims (hook kindAt, e.g.
//         towers -> "tower") fires with that kind instead of "energizer", at
//         the same spot, so its row (takeTower) runs where eatEnergizer did.
//   refs  hero: the hero object; key: the cell key (x*1000+y).
// Actions are the old decideHero branches moved verbatim; the caller fires
// only when the pickup is present, in the old order (dot, then energizer).
//
// ctx for event "touch" (B0 Task 6; fired from killCheck for every hero x
// ghost pair closer than KILL2, heroes then ghosts in array order):
//   dims  event:"touch", a:"hero", b:"ghost";
//         aState "alive" | "dead" (h.alive);
//         bState "eyes" (g.eaten) | "fright" (w.frt) | "normal";
//         mode   w.mode ("classic" | "conquest"); rel left undefined.
//   refs  hero, ghost; out: the pass collector {victims, repelled, cool}.
// Touch actions only queue into ctx.out. killCheck applies the queue after
// the pass, in the old order: eaten ghosts teleport (w.rnd()), victims die,
// then the end check (classic over/win, conquest cool). A ctx with no row
// (dead hero and live ghost) is a no-op — the old loop skipped dead heroes.

const BASE_DIMS = ["event", "a", "b", "aState", "bState", "mode", "rel"];

const POW_MS = 8000;         // прозорче на енерджъра (от вдигането)
const POW_SHORT_MS = 4000;   // conquest: случаен (не-кула) енерджър = късо прозорче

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
  { id: "heroEatsGhost",
    when: { event: "touch", a: "hero", b: "ghost", aState: "alive", bState: "fright" },
    then: [["eatGhost", {}]] },
  { id: "eyesPass",                      // „очите" не убиват и не се ядат
    when: { event: "touch", a: "hero", b: "ghost", bState: "eyes" },
    then: [] },
]);

function registerBaseActions(actions){
  actions.register("eatDot", (w, ctx) => {
    if (w.dots.delete(ctx.key)) ctx.hero.score += 10;
  });
  actions.register("eatEnergizer", (w, ctx) => {
    if (w.energ.delete(ctx.key)){
      // прозорче: яде духове + убива играчи. Conquest: случаен енерджър =
      // късо прозорче (кулата е добавка: редът takeTower дава пълното).
      ctx.hero.pow = w.cq ? POW_SHORT_MS : POW_MS; ctx.hero.score += 100;
    }
  });
  // touch: the effects are queued; killCheck applies them after the pass
  actions.register("killHero", (w, ctx) => {
    const h = ctx.hero, v = ctx.out.victims;
    if (!v.some(q => q.h === h)) v.push({ h, by: "дух" });
  });
  // conquest: the death fails the attempt — killCheck's end check turns this
  // into cool once no hero is left alive (a living team-mate keeps playing)
  actions.register("startCool", (w, ctx) => { ctx.out.cool = true; });
  actions.register("eatGhost", (w, ctx) => {
    // fright is world-wide (any alive hero on pow); only a hero with its own
    // pow eats — an unpowered one just passes the frightened ghost (old code)
    const h = ctx.hero, g = ctx.ghost, r = ctx.out.repelled;
    if (h.pow > 0 && r.indexOf(g) < 0){ r.push(g); h.score += 150; }
  });
}

export { BASE_DIMS, BASE_ROWS, registerBaseActions, POW_MS, POW_SHORT_MS };
