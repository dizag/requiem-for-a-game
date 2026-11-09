// Smoke за рендера (само node): мини-картата с духове, без браузър.
// Пускаме render() два пъти с фалшив canvas; духът е 4 реда ЗАД играча
// (в стария прозорец от 25 реда напред той не се виждаше никога).
const fs = require("fs");
globalThis.PacCore = require(__dirname + "/pacman-core.js");
// Страничният скрипт е външен (pac-*. модули, 8 ное 2026): четем ги по
// <script src> в реда на зареждане, както браузъра. Трите библиотеки вече
// са през require и НЕ влизат в конкатенацията. При останал плътен
// <script> (старата структура) падаме назад към старото теглене.
function pageScript(dir){
  const html = fs.readFileSync(dir + "/pacman-scroll-maze.html", "utf8");
  const LIBS = ["pacman-core.js", "net-lockstep.js", "net-catchup.js"];
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const only = srcs.filter(f => !LIBS.includes(f));
  if (only.length)
    return only.map(f => fs.readFileSync(dir + "/" + f, "utf8")).join("\n");
  return html.match(/<script>([\s\S]*)<\/script>/)[1];
}
const script = pageScript(__dirname);
let rects = 0;
const styles = [];
const ctx = new Proxy({}, {
  get(t, k){
    if (k === "fillRect") return () => { rects++; };
    if (k in t) return t[k];
    return () => {};
  },
  set(t, k, v){ if (k === "fillStyle") styles.push(v); t[k] = v; return true; }
});
const canvas = { getContext: () => ctx, width: 420, height: 740,
                 addEventListener: () => {} };
globalThis.document = {
  getElementById: id => id === "cv" ? canvas : null,
  addEventListener: () => {}
};
globalThis.window = {};
eval(script + "\n;globalThis.__r = render;");
const P = globalThis.window.__PAC;
P.init(1); P.start(); P.step(20000);            // духове да се раждат и гонят
if (!P.ghostsRaw().length){ console.log("FAIL: няма духове"); process.exit(1); }
let st = P.snap();
P.ghostSet(0, Math.round(st.x), Math.round(st.y) + 4, 2, 0);  // 4 реда зад мен
try { globalThis.__r(16); globalThis.__r(16); }
catch (e){ console.log("FAIL: render: " + e.stack); process.exit(1); }
const red = styles.filter(s => s === "#ff4040").length;
if (red < 2){
  console.log("FAIL: духът не се рисувa (червен плънки: " + red + ")");
  process.exit(1);
}
console.log("render smoke OK: fillRects=" + rects + ", червени плънки=" + red);
