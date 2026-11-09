// probe-map-balance.js — измерва winnability на фиксираната карта с
// омнишънт бота от test-win.js. Не е гейт; данни за баланса (Adit).
// UP = загинали при живот герои без win; яжда and state.
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
let wins = 0, dead = 0, timeout = 0;
for (let s = 1; s <= 12; s++){
  const w = createWorld({ seed: s * 7919, layout: MAP });
  w.start();
  let prevEaten = new Map();           // дух -> бил ли е изяден миналия тик
  for (const g of w.ghosts) prevEaten.set(g, g.eaten);
  let eatenEvents = 0;
  while (w.state === "play" && w.tick < 60000){
    for (const g of w.ghosts){
      const was = prevEaten.get(g);
      if (was === undefined || was){ /* fresh or recovering */ }
    }
    // броим влизания в „очи": false -> true (или new -> true)
    const before = w.ghosts.map(g => prevEaten.get(g) === true);
    w.stepTick([botCode(w, 0)]);
    for (let i = 0; i < w.ghosts.length; i++){
      const g = w.ghosts[i];
      const now = g.eaten === true;
      const was = before[i] === true && prevEaten.get(g) === true;
      if (now && !(prevEaten.get(g) === true)){ eatenEvents++; }
      prevEaten.set(g, now);
    }
  }
  const pct = +(100 * (w.dots0 - w.dots.size) / w.dots0).toFixed(1);
  const hero = w.heroes[0];
  if (w.state === "win") wins++; else if (!hero.alive) dead++; else timeout++;
  console.log(JSON.stringify({ seed: s * 7919, state: w.state, tick: w.tick,
    pct, ghostsEaten: eatenEvents, score: hero.score, loopErr: w.loopErr || "" }));
}
console.log(`WIN=${wins} DEAD=${dead} TIMEOUT=${timeout}`);
