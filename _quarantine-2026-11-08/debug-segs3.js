// Диагностика 3: инструментираме advance(), за да хванем МОМЕНТА и МЕХАНИЗМА
// на навлизане в стена — записваме предишната позиция преди всяко движение.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];

// мястото на движение в advance:
const MOVE = `    if (dist < 1e-9 || step < dist){
      m.x += d[0] * step; m.y += d[1] * step;
      break;
    }`;
if (!script.includes(MOVE)){ console.log("MOVE-not-found"); process.exit(1); }
const INSTR = `    if (dist < 1e-9 || step < dist){
      const _px = m.x, _py = m.y;
      m.x += d[0] * step; m.y += d[1] * step;
      if (globalThis.__CHK) globalThis.__CHK(m, _px, _py, dist, step, "cont", m === player ? "ПАКМАН" : "ДУХ");
      break;
    }`;
let s2 = script.replace(MOVE, INSTR);
// и snaps-branchn: след m.x=tx;m.y=ty
const SNAP = `    const x0 = m.x, y0 = m.y;
    m.x = tx; m.y = ty;`;
if (!s2.includes(SNAP)){ console.log("SNAP-not-found"); process.exit(1); }
s2 = s2.replace(SNAP, `    const x0 = m.x, y0 = m.y;
    m.x = tx; m.y = ty;
    if (globalThis.__CHK) globalThis.__CHK(m, x0, y0, dist, step, "snap");`);

const window = {};
const log = [];
globalThis.__CHK = null;
eval(s2);
const P = window.__PAC;

// след всяко движение: ако закръглената клетка е СТАНАЛА стена -> запис
P.init(14);
P.start();
let violations = 0;
for (let c = 0; c < 400 && violations < 3; c++){
  globalThis.__CHK = (m, px, py, dist, step, kind, who) => {
    if (P.cell(px, py) && !P.cell(m.x, m.y)){
      violations++;
      console.log(`\nНАРУШЕНИЕ ${violations}: ${who} ${kind} ` +
        `от [${px.toFixed(4)},${py.toFixed(4)}] -> [${m.x.toFixed(4)},${m.y.toFixed(4)}] ` +
        `h=${m.h} dist=${dist.toFixed(5)} step=${step.toFixed(5)} cellEnd=` +
        (P.cell(Math.round(m.x), Math.round(m.y)) ? "open" : "WALL") +
        ` cellStart=` + (P.cell(Math.round(px), Math.round(py)) ? "open" : "WALL"));
      // редовете на матрицата около
      const ry = Math.round(m.y);
      for (const yy of [ry-1, ry, ry+1]){
        let r = ""; for (let x = 0; x < 15; x++) r += P.cell(x, yy) ? "." : "#";
        console.log("  ред " + yy + ": " + r);
      }
    }
  };
  P.step(20);
}
console.log("\nviolations:", violations);
