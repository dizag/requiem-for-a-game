// e2e-one-sided.js — E2E с ЕДНОСТРАННА дупка + управление и четене отвън.
// Зарежда се от Playwright MCP: browser_run_code_unsafe(filename=този файл).
// Доказва три неща наведнъж:
//   1) управлявам Пак-ман от харнеса (tap → ls.press → мрежов вход);
//   2) чета позиции/мрежа от двете страни И от релето (/debug);
//   3) при ЕДНОСТРАННА загуба (релето спира кадрите само към единия) играта
//      спира и от двете страни и подновява сама, без тихо разминаване.
// Едностранната дупка я пущам с GET /drop?room=..&to=idx&n=БРОЙ — т.е. седи
// в релето, а не в браузъра, така че не променя timings-а на клиентите.
async (page) => {
  const PORT = 8766;
  const URL = "http://127.0.0.1:" + PORT + "/pacman-scroll-maze.html";
  const ROOM = "OS-" + Math.floor(Math.random() * 1e5);
  const b = page.context().browser();
  const ctxA = await b.newContext();
  const ctxE = await b.newContext();

  // Фоновите табове не трябва да забавят симулацията — замерваме мрежата.
  const HOOK = () => {
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
  };
  await ctxA.addInitScript(HOOK);
  await ctxE.addInitScript(HOOK);

  const A = await ctxA.newPage();
  const E = await ctxE.newPage();
  await A.goto(URL);
  await E.goto(URL);
  await A.evaluate((r) => window.__PAC.net.open(r), ROOM);
  await E.evaluate((r) => window.__PAC.net.open(r), ROOM);
  await A.waitForTimeout(2200);

  const probe = async (p) => p.evaluate(() => window.__PAC.net.probe());
  const relay = async () => {
    const r = await page.request.get("http://127.0.0.1:" + PORT + "/debug?room=" + ROOM + "&n=6");
    return r.ok() ? await r.json() : { грешка: r.status() };
  };

  const s = [];
  const T0 = Date.now();
  let holeOn = null, holeOff = null, mismatch = null, steerAt = null;

  // 34 проби по 250 ms: 0-7 чисто | 8-15 дупка само към играч 1 | 16-33 чисто,
  // като от проба 18 натискам завой само в A (асиметричен вход).
  for (let i = 0; i < 34; i++) {
    if (i === 8) {
      await page.request.get("http://127.0.0.1:" + PORT + "/drop?room=" + ROOM + "&to=1&n=400");
      holeOn = Date.now() - T0;
    }
    if (i === 16) {
      await page.request.get("http://127.0.0.1:" + PORT + "/drop?room=" + ROOM + "&to=1&n=0");
      holeOff = Date.now() - T0;
    }
    await A.waitForTimeout(250);
    if (i >= 18 && i % 2 === 0) {
      const dir = (i / 2) % 4;
      await A.evaluate((d) => window.__PAC.net.tap(d), dir);
      if (steerAt === null) steerAt = i;
    }
    const [pa, pe] = [await probe(A), await probe(E)];
    if (pa.hist && pe.hist) {                    // реална проверка: ЕДНАКВИ тикове
      const mb = new Map(pa.hist), me = new Map(pe.hist);
      for (const [k, v] of mb) if (me.has(k) && me.get(k) !== v && !mismatch)
        mismatch = { t: s.length, tick: k, ha: v, he: me.get(k) };
    }
    s.push({ t: Date.now() - T0, ta: pa.tick, te: pe.tick,
             xa: pa.x, ya: pa.y, xe: pe.x, ye: pe.y,
             ha: pa.hash, he: pe.hash, sa: pa.stall, se: pe.stall,
             ga: pa.got, da: pa.dropN });
    if (pa.tick === pe.tick && pa.hash !== pe.hash && !mismatch)
      mismatch = { t: s.length, tick: pa.tick, ha: pa.hash, he: pe.hash };
  }

  const fin = { A: await probe(A), E: await probe(E) };
  const rel = await relay();
  await ctxA.close();
  await ctxE.close();

  const rate = (a, z, k) => (s[z][k] - s[a][k]) / ((s[z].t - s[a].t) / 1000);
  const last = s[33], atOff = s[16], atOn = s[8];
  return JSON.stringify({
    стая: ROOM,
    дупка_само_към_1: { включена_в: holeOn, изключена_в: holeOff },
    тикове: { преди: [atOn.ta, atOn.te], в_края_на_дупката: [atOff.ta, atOff.te],
              финал: [last.ta, last.te] },
    скоростПреди: +(rate(1, 7, "ta")).toFixed(2),
    скоростВътреВДупката: +(rate(8, 15, "ta")).toFixed(2),
    скоростСледДупката: +(rate(20, 33, "ta")).toFixed(2),
    сталПробиСледДупката: s.slice(20).filter((x) => x.sa || x.se).length,
    приеманиКадри_А: { начало: s[7].ga, финал: last.ga },
    позицииФинал: { А: [last.xa, last.ya], Е: [last.xe, last.ye] },
    разминатиеНаРавенТик: mismatch,
    краенХаш: [last.ha, last.he],
    kraenTik: [last.ta, last.te],
    релето: rel,
  }, null, 1)
}