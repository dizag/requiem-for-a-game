"use strict";
/* pac-loop.js — ГЛАВНИЯТ ЦИКЪЛ и поддръжката на връзката на заден план:
   създаването на света при зареждане, директен старт от линка ?room=,
   помпите на реалното време и паузата при скрит таб. */

/* ---------- главен цикъл: REAL time → цели tick-ове ==================
   Ако rAF замре (shadow tab), watchdog на setInterval помпа на всеки
   40 ms. Засечка не променя света: натрупаното време влиза като същите
   50 ms tick-ове, каквито и тестите пускат. */
let DEATH_AT = 0, DEATH_TXT = null;   // pumpFrame ги пълни, render ги чете
let CQ_WIN_AT = 0;   // conquest: кога е видяна победата (менюто — веднъж, след 2.5 s)

newWorld();
if (MAZE_ERR)          // solo file:// или 404: банерът се вижда, не тишина
  netStatus("MAP NOT LOADED: " + MAZE_ERR + " — run it through net-server (http)");
// Зареждане: модалът Е веднага (преди трябваше скрол до бутона на телефона).
/* Етап B вход: ?room=CODE пуска мрежата директно от линка, без модал;
   ?seat=N = resume на увиснала/освободена седалка (BACK). Линкът е ОБЩ
   за всички — ако стаята е с фиксирана карта, ?maze= тоже трябва да има
   (различен свят = банер по mapId, не тих десинхрон). На file:// няма
   реле — модал като преди. Без параметри = нищо не се променя. */
const URL_NET = (() => {
  try {
    if (typeof location === "undefined" || !location.search ||
        location.protocol === "file:") return null;
    const q = new URLSearchParams(location.search);
    const code = (q.get("room") || "").trim().toUpperCase();
    if (!code) return null;
    const seat = parseInt(q.get("seat"), 10);
    return { code: code,
             opts: (Number.isInteger(seat) && seat >= 0 && seat < 16)
                   ? { resumeSeat: seat } : null };
  } catch (e){ return null; }
})();
if (typeof document !== "undefined" && el("menu") &&
    typeof location !== "undefined" && location.protocol !== "file:"){
  if (URL_NET){
    // СЪЩИят resume/join път, който харнесът ползва през __open. Светът
    // го идва от bundle-а (resume) или от welcome (join); дотогава
    // runNet стои на мира (ls = null), помпата бърса напразно.
    netStart(URL_NET.code, null, URL_NET.opts || {});
  } else openMenu();
}
/* Resume-ът НЯМА дисково паметене (DESIGN-layers-v2): самоличността е
   в паметта на таблицата (CID + NET.seat). Презаредена страница е нов
   посетител; спрялата връзка без reload се възстановява сама (onclose). */
if (typeof document !== "undefined" && document.addEventListener){
  if (typeof requestAnimationFrame === "function" &&
      typeof performance !== "undefined" && performance.now){
    let prev = performance.now(), lastFrameWall = prev, lastT = prev;
    function pumpFrame(dt){
      try { (NET ? runNet : runSim)(Math.min(250, dt)); render(dt); }
      catch (e){ world.loopErr = String(e && e.stack || e); }  // жив sim
      // Убиха ме / излязох: пука модалът за избор (само при преход към
      // край — не всяка frame). Мъртъв NET: същото, но директно списък.
      // Завладяване: "cool" (провален опит) НЕ отваря менюто — светът сам
      // се нулира. Победата го отваря веднъж, 2.5 s след THE MAZE IS YOURS,
      // за да се види надписът (после клавиш/бутон го отваря отново).
      if (world.cq && world.state === "win"){
        if (!CQ_WIN_AT) CQ_WIN_AT = Date.now();
        else if (CQ_WIN_AT > 0 && Date.now() - CQ_WIN_AT > 2500){
          CQ_WIN_AT = -1; openEndMenu();
        }
      } else {
        CQ_WIN_AT = 0;
        if (world.state === "over" || world.state === "win") openEndMenu();
      }
      /* Моят герой е мъртъв, но рундът живее (убийците си играят). До
         11.11 екранът мълчеше: трупа изчезваше, а играчът дрънкаше
         клавиши в празното. Сега: сив труп + надпис (render чете
         DEATH_TXT) + бипване; при жива мрежа — след 8 s сам netExit:
         седалката се освобождава, а не виси окупирана от труп. */
      if (world.state === "play" && typeof HERO === "number"){
        const mh = world.heroes[HERO];
        // поемател преди BACK: героят чака възкресение, не е изяден
        const reviving = !!(NET && NET.ls && NET.ls.reviving &&
                            NET.ls.reviving(world.tick));
        if (mh && !mh.alive && !reviving){
          if (!DEATH_AT){
            DEATH_AT = Date.now();
            deathBeep();
            DEATH_TXT = "ЗАГИБНАХТЕ ОТ " + (mh.deadTo || "НЕЩО");
          } else if (NET && !NET.watch && !NET.dead &&
                     Date.now() - DEATH_AT > 8000) netExit();
        } else if (mh && DEATH_AT){ DEATH_AT = 0; DEATH_TXT = null; }
      }
    }
    (function raf(){
      requestAnimationFrame(t => {
        lastFrameWall = performance.now();
        const dt = Math.min(100, Math.max(0, t - prev)); prev = t;
        pumpFrame(dt);
        raf();
      });
    })();
    setInterval(() => {
      const now = performance.now();
      if (now - lastFrameWall > 600){
        lastFrameWall = now;
        const dt = Math.min(100, now - lastT) || 40;
        lastT = now;
        pumpFrame(dt);
      }
    }, 40);
  }
}

/* ---------- скрит таб = пауза, не мрежова грешка =========================
   Фоновият таб в Chrome се забавя (rAF спира, таймерите се режат). Затова
   помпите там стоят, а на противника пращаме 'p' keepalive на всеки 2 s:
   той чака (общата пауза важи до 60 s), вместо да обяви прекъсване. ---------- */
if (typeof document !== "undefined" && document.addEventListener){
  let keepT = 0;
  document.addEventListener("visibilitychange", () => {
    if (!NET || NET.dead || !NET.ls) return;
    if (document.hidden){
      NET.hiddenAt = Date.now();
      netSend({ t: "p", on: 1, src: NET.ls.me });
      // Таймерът живее САМО докато табът е скрит. На зареждане няма таймер:
      // иначе node харнесите (test-render-smoke) не могат да приключат, а
      // един висящ event loop е по-скъп от един keepalive.
      if (!keepT) keepT = setInterval(() => {
        if (document.hidden === false || !NET || NET.dead || !NET.ls){
          clearInterval(keepT); keepT = 0; return;
        }
        netSend({ t: "p", on: 1, src: NET.ls.me });
      }, 2000);
      return;
    }
    if (keepT){ clearInterval(keepT); keepT = 0; }
    const gap = Date.now() - (NET.hiddenAt || 0);
    if (gap > NET.ls.deadMs){
      // Духане на буферни тика срещу вече мъртъв противник е само илюзия, че
      // играем. След 10 s без наши входове мачът е приключил — казваме го.
      netDead("ПРОТИВНИКЪТ Е СПРЯЛ (бил си на пауза " +
              (gap / 1000).toFixed(0) + " s) — R за нова");
      return;
    }
    netSend({ t: "p", on: 0, src: NET.ls.me });
    NET.waiting = false; NET.stalled = false;
  });
}
