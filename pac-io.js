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

/* ЕДИНСТВЕНИЯТ изход от мрежата: освободи седалката (leave) + махни
   ?room/?seat и презареди. Ползва го и бутонът (pac-keys), и автоматичният
   изход 8 s след като ме изядат (pac-loop). Ако ?room останеше в линка,
   презареждането ме връщаше в стаята — буторът ставаше примка. */
function netExit(){
  if (!NET) return;
  if (NET.ws && NET.ws.readyState === 1 && !NET.dead){
    try { NET.ws.send(JSON.stringify({ t: "leave" })); } catch (e){}
  }
  let href = null;
  try {
    if (location.search){
      const q = new URLSearchParams(location.search);
      q.delete("room"); q.delete("seat");
      const s = q.toString();
      href = location.pathname + (s ? "?" + s : "");
    }
  } catch (e2){ href = null; }
  if (href !== null && location.replace) location.replace(href);
  else location.reload();
}

/* Еднократен сигнал за смърт: два низходящи тона. Без audio поддръжката
   мълчи — не бива да чупи кадъра. */
function deathBeep(){
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = window.__ac || (window.__ac = new AC());
    if (ac.state === "suspended") ac.resume();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(392, ac.currentTime);
    o.frequency.setValueAtTime(247, ac.currentTime + 0.18);
    g.gain.setValueAtTime(0.06, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.5);
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + 0.55);
  } catch (e){}
}
