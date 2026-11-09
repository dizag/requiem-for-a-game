// test-loopback.js — ГАТЕЛ 3 (стъпка 1.4): lockstep layer с in-process
// "мрежа" ВЪРХУ v3 ядрото. АСИНХРОННИ sender-driven сесии с input-delay
// конвейер 3 тикъра (входа за T тръгва по мрежата, докато светът още е на
// T-3; първите 3 тикъра идват с "броене"-буфер). Строгият lockstep изисква
// ВСИЧКИ входове за тикъра, преди някой да стъпи. Lag/jitter/spike само
// забавят темпото — нулева дивергенция. При ЗАГУБА на кадър — общ ЧИСТ
// СТАЛ, никога тих продължен свят с липсващи входове.
const { createWorld } = require("./pacman-core.js");

const TICK_CAP = 30000; // v3: BLOCK-ът играчите удължи игрите — старият 2508 не стигаше (probe-length: до 22.9k)
const ROUND_CAP = 30000;
const D = 3;                      // input delay в тикъри (= 150 ms буфер)

function prng(seed){
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function scenario(label, seed, N, opts){
  opts = opts || {};
  const lagBase = opts.lagBase === undefined ? 1 : opts.lagBase;
  const spike = opts.spike || null;              // {from,to,add}
  const drops = opts.drops || [];                // от,до,tick тройки
  const expectStall = !!opts.expectStall;

  const rnd = prng(seed * 977 + N);
  const lagOf = (a, b) => {
    let l = lagBase + (rnd() < 0.5 ? 1 : 0);
    if (spike && spike.from === a && spike.to === b) l += spike.add;
    return l;
  };
  const lostSet = new Set();
  for (let i = 0; i < drops.length; i += 3)
    lostSet.add(drops[i] + ">" + drops[i+1] + "@" + drops[i+2]);

  // входен timeline: "решенията на играчите", генерирани офлайн
  const irnd = prng(seed * 31 + N);
  const timeline = [];
  for (let t = 0; t < TICK_CAP + 8; t++){
    const row = [];
    for (let p = 0; p < N; p++){
      const r = irnd();
      row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
    }
    timeline.push(row);
  }

  const worlds = [], boxes = [], applied = [], stuck = [], sentUpTo = [];
  for (let i = 0; i < N; i++){
    const w = createWorld({ seed, nHeroes: N });
    w.start();
    worlds.push(w);
    boxes.push(new Map());                  // "tick,from" -> code
    applied.push([]);
    stuck.push(false);
    sentUpTo.push(-1);
  }
  // "броене" преди старта: входите за първите D тикъра вече са в кутиите
  for (let T = 0; T < D; T++)
    for (let s = 0; s < N; s++)
      for (let p = 0; p < N; p++)
        if (p !== s) boxes[s].set(T + "," + p, timeline[T][p]);

  const inflight = [];                      // {due,to,tick,from}
  let rounds = 0, anyWait = false, maxLead = 0;

  for (rounds = 0; rounds < ROUND_CAP; rounds++){
    for (let i = inflight.length - 1; i >= 0; i--){
      const m = inflight[i];
      if (m.due <= rounds){
        boxes[m.to].set(m.tick + "," + m.from, timeline[m.tick][m.from]);
        inflight.splice(i, 1);
      }
    }
    let progressed = false;
    for (let k = 0; k < N; k++){
      const s = (rounds + k) % N;           // ротация: без фаворити
      const w = worlds[s];
      if (w.state !== "play" || stuck[s]) continue;
      let steps = 0;
      while (w.state === "play" && steps < 6 && !stuck[s]){
        const T = w.tick;
        if (T >= timeline.length){ stuck[s] = true; break; } // бюджетът на тестовете свърши — честен стал, не crash
        const frame = new Array(N).fill(-1);
        frame[s] = timeline[T][s];          // моят вход: готов локално
        let missing = 0;
        for (let p = 0; p < N; p++){
          if (p === s) continue;
          const got = boxes[s].get(T + "," + p);
          if (got === undefined){ missing++; continue; }
          frame[p] = got;
        }
        if (missing > 0){
          anyWait = true;
          // ЧИСТ СТАЛ при истинска загуба: липсващ вход, НИЩО в полет го
          // не носи и изпращачът 이미 е минал T+D (трябваше да е пратен)
          let starved = true;
          for (const m of inflight){
            if (m.to === s && m.tick === T){ starved = false; break; }
          }
          if (starved){
            let allPast = true;
            for (let p = 0; p < N; p++){
              if (p === s) continue;
              if (sentUpTo[p] < T){ allPast = false; break; }
            }
            if (allPast) stuck[s] = true;   // долу-горе единно откриване
          }
          break;                            // Пауза: чакай следващ рунд
        }
        for (let p = 0; p < N; p++)
          if (p !== s) boxes[s].delete(T + "," + p);
        w.stepTick(frame);
        applied[s].push(T + ":" + frame.join(","));
        // конвейер: стъпих T → пускам входа за T+D (готов е от "решението")
        const nx = T + D;
        if (nx < timeline.length && nx > sentUpTo[s]){
          for (let q = 0; q < N; q++){
            if (q === s) continue;
            if (lostSet.has(s + ">" + q + "@" + nx)) continue;  // ЗАГУБА
            inflight.push({ due: rounds + lagOf(s, q), to: q,
                            tick: nx, from: s });
          }
          sentUpTo[s] = nx;
        }
        steps++;
        progressed = true;
        const lead = w.tick - Math.min(...worlds.map(x => x.tick));
        if (lead > maxLead) maxLead = lead;
      }
    }
    if (!progressed){
      let live = 0;
      for (let i = 0; i < N; i++)
        if (worlds[i].state === "play" && !stuck[i]) live++;
      if (!live) break;
      if (inflight.length === 0){           // каналите изсъхнаха
        for (let i = 0; i < N; i++)
          if (worlds[i].state === "play") stuck[i] = true;
        break;
      }
    }
  }

  // -------- проверки ------------------------------------------------------
  let prefixBad = -1, tailNote = "";
  {
    const ref = applied[0];
    for (let i = 1; i < N; i++){
      const len = Math.min(ref.length, applied[i].length);
      for (let t = 0; t < len; t++){
        if (ref[t] !== applied[i][t]){ prefixBad = t; break; }
      }
      if (prefixBad < 0 && applied[i].length > len) tailNote = "prefix-разлика";
    }
  }
  const allStalled = stuck.every(Boolean);
  const endedCleanly = worlds.every(w => w.state !== "play") && !stuck.some(Boolean);
  console.log(`${label}: N=${N} tickове=${worlds.map(w => w.tick).join("/")} ` +
              `prefixBad=${prefixBad} maxLead=${maxLead} ` +
              (allStalled ? "ОБЩ СТАЛ" : endedCleanly ? "ДОКРАЙ без дивергенция"
                       : "НЕЗАВЪРШЕН"));
  let fail = false;
  if (prefixBad >= 0){ console.log("  FAIL: разминаване в приложените рамки @" + prefixBad); fail = true; }
  if (expectStall && !allStalled){ console.log("  FAIL: загубата не доведе до общ стал"); fail = true; }
  if (!expectStall && !endedCleanly){ console.log("  FAIL: не доигра / заседна без причина"); fail = true; }
  if (spike && maxLead === 0){ console.log("  FAIL: spike-ът не раздвижи темпите"); fail = true; }
  return !fail;
}

console.log("=== loopback lockstep: асинхронни sender-driven сесии, D=3 ===");
let fails = 0;
if (!scenario("A:2P чист 1-hop", 7, 2)) fails++;
if (!scenario("B:2P 4-hop lag", 7, 2, { lagBase: 4 })) fails++;
if (!scenario("C:2P SPIKE 30-рунда (еднопосочен)", 7, 2,
              { lagBase: 1, spike: { from: 0, to: 1, add: 29 } })) fails++;
if (!scenario("D:4P async", 7, 4, { lagBase: 2 })) fails++;
if (!scenario("E:8P async SPIKE", 13, 8,
              { lagBase: 2, spike: { from: 5, to: 2, add: 20 } })) fails++;
if (!scenario("F:2P ЗАГУБА 3 кадъра → общ стал", 7, 2,
              { lagBase: 1, drops: [0, 1, 500, 1, 0, 501, 0, 1, 900],
                expectStall: true })) fails++;
if (!scenario("G:16P async", 21, 16, { lagBase: 2 })) fails++;

console.log(fails === 0
  ? "PASS ГАТЕЛ 3: 0 дивергенции при асинхронен lockstep N ∈ {2,4,8,16}; " +
    "lag/spike/загуби обработени; при загуба — общ чист стал"
  : `FAIL ГАТЕЛ 3: ${fails} сценария с проблем`);
process.exitCode = fails ? 1 : 0;
// забележка за Phase 2: при реална мрежа "общ стал" епауза с UI; връщането
// към игра става с resync (пълв държавен снимка от хоста) или аборт на мача.
