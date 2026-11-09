// _gate-check.js — временно: sanity на gate-integrity върху 2-та core-а.
// Очакване: pacman-core.js = всички OK; _core_old.js = canary секцията Червена.
const CORE = process.argv[2] || "pacman-core.js";
const { createWorld } = require("./" + CORE);
const { measureGame, integrityOk, canaryRng, canaryFrame, CANARY } =
  require("./gate-integrity.js");
console.log("### core = " + CORE);
let bad = 0;
for (const [label, seed, n, budget] of CANARY){
  const w = createWorld({ seed, nHeroes: n });
  w.start();
  const rand = canaryRng(seed * 7 + n);
  const t0 = Date.now();
  const m = measureGame(w, budget, () => canaryFrame(rand, n));
  const ok = integrityOk(m);
  if (!ok) bad++;
  console.log(`${label} s${seed} N=${n} ${ok ? "OK  " : "FAIL"} ` +
    `segs=${m.segs} bad=${m.badSeg} dead=${m.dead ? "YES(" + m.maxFrozen + ")" : "no"} ` +
    `stuck=${JSON.stringify(m.stuck)} loop=${m.loopErr || "-"} ` +
    `${m.state}@${m.ticks}t ${Date.now() - t0}ms`);
}
console.log(bad ? `=> ${bad} кейса с проблем` : "=> чисто");
