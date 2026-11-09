/* gate-integrity.js — обща инструментация за харнеси-тите за цялост на пътя
   (test-bot3.js, test-win.js). Рекалибриране 02.11.2026: гарелът мери
   ЦЯЛОСТ НА ПЪТЯ, не брой победи. Победите са INFO — бот, изгубил от
   духовете, е проблем на бот-политиката (задача 2), не на ядрото.

   Критерии за FAIL (ядрото е счупено):
   - badSeg:   неосов сегмент ИЛИ сегмент с край в стена (същият критерий
               като мръсните сегменти в стария test-bot3, само inline);
   - deadlock: >=200 последователни тика, в които НИТО ЕДИН жив актьор не
               мести позиция (умряла игра, не "заседнала от правилото");
   - stuck:    фиделно до stuck-audit.js — кандидат е актьор без отместване
               в опашните 200 тика (за герои: lastMove се обновява и при
               moving=false, т.е. лови се "седи с moving=true"); FAIL е само
               ако има ОТВОРЕНИ посоки и няма съотборник наблизо (<480).
               Джоб без изход и block от съотборник =правилото, не бъг;
   - loopErr:  ФАЗА-детекторът в ядрото е гръмнал.

   Анти-измама: ботовите игри НЕ ловят фазовия бъг (резултатите им са
   идентични стар/нов kernel). Задължителна canary секция = exact replay на
   10-те кейса на phase-audit (случаен вход): на стария kernel дават
   7..185 неосови сегмента. Гарел без canary е декорация, който минава
   и с развален kernel. */
const STALL = 200;   // праг deadlock (последователни тика без нито едно движение)
const WINDOW = 200;  // прозорец за "трайно спрян" актьор

// exact кейсовете (етикет, seed, nHeroes, maxTicks) на phase-audit.js
const CANARY = [
  ["N1", 11, 1, 2000], ["N1", 7, 1, 2000],
  ["N4", 1, 4, 3000], ["N4", 2, 4, 3000], ["N4", 3, 4, 3000],
  ["N4", 4, 4, 3000], ["N4", 5, 4, 3000], ["N4", 6, 4, 3000],
  ["N32", 7, 32, 1200], ["N32", 8, 32, 1200]
];

function canaryRng(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61, t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// същата кадрова плътност като phase-audit.makeFrame
function canaryFrame(rand, nHeroes){
  const f = [];
  for (let i = 0; i < nHeroes; i++){
    const r = rand();
    f.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
  }
  return f;
}

const S = 1000;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/* measureGame(w, cap, drive) — w.start() ТРЯБВА да е викнато преди това.
   drive(w) -> frame за тика (страничните ефекти, напр. setWant, са ОК).
   w.trace се заменя с inline-бродач: паметта е O(1), сегментите се броят
   дори при 200k тика. Връща {state, ticks, segs, badSeg, frozen, maxFrozen,
   dead, stuck[], loopErr}. */
function measureGame(w, cap, drive){
  const ctr = { segs: 0, badSeg: 0 };
  const cellOk = (x, y) => w.cell(Math.round(x / S), Math.round(y / S));
  w.trace = {
    push(s){
      ctr.segs++;
      if ((s[0] !== s[2] && s[1] !== s[3]) ||
          !cellOk(s[0], s[1]) || !cellOk(s[2], s[3])) ctr.badSeg++;
    }
  };
  const actors = () => {
    const a = [];
    for (const h of w.heroes) if (h.alive) a.push(h);
    for (const g of w.ghosts) a.push(g);
    return a;
  };
  const lastMove = new Map();   // актьор -> последен тик "докоснал е нещо"
  const prev = new Map();
  let frozen = 0, run = 0, maxFrozen = 0;
  while (w.state === "play" && w.tick < cap){
    prev.clear();
    for (const a of actors()) prev.set(a, [a.x, a.y, a.moving]);
    const frame = drive(w);
    w.stepTick(frame);
    if (w.state !== "play") break;
    let any = false;
    for (const [a, b] of prev){
      const posMoved = b[0] !== a.x || b[1] !== a.y;
      if (posMoved) any = true;   // deadlock = нула ОТМЕСТВАНИЯ (по позиция)
      // lastMove: фиделно до stuck-audit — при герой и !moving е "докоснато";
      // за духове флагът не важи (може да го нямат) → само позиция
      const touched = posMoved || (a.ci === undefined ? !b[2] : false);
      if (touched) lastMove.set(a, w.tick);
    }
    if (!any){ frozen++; if (++run > maxFrozen) maxFrozen = run; }
    else run = 0;
    if (maxFrozen >= STALL) break;      // deadlock — нататък е безсмислено
  }
  // ---- "трайно спрян" актьор: фиделна класификация на stuck-audit ----
  const stuck = [];
  if (w.state === "play" && w.tick > WINDOW){
    const cut = w.tick - WINDOW;
    for (const a of actors()){
      const lm = lastMove.get(a);
      if (lm !== undefined && lm >= cut) continue;    // мърдал е наскоро
      if (a.ci !== undefined){                          // дух
        if (a.eaten || a.rest > 0) continue;            // rest/eaten цикълът си е OK
        stuck.push({ id: "G" + a.ci, why: "ДУХ ЗАСЕДНАЛ",
                     lastMove: lm === undefined ? "никога" : lm });
        continue;
      }
      // тук героят е или "седи с moving=true", или никога не е мърдал от spawn-а.
      // Оригиналът броеше като бъг само "има свободна посока и не я взема"
      // (без съотборник наблизо); джоб без изход = INFO, block = правилото.
      const cx = Math.round(a.x / S), cy = Math.round(a.y / S);
      const atCenter = (a.x === cx * S && a.y === cy * S);
      const ax = Math.floor(a.x / S), ay = Math.floor(a.y / S);
      let open = 0;
      for (const d of DIRS){
        const nx = atCenter ? cx + d[0] : ax + d[0];
        const ny = atCenter ? cy + d[1] : ay + d[1];
        if (w.cell(nx, ny)) open++;
      }
      const allyNear = w.heroes.some(o => o !== a && o.alive &&
        Math.abs(o.x - a.x) < 480 && Math.abs(o.y - a.y) < 480);
      if (open > 0 && !allyNear){
        stuck.push({ id: "H" + a.id, why: "СПРЯН СЪС СВОБОДНА ПОСОКА",
                     open, lastMove: lm === undefined ? "никога" : lm });
      }
    }
  }
  return {
    state: w.state, ticks: w.tick, segs: ctr.segs, badSeg: ctr.badSeg,
    frozen, maxFrozen, dead: maxFrozen >= STALL, stuck,
    loopErr: w.loopErr || ""
  };
}

function integrityOk(m){
  return m.badSeg === 0 && !m.dead &&
         m.stuck.length === 0 && !m.loopErr;
}

module.exports = { measureGame, integrityOk, canaryRng, canaryFrame,
                   CANARY, STALL, WINDOW };
