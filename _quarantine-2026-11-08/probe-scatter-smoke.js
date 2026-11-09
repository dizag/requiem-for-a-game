//Smoke: проверка че w.sct се включва и духовете не са в chase-режим в прозореца.
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const w = createWorld({ seed: 42, layout: MAP });
w.start();
let sctOn = 0, chaseInSct = 0, seen = 0;
for (let t = 0; t < 2000 && w.state === "play"; t++){
  const before = w.ghosts.map(g => ({ x: g.x, y: g.y, rest: g.rest }));
  const inSct = (t % 600) >= 460;
  w.stepTick([0]);
  if (w.sct !== inSct){ console.log("SCT-MISMATCH tick", t, w.sct, inSct); break; }
  if (inSct){
    sctOn++;
    for (let i = 0; i < w.ghosts.length; i++){
      const g = w.ghosts[i];
      if (g.eaten) continue;
      seen++;
      if (g.rest > before[i].rest && before[i].rest <= 0) chaseInSct++; // нова паука = къс клон
    }
  }
}
console.log(JSON.stringify({ state: w.state, tick: w.tick, sctOn, seen, pauseInSct: chaseInSct, loopErr: w.loopErr || "" }));
// детерминизъм: два еднакви sveta, един и същ вход -> един и същ hash
const a = createWorld({ seed: 7, layout: MAP }); a.start();
const b = createWorld({ seed: 7, layout: MAP }); b.start();
let hA = 0, hB = 0;
for (let t = 0; t < 1300 && a.state === "play"; t++){
  a.stepTick([1]); b.stepTick([1]);
  hA = a.tickHash(); hB = b.tickHash();
}
console.log("determinism:", hA === hB ? "OK" : "FAIL " + hA + " vs " + hB, "| stateA=" + a.state, "| sct@" + (a.tick % 600) + "=" + a.sct);
