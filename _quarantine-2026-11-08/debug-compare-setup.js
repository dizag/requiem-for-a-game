// Сравнение: старият advance (от преди днешния rewrite) срещу новия.
// Старият текст е възстановен точно какъвто беше в файла преди patch-а.
const OLD_ADV = `function advance(m, dt, onCenter){
  if (m.rest > 0){ m.rest -= dt; return; }
  let guard = 12;
  while (dt > 1e-9 && m.moving && guard-- > 0){
    const sp = 1 / ctMs();
    const step = sp * dt;
    const d = DIRS[m.h];
    let tx = m.x, ty = m.y;
    if (d[0] === 1) tx = Math.floor(m.x + 1e-9) + 1;
    else if (d[0] === -1) tx = Math.ceil(m.x - 1e-9) - 1;
    else if (d[1] === -1) ty = Math.ceil(m.y - 1e-9) - 1;
    else if (d[1] === 1) ty = Math.floor(m.y + 1e-9) + 1;
    const dist = Math.abs(tx - m.x) + Math.abs(ty - m.y);
    if (dist < 1e-9){
      m.x = Math.round(m.x); m.y = Math.round(m.y);
      dt -= 1e-6;
      onCenter(m);
      continue;
    }
    if (step < dist){
      m.x += d[0] * step; m.y += d[1] * step;
      break;
    }
    const x0 = m.x, y0 = m.y;
    m.x = tx; m.y = ty;
    dt -= dist * ctMs();
    if (TRACE) TRACE.push([x0, y0, tx, ty, m === player ? 0 : 1]);
    onCenter(m);
  }
}`;
const fs = require("fs");
const path = __dirname + "/pacman-scroll-maze.html";
let html = fs.readFileSync(path, "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
// намирам НАЧИНА и края на текущия advance и го замествам със стария
const i0 = script.indexOf("function advance(m, dt, onCenter){");
const i1 = script.indexOf("\n}", i0);
const cur = script.slice(i0, i1 + 2);
const isOld = cur.includes("const sp = 1 / ctMs()");
console.log(isOld ? "ВНИМАНИЕ: файлът ВЕЧЕ е със стария advance — няма смисъл" : "подменям с OLD");
if (isOld) process.exit(0);
const variant = script.slice(0, i0) + OLD_ADV + script.slice(i1 + 2);
fs.writeFileSync(__dirname + "/_old_variant.js", variant);
console.log("направен вариант; сега го тествам...");
