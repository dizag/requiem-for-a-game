"use strict";
/* pac-io.js — КОНТРОЛЕРЪТ НА ГЕРОЯ: старт/рестарт, завой с dbl-детекция,
   консумация на sim време на цели tick-ове. Дръжките (клавиши/бутони) са
   в pac-keys.js; тук е логиката под тях. Мрежовият запис минава през
   NET.ls.press (запис с delay), соло — през опашката pending. */
function startGame(){
  if (NET){ if (NET.dead || NET.watch) location.reload(); return; }  // мрежа: R = нова игра
  if (world.state === "over" || world.state === "win") newWorld();
  world.start();
}

function tapTurn(dir){
  if (world.state !== "play"){ openEndMenu(); return; }
  const gap = world.simMs - tapT;    // часовникът НА СИМУЛАЦИЯТА, не Date.now
  const dbl = (gap >= 0 && gap < 350 && tapDir === dir);
  tapT = world.simMs; tapDir = dir;
  const code = dbl ? 3 : (dir < 0 ? 1 : 2);
  if (NET && NET.ls){ NET.ls.press(code); return; }   // мрежа: запис с delay
  if (dbl) pending = [3];            // замества записа: незабавен обрат
  else if (pending.length < 8) pending.push(dir < 0 ? 1 : 2);
}

/* Консумирай ЦЯЛОТО sim време на цели tick-ове. Един код на tick —
   човешката ръка не натиска 20 пъти в секунда; опашката пази реда. */
function runSim(ms){
  acc += ms;
  while (acc >= TICK && world.state === "play"){
    acc -= TICK;
    const code = pending.length ? pending.shift() : 0;
    world.stepTick([code]);
  }
  if (world.state !== "play"){ pending = []; acc = 0; }
  return world.loopErr;
}
