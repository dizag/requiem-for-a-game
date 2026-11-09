// debug-release.js — изолирана проверка на веригата на освобождаване
"use strict";
const fs = require("fs");
const { createWorld, SCALE } = require("./pacman-core.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");

// вариант А: точките изчезват по график, героите си живеят живота
const w = createWorld({ seed: 42, layout: MAP });
w.start();
const list = [...w.dots];
for (let t = 0; t < 700 && w.state === "play"; t++){
  if (t < list.length){ w.dots.delete(list[t]); w.dots.delete(list[list.length - 1 - t]); }
  const n0 = w.ghosts.length, q0 = w.spawnQueue.length;
  w.stepTick([0, 0]);
  if (w.ghosts.length !== n0 || w.spawnQueue.length !== q0)
    console.log(`т=${t} духове ${n0}->${w.ghosts.length}, опашка ${q0}->${w.spawnQueue.length}, обрани=${w.dots0 - w.dots.size}, героите=`,
      w.heroes.map(h => `${h.alive ? "жив" : "мъртъв"}@(${(h.x / SCALE).toFixed(0)},${(h.y / SCALE).toFixed(0)})`).join(" "));
}
console.log("край: състояние", w.state, "духове", w.ghosts.length, "обрани", w.dots0 - w.dots.size);
// кой е leader?
console.log("leader тест:", w.heroes.map(h => [h.alive, h.score]).join(" | "));
