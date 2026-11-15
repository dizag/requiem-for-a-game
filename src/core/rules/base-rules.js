// base-rules.js — the core game rules as decision-table rows (spec: B0 Task 5).
// Rows here are the base game; plugins add their own rows later.
//
// ctx for event "enterCell" (fired from decideHero, at a hero's cell center):
//   dims  event:"enterCell", a:"hero", b:"dot"|"energizer"; aState, bState,
//         mode and rel are left undefined, so only "*" rows match on them.
//   refs  hero: the hero object; key: the cell key (x*1000+y);
//         tower (energizer only): index into w.cq.towers, -1 = not a tower.
// Actions are the old decideHero branches moved verbatim; the caller fires
// only when the pickup is present, in the old order (dot, then energizer).

const BASE_DIMS = ["event", "a", "b", "aState", "bState", "mode", "rel"];

const POW_MS = 8000;         // прозорче на енерджъра (от вдигането)
const POW_SHORT_MS = 4000;   // conquest: случаен (не-кула) енерджър = късо прозорче

const BASE_ROWS = [
  { id: "eatDot", when: { event: "enterCell", a: "hero", b: "dot" },
    then: [["eatDot", {}]] },
  { id: "eatEnergizer", when: { event: "enterCell", a: "hero", b: "energizer" },
    then: [["eatEnergizer", {}]] },
];

function registerBaseActions(actions){
  actions.register("eatDot", (w, ctx) => {
    if (w.dots.delete(ctx.key)) ctx.hero.score += 10;
  });
  actions.register("eatEnergizer", (w, ctx) => {
    if (w.energ.delete(ctx.key)){
      // прозорче: яде духове + убива играчи. Conquest: кулата пада завинаги
      // (до reset) и дава пълното; случаен енерджър = късо прозорче.
      const ti = ctx.tower;                 // classic: винаги -1
      if (ti >= 0) w.cq.towers[ti].taken = true;
      ctx.hero.pow = (w.cq && ti < 0) ? POW_SHORT_MS : POW_MS; ctx.hero.score += 100;
    }
  });
}

export { BASE_DIMS, BASE_ROWS, registerBaseActions };
