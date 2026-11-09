// сонда 2: печатам ВСЕКИ итерация на while в advance за първите ~3 хапки
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const window = {};
const head = `
globalThis.__LOG = [];
function ldump(s){ if (globalThis.__LOG && globalThis.__LOG.length < 500) globalThis.__LOG.push(s); }
`;
// вади Script-a и замества advance с логваща версия
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const i0 = script.indexOf("function advance(m, dt, onCenter){");
const i1 = script.indexOf("\n}", i0);
const orig = script.slice(i0, i1 + 2);
const wrapped = `
const _advInner = function${orig.slice("function advance".length)};
function advance(m, dt, onCenter){
  let n = 0;
  while (dt > 1e-9 && m.moving && n++ < 60){
    const before = "x=" + m.x.toFixed(4) + " y=" + m.y.toFixed(4) + " h=" + m.h + " mov=" + m.moving + " dt=" + dt.toFixed(4);
    const dt0 = dt;
    _advInner(m, dt, onCenter);
    ldump(before + " -> x=" + m.x.toFixed(4) + " y=" + m.y.toFixed(4) + " h=" + m.h + " mov=" + m.moving + " dtост=" + dt.toFixed(4));
    if (Math.abs(dt - dt0) < 1e-12 && m.moving){ ldump(">>> CLЪЧ: dt не се консумира, движещ се!"); break; }
  }
}
`.replace(/^\n/, "");
script = script.slice(0, i0) + wrapped + script.slice(i1 + 2);
eval(head + script);
const P = window.__PAC;
P.init(1); P.start();
for (let c = 0; c < 4; c++){
  globalThis.__LOG = [];
  const err = P.step(20);
  console.log("--- ч " + c + " " + (err || ""));
  console.log(globalThis.__LOG.join("\n"));
  if (err) break;
}
