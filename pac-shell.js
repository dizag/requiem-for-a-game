"use strict";
/* pac-shell.js — СТЕЛО (само вход + рендер + loop).
   Физиката ЖИВЕЕ В pacman-core.js — общ файл за браузъра и node-тестовете
   (План 3.1). Този файл НЕ решава движението: той
   - зарежда ядрото и създава света (соло: seed по избор, после от лоби);
   - трупа реалното време и го консумира на ЦЯЛИ tick-ове по 50 ms (План
     3.2: край на дробните dt/ctMs стъпки);
   - превръща двата бутона в кодове за tick-а: 1=ляво, 2=дясно, 3=dbl 180°.
     Двойното натискане си остава САМО тук, във входния слой — ядрото вижда
     само код (правилото от v2: веригите от turn() на ботовете не са dbl).
   node харнесите зареждат pacman-core.js ПРЕЗ този скрипт (global.PacCore).
   Модулите са класически <script>-ове един след друг и споделят една
   обща лексикална област: редът на <script src> в HTML-а е част от
   интерфейса им. */

const W = 460, H = 640;
const CELL = 34;
const ANCHOR = { x: W / 2, y: 500 };
const S = 1000;                      // мащаб на ядрото: 1000 mc = 1 клетка
const TICK = 50;                     // ms на tick (= CORE.TICK_MS)
/* v3: целта е целият лабиринт, не разстояние — START_Y/WIN_DIST отпаднаха */
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]]; // N E S W

const CORE = (typeof PacCore !== "undefined") ? PacCore
           : (typeof globalThis !== "undefined" ? globalThis.PacCore : null);
if (!CORE) throw new Error("pacman-core.js не е зареден");

const el = id => (typeof document !== "undefined" && document.getElementById)
  ? document.getElementById(id) : null;