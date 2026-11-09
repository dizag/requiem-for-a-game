// probe-balance8.js — самотест на default арената с ПО-СИЛНИЯ бот (bot3 v6).
// Факт от 06.11: bot2 е от ерата на ФИКСИРАНИТЕ карти и не umее джобовете
// на генератора — не е тест за трудност. Bot3 v6 е калибриран ПРАВО върху
// генератора. Ако и той не може, тогава арената е твърда.
// соло = makeBot (hero 0); дуо = botCode2×2 (умее N).
"use strict";
const { createWorld } = require("./pacman-core.js");
const { makeBot } = require("./test-bot3.js");
const { botCode2 } = require("./probe-bot2.js");
const MAXT = +(process.env.MAXT || 25000);
const SEEDS = +(process.env.SEEDS || 20);

function run(label, N, mkBots) {
  let wins = 0, dead = 0, to = 0, pctSum = 0, tSum = 0;
  const lines = [];
  for (let s = 1; s <= SEEDS; s++) {
    const w = createWorld({ seed: s * 7919, nHeroes: N });
    w.start();
    const bots = mkBots(w);
    let t = 0;
    while (w.state === "play" && t < MAXT) {
      const frame = [];
      for (let i = 0; i < N; i++) frame.push(bots[i]() | 0);
      w.stepTick(frame);
      t++;
    }
    const pct = 100 * (w.dots0 - w.dots.size) / w.dots0;
    pctSum += pct; tSum += t;
    if (w.state === "win") wins++;
    else if (!w.heroes.some(h => h.alive)) dead++;
    else to++;
    lines.push("  s" + s + " " + w.state + " t=" + t + " dots0=" + w.dots0 +
               " pct=" + pct.toFixed(1) + (w.loopErr ? " LOOP:" + w.loopErr : ""));
  }
  console.log(label + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to +
              " avgPct=" + (pctSum / SEEDS).toFixed(1) + " avgT=" + (tSum / SEEDS | 0));
  for (const l of lines) console.log(l);
}

if (!process.env.DUO_ONLY) run("SOLO bot3 v6", 1, (w) => [makeBot(w)]);
run("DUO bot2 x2", 2, (w) => [ () => botCode2(w, 0), () => botCode2(w, 1) ]);
