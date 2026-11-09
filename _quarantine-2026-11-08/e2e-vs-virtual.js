// e2e-vs-virtual.js — браузър срещу виртуален клиент (без достъп до fs).
// Пускане: първо virtual клиентът (заема едното място в стаята):
//   node virtual-client.js --room=CROSS2 --n=2 --vc=1 --seed=424242 --secs=70 \
//        --wait=55 --dump=vc-cross2.json --steer=0:6,250,4,220:600
// после това през Playwright: browser_run_code_unsafe(filename=този файл).
// Връща хашовете на браузъра по тикове + последните позиции; сравнението със
// записа на виртуалния клиента го правя после (там нямам достъп до диске).
async (page) => {
  const URL = "http://127.0.0.1:8766/pacman-scroll-maze.html";
  const ROOM = "CROSS3";
  const out = { стая: ROOM, старт: null, проби: 0, мъртъв: null,
                пробиПоз: [], hist: [], бележки: [] };

  // един чист контекст; ако няма браузър с контексти, свирам на готовата страница
  let P = page, ctx = null;
  try {
    const br = page.context().browser();
    if (br) { ctx = await br.newContext({}); await ctx.addInitScript(() => {
        Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
        Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
      });
      P = await ctx.newPage();
    }
  } catch (e) { out.бележки.push("нов контекст не стана: " + e.message); }

  await P.goto(URL);
  await P.evaluate(() => {
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
  });
  await P.evaluate(r => window.__PAC.net.open(r), ROOM);

  const probe = () => P.evaluate(() => {
    const p = window.__PAC.net.probe();
    // MAP-ът има .entries, но обикновено МАСИВ тоже (.entries е метод на
    // Array!) — затова Array.from(array.entries()) удвоява нивата и ключът
    // става индекс, а не тик. Проверявам първо дали е масив.
    if (p && p.hist && !Array.isArray(p.hist) && p.hist.entries)
      p.hist = Array.from(p.hist.entries());
    return p;
  });

  // изчакваме виртуалният клиент да заеме второто място и играта да тръгне
  for (let i = 0; i < 110; i++) {
    await P.waitForTimeout(250);
    const p = await probe();
    if (p && p.tick > 0) { out.старт = (i * 250) + "ms"; break; }
  }
  if (out.старт === null) {
    out.бележки.push("няма старт — браузърът е сам в стаята (virtual клиентът " +
      "не влезе или стаята беше заета); ето последната проба:");
    out.проба = await probe();
    if (ctx) await ctx.close();
    return JSON.stringify(out, null, 1);
  }

  const browserH = new Map();
  const addAll = (h) => { if (h) for (const [k, v] of h) browserH.set(k, v); };

  for (let i = 0; i < 80; i++) {
    if (i % 3 === 0) await P.evaluate(d => window.__PAC.net.tap(d), 1 + (i % 3));
    await P.waitForTimeout(250);
    const p = await probe();
    out.проби++;
    addAll(p.hist);
    out.пробиПоз.push([p.tick, +(p.x || 0).toFixed(2), +(p.y || 0).toFixed(2)]);
    if (p.dead) {
      out.мъртъв = { следПроба: i, тик: p.tick,
                     msg: await P.evaluate(() => document.getElementById("msg")
                         .textContent.slice(0, 70)) };
      break;
    }
  }
  await P.waitForTimeout(1200);
  const fin = await probe();
  addAll(fin.hist);
  out.край = { тик: fin.tick, х: fin.hash, мъртъв: fin.dead,
               поз: [+(fin.x || 0).toFixed(2), +(fin.y || 0).toFixed(2)] };
  out.hist = Array.from(browserH.entries());
  out.пробиПоз = out.пробиПоз.slice(-25);
  if (ctx) await ctx.close();
  return JSON.stringify(out, null, 1);
}
