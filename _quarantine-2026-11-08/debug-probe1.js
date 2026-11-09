// сонда: без бот — само наблюдение къде спира играчът
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
P.init(1); P.start();
let stuckAt = null;
let lastY = 1e9, still = 0;
for (let c = 0; c < 600; c++){
  const st = P.snap();
  if (st.state !== "play"){ console.log("state:", st.state, "при", st.x.toFixed(2), st.y.toFixed(2)); break; }
  const d = P.step(20);
  if (d){ console.log("ERR", d); break; }
  const st2 = P.snap();
  if (Math.abs(st2.y - st.y) < 0.05 && Math.abs(st2.x - st.x) < 0.05){
    still++;
    if (still === 1) console.log("СТОП ч=" + c, "x=" + st2.x.toFixed(3), "y=" + st2.y.toFixed(3),
      "h=" + st2.h, "mov=" + st2.moving, "пред=" + (st2.moving ? "движи се?" : "СПРЯЛ"));
    if (still > 25){ console.log("заседнал оконателно при", st2.x.toFixed(2), st2.y.toFixed(2)); break; }
  } else still = 0;
}
const st = P.snap();
console.log("край: state=" + st.state, "dist=" + st.dist.toFixed(1), "err=" + (P.err() || "няма"));
