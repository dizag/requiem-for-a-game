// _cal-probe.js — калибрационен сондаж (еднократен инструмент, не гарел).
// Мерки по игра: неосови сегменти (trace), глобално-замръзнали тикове
// (НИТО ЕДИН жив актьор не мести позиция), най-дълга такава поредица,
// замръзнали тикове само-по-герои (за сравнение с phase-audit).
// Употреба: node _cal-probe.js <core> <section:rand|win>
const CORE = process.argv[2] || "pacman-core.js";
const SECTION = process.argv[3] || "rand";
const { createWorld } = require("./" + CORE);
const { botCode } = require("./test-win.js");
const S = 1000;

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61, t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// същият rng като на phase-audit (внимавай: тук npmul е с ДВА аргумента?)
function rng2(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61, t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function measure(label, w, drive) {
  const t0 = Date.now();
  let frozen = 0, run = 0, maxRun = 0, heroFrozen = 0;
  const prev = new Map();
  while (w.state === "play" && w.tick < (process.env.MAXT ? +process.env.MAXT : 200000)) {
    for (const h of w.heroes) if (h.alive) prev.set("H" + h.id, h.x * 4194304 + h.y);
    for (const g of w.ghosts) prev.set("G" + g.ci, g.x * 4194304 + g.y);
    const frame = drive(w);
    w.stepTick(frame);
    let anyMove = false, heroMove = false;
    for (const h of w.heroes) {
      if (!h.alive) continue;
      if (prev.get("H" + h.id) !== h.x * 4194304 + h.y) { anyMove = true; heroMove = true; }
    }
    for (const g of w.ghosts) {
      if (prev.get("G" + g.ci) !== g.x * 4194304 + g.y) anyMove = true;
    }
    if (!anyMove) { frozen++; run++; if (run > maxRun) maxRun = run; } else run = 0;
    if (!heroMove) heroFrozen++;
  }
  let nonAxis = 0, segs = 0;
  for (const s of w.trace) { segs++; if (s[0] !== s[2] && s[1] !== s[3]) nonAxis++; }
  console.log(`${label} @tick${w.tick} ${w.state}: segs=${segs} nonAxis=${nonAxis} ` +
    `frozenAll=${frozen} maxRun=${maxRun} heroFrozen=${heroFrozen} loopErr=${w.loopErr || "-"} ` +
    `${Date.now() - t0}ms`);
  return nonAxis || maxRun;
}

let bad = 0, n = 0;
if (SECTION === "rand") {
  // съвите 10 кейса + съвия rng като phase-audit, за директно сравнение
  const cases = [
    ["N1", 11, 1, 2000], ["N1", 7, 1, 2000],
    ["N4", 1, 4, 3000], ["N4", 2, 4, 3000], ["N4", 3, 4, 3000],
    ["N4", 4, 4, 3000], ["N4", 5, 4, 3000], ["N4", 6, 4, 3000],
    ["N32", 7, 32, 1200], ["N32", 8, 32, 1200]
  ];
  for (const [l, s, nh, mt] of cases) {
    const w = createWorld({ seed: s, nHeroes: nh });
    w.trace = [];
    w.start();
    const rand = rng2(s * 7 + nh);
    if (!measure(l + " seed" + s + " N=" + nh, w, () => {
      const f = [];
      for (let i = 0; i < nh; i++) { const r = rand(); f.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0); }
      return f;
    })) { } else bad++;
    n++;
  }
} else if (SECTION === "win") {
  for (let s = 1; s <= 12; s++) {
    const w = createWorld({ seed: s * 7919, nHeroes: 1 });
    w.trace = [];
    w.start();
    if (measure("win seed" + s * 7919, w, () => [botCode(w, 0)])) bad++;
    n++;
  }
} else if (SECTION === "bot3") {
  // бърз пресен копир на bot3 политиката за целите на сондажа
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let seed = 1; seed <= 20; seed++) {
    const w = createWorld({ seed });
    w.trace = [];
    w.start();
    // gradient
    const dist = new Map(); dist.set(7 + ",30", 0);
    let fr = [[7, 30]];
    for (let d = 0; d < 600 && fr.length; d++) {
      const nx = [];
      for (const [x, y] of fr) for (const [dx, dy] of DIRS) {
        const a = x + dx, b = y + dy;
        if (!dist.has(a + "," + b) && w.cell(a, b)) { dist.set(a + "," + b, d + 1); nx.push([a, b]); }
      }
      fr = nx;
    }
    let lastD = null, sinceD = 0;
    if (measure("bot3 seed" + seed, w, () => {
      const st = w.heroes[0];
      if (st.alive) {
        const x = st.x / S, y = st.y / S;
        const cx = Math.round(x), cy = Math.round(y);
        let gh = null, gd = 99;
        for (const g of w.ghosts) {
          const d = Math.hypot(g.x / S - x, g.y / S - y);
          if (d < gd) { gd = d; gh = g; }
        }
        const cands = [];
        for (let i = 0; i < 4; i++) if (w.cell(cx + DIRS[i][0], cy + DIRS[i][1])) cands.push(i);
        if (cands.length) {
          const h = st.h;
          const danger = gh && gd <= 4.5 &&
            (Math.abs(gh.x / S - x) < 0.6 || Math.abs(gh.y / S - y) < 0.6);
          let D;
          sinceD++;
          if (danger) {
            let bv = -1e9;
            for (const i of cands) {
              const d = DIRS[i];
              const gDist = Math.abs(x + d[0] - gh.x / S) + Math.abs(y + d[1] - gh.y / S);
              const fV = dist.get((cx + d[0]) + "," + (cy + d[1])) ?? 99;
              let v = gDist - 0.75 * fV;
              if (i === (h + 2) % 4) v -= 2.0;
              if (v > bv) { bv = v; D = i; }
            }
          } else {
            const tryList = cands.filter(i => i !== (h + 2) % 4);
            const list = tryList.length ? tryList : cands;
            let bv = 1e9;
            for (const i of list) {
              const d = DIRS[i];
              const f = dist.get((cx + d[0]) + "," + (cy + d[1]));
              if (f === undefined) continue;
              let v = f;
              if (i === h) v -= 0.45;
              if (Math.abs(d[0])) v += 0.25;
              if (v < bv) { bv = v; D = i; }
            }
            if (D === undefined) D = h;
          }
          if (D !== lastD && sinceD < 8 && lastD !== null && cands.includes(lastD) && !danger) D = lastD;
          if (D !== lastD) { lastD = D; sinceD = 0; }
          w.setWant(0, D);
          return [0]; // кадрите не използват want-а; bot3 пише директно
        }
      }
      return [0];
    })) bad++;
    n++;
  }
}
console.log(`### ${CORE} ${SECTION}: проблемни игри ${bad}/${n}`);
