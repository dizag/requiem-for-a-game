// Диагностика 13: ВСЯКО повикване на advance() върху дух 0 — вход, target, клон, изход.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let s = html.match(/<script>([\s\S]*)<\/script>/)[1];

// замекя целия advance с версия, която логва (само дух 0)
const ADV_START = "function advance(m, dt, onCenter){";
const i0 = s.indexOf(ADV_START);
if (i0 < 0) throw new Error("advance-not-found");
const i1 = s.indexOf("\n}", i0);
const oldAdv = s.slice(i0, i1 + 2);
const newAdv = `function advance(m, dt, onCenter){
  const DBG = m === ghosts[0] && globalThis.__ADV && globalThis.__ADV.n < 4000;
  if (DBG) globalThis.__ADV.log.push(">> sub" + globalThis.__ADV.sub + " вход [" + m.x.toFixed(6) + "," + m.y.toFixed(6) + "] h=" + m.h + " dt=" + dt.toFixed(3) + " rest=" + m.rest);
  let r = _advInner(m, dt, onCenter, DBG);
  if (DBG) globalThis.__ADV.log.push("   изход [" + m.x.toFixed(6) + "," + m.y.toFixed(6) + "] h=" + m.h);
  return r;
}
function _advInner(m, dt, onCenter, DBG){`;
s = s.replace(oldAdv, newAdv + oldAdv.slice(ADV_START.length));
// брояч на subстъпки + вкарване на DBG отметки вътре:
s = s.replace("    clockTime += sub;", "    globalThis.__ADV && globalThis.__ADV.sub++; if (globalThis.__ADV) globalThis.__ADV.log.push(\"-- sub\" + globalThis.__ADV.sub);\n    clockTime += sub;");
// всяко clone-ване на advance-логики вътре: лог на клон
s = s.replace("      m.x = Math.round(m.x); m.y = Math.round(m.y);\n      dt -= 1e-6;\n      onCenter(m);\n      continue;",
              "      if (DBG) globalThis.__ADV.log.push(\"   EPSILON snap\");\n      m.x = Math.round(m.x); m.y = Math.round(m.y);\n      dt -= 1e-6;\n      onCenter(m);\n      continue;");
s = s.replace("    if (step < dist){\n      m.x += d[0] * step; m.y += d[1] * step;\n      break;\n    }",
              "    if (step < dist){\n      if (DBG) globalThis.__ADV.log.push(\"   ПРАВО target=(\" + tx + \",\" + ty + \") dist=\" + dist.toFixed(6));\n      m.x += d[0] * step; m.y += d[1] * step;\n      break;\n    }");
s = s.replace("    const x0 = m.x, y0 = m.y;\n    m.x = tx; m.y = ty;",
              "    const x0 = m.x, y0 = m.y;\n    if (DBG) globalThis.__ADV.log.push(\"   SNAP target=(\" + tx + \",\" + ty + \") dist=\" + dist.toFixed(6));\n    m.x = tx; m.y = ty;");
const window = {};
eval(s);
const P = window.__PAC;
P.init(1); P.start();
globalThis.__ADV = { n: 0, sub: 0, log: [] };
// спрях лог на 4000 реда, за да не е огромен
const err = P.step(20 * 9000);
const L = globalThis.__ADV.log;
console.log("err:", err || "няма", "| log редове:", L.length);
// изкарай само последните 60 реда преди края (нарушението е в края)
console.log(L.slice(-70).join("\n"));
