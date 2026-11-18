"use strict";
/* pac-world.js — СВЕТЪТ: състоянието на лабиринта и неговото създаване.
   Тук живеят променливите, които мрежата и харнесът споделят (world, acc),
   и картите от mazes/*.txt. Физиката е в pacman-core.js — тук само се
   избира коя карта/seed/gъстота да получи createWorld. */

/* ---------- светът и входният слой ---------- */
let world = null, camA = 0;
let MAZE_ERR = "";                       // зареден ли е ?maze= (празно = ОК)
let pending = [];                    // изчакващи кодове за героя 0
let tapT = -9e9, tapDir = -99;
let acc = 0;                         // трупач на sim ms (loop + харнес)

/* Layout-карти (mazes/*.txt): ?maze=pacman или ?maze=<файл>.txt.
   Синхр. XHR + кеш: restart/harness не чакат отново; файлът е общ за
   всички играчи (един линк!). file:// блокира XHR → MAZE_ERR и мрежата
   НЕ тръгва — различен свят у двамата = десинхрон, по-добре банер. */
const MAZE_FILES = { pacman: "pacman-28x31.txt", weave: "weave-50x70.txt" };
// Декларация за сензора (Етап 2): какво е ТУК, resolve-нато до файл/dims.
// Релето слага mapId в bundle-а, watcher-ът го сравнява — тук стрингът
// влиза в join-а, за да се види несъвпадението ОЩЕ в чакалнята.
const MAPDECL = (() => {
  try {
    const q = new URLSearchParams(location.search);
    const mz = (q.get("maze") || "").trim().toLowerCase();
    const m = /^(\d{1,3})x(\d{1,3})$/i.exec(mz);
    if (m) return m[1] + "x" + m[2];
    if (/^[a-z0-9][a-z0-9._-]{0,31}$/.test(mz))
      return MAZE_FILES[mz] || (/\.(txt|lay)$/.test(mz) ? mz : mz + ".txt");
  } catch (e) {}
  return "";
})();
const LAYOUTS = {};                      // файл -> текст или null
function loadLayout(file){
  if (file in LAYOUTS) return LAYOUTS[file];
  let txt = null;
  try {
    if (typeof XMLHttpRequest === "function"){
      const xr = new XMLHttpRequest();
      xr.open("GET", "mazes/" + file, false);   // синхр. — малък файл
      xr.send();
      // the old core knows no T: a map's towers go to it as o (as
      // tools/maps.cjs oldCoreText; a ";" line is a comment)
      if (xr.status === 200 && xr.responseText) txt = xr.responseText.split("\n")
        .map(function (r){ return r.charAt(0) === ";" ? r : r.split("T").join("o"); }).join("\n");
    }
  } catch (e){ /* file:// или мъртъв сървър */ }
  LAYOUTS[file] = txt;
  return txt;
}

// rules = {mode, coolTicks} от стаята (welcome/bundle) — спец §3.7: режимът
// пътува като картата. Без rules (класика) опциите са СЪЩИТЕ като преди.
function newWorld(seed, nH, rules){
  const opts = {};
  MAZE_ERR = "";
  if (seed !== undefined) opts.seed = seed >>> 0;
  if (nH && nH > 1) opts.nHeroes = nH;
  if (rules && rules.mode) opts.mode = rules.mode;
  if (rules && rules.coolTicks) opts.coolTicks = rules.coolTicks;
  // ?maze=50x70 &dots=0.3 — променят формата/гъстотата. Ако ги ползвате,
  // пратете НА ВСИЧКИ ЕДИН и същ линк: различен параметър = различен свят!
  if (typeof location !== "undefined" && location.search){
    const q = new URLSearchParams(location.search);
    const mz = (q.get("maze") || "").trim().toLowerCase();
    const m = /^(\d{1,3})x(\d{1,3})$/i.exec(mz);
    if (m){ opts.cols = +m[1]; opts.rows = +m[2]; }
    else if (/^[a-z0-9][a-z0-9._-]{0,31}$/.test(mz)){
      const file = MAZE_FILES[mz] || (/\.(txt|lay)$/.test(mz) ? mz : mz + ".txt");
      const txt = loadLayout(file);
      if (txt) opts.layout = txt;
      else MAZE_ERR = "\"" + mz + "\" → mazes/" + file + " не е заредена";
    }
    const dv = parseFloat(q.get("dots"));
    if (dv > 0 && dv <= 1) opts.density = dv;
  }
  try { world = CORE.createWorld(opts); }
  catch (e){                           // счупен файл → генератор + видим банер
    opts.layout = undefined; MAZE_ERR = String(e.message || e);
    world = CORE.createWorld(opts);
  }
  camA = 0; pending = []; tapT = -9e9; tapDir = -99; acc = 0;
}
