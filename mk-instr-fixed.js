// mk-instr-fixed.js -> _instr_fixed.js: инструментираният СТАРИЯТ core, но с
// фиксирания resumeCheck. Единствената разлика before/after = фикс-ът.
const fs = require("fs");
const instr = fs.readFileSync(__dirname + "/_instr_core.js", "utf8");
const fixed = fs.readFileSync(__dirname + "/pacman-core.js", "utf8");

const iStart = instr.indexOf("  function resumeCheck(h){");
const iEnd = instr.indexOf("\n  }\n", iStart) + 5;
const fStart = fixed.indexOf("  function resumeCheck(h){");
const fEnd = fixed.indexOf("\n  }\n", fStart) + 5;
if (iStart < 0 || fStart < 0) { console.log("ANCHOR LOST"); process.exit(1); }
if (!fixed.slice(fStart, fEnd).includes("ИЗВЪН центъра")){
  console.log("фикс-ът липсва в pacman-core.js — спри"); process.exit(1);
}
const out = instr.slice(0, iStart) + fixed.slice(fStart, fEnd) + instr.slice(iEnd);
fs.writeFileSync(__dirname + "/_instr_fixed.js", out);
console.log("направен _instr_fixed.js (" + out.length + " бая)");