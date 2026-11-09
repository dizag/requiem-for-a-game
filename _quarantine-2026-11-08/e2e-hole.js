// E2E гърло за Фаза 2.4 — два истински браузъра, симетричен черен проход.
// Зарежда се от Playwright MCP (browser_run_code_unsafe, filename=този файл).
// Доказва: (1) по време на дупката и двете страни спират (общ стал, не
// превъртане на сляпо); (2) след дупката играта подновява сама; (3) при
// еднакъв тик хашовете съвпадат; (4) никой не умира при жив канал.
async (page) => {
  const URL = "http://127.0.0.1:8766/pacman-scroll-maze.html";
  const ROOM = "E2E-H" + Math.floor(Math.random() * 1e5);
  const b = page.context().browser();
  const ctxA = await b.newContext();
  const ctxE = await b.newContext();

  // Инициализиращ скрипт: прегръщаме WebSocket-а, за да изхвърляме по сигнал
  // ВСИЧКИ изходящи кадри (дупката е симетрична, защото и двете страницы
  // правят същото), и неутрализираме visibility throttling-а, та да замерим
  // мрежата, а не фоновия режим.
  const HOOK = () => {
    window.__drop = false;
    window.__dropped = 0;
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
    const Real = window.WebSocket;
    function Wrapped(url, proto) {
      const ws = proto === undefined ? new Real(url) : new Real(url, proto);
      const orig = ws.send.bind(ws);
      ws.send = (d) => {
        if (window.__drop) { window.__dropped++; return; }
        return orig(d);
      };
      return ws;
    }
    window.WebSocket = Wrapped;
  };
  await ctxA.addInitScript(HOOK);
  await ctxE.addInitScript(HOOK);

  const A = await ctxA.newPage();
  const E = await ctxE.newPage();
  await A.goto(URL);
  await E.goto(URL);
  await A.evaluate((r) => window.__PAC.net.open(r), ROOM);
  await E.evaluate((r) => window.__PAC.net.open(r), ROOM);
  await A.waitForTimeout(2000);            // handshake и първите общи тикове

  const stat = async (p) => p.evaluate(() => window.__PAC.net.stat());
  const setDrop = async (v) => {
    await A.evaluate((x) => { window.__drop = x; }, v);
    await E.evaluate((x) => { window.__drop = x; }, v);
  };

  const samples = [];
  const T0 = Date.now();
  let holeTo = null, resumedAt = null, beforeHole = null, mismatch = null;

  // 40 проби по 250 ms. Дупка от проба 8 до проба 19 (3 s черен проход).
  for (let i = 0; i < 40; i++) {
    if (i === 8) await setDrop(true);
    if (i === 19) { await setDrop(false); holeTo = Date.now() - T0; }
    await A.waitForTimeout(250);
    const [sa, se] = [await stat(A), await stat(E)];
    const t = Date.now() - T0;
    samples.push({ t, ta: sa.tick, te: se.tick, stall: sa.stall || se.stall,
                   dead: sa.dead || se.dead });
    if (i === 7) beforeHole = { ta: sa.tick, te: se.tick };
    if (i > 19 && sa.tick === se.tick && sa.hash !== se.hash && !mismatch)
      mismatch = { t, tick: sa.tick, ha: sa.hash, he: se.hash };
    if (holeTo !== null && resumedAt === null && beforeHole &&
        sa.tick > beforeHole.ta + 4 && se.tick > beforeHole.te + 4)
      resumedAt = t - holeTo;
  }

  const fin = { A: await stat(A), E: await stat(E) };
  const dropped = { A: await A.evaluate(() => window.__dropped),
                    E: await E.evaluate(() => window.__dropped) };

  const rate = (a, b, k) => (samples[b][k] - samples[a][k]) /
                            ((samples[b].t - samples[a].t) / 1000);
  const last = samples[samples.length - 1], atEnd = samples[19];
  let maxFrozen = 0, run = 0;
  for (let i = 20; i < samples.length; i++) {
    if (samples[i].ta === samples[i - 1].ta && samples[i].te === samples[i - 1].te) {
      run++; maxFrozen = Math.max(maxFrozen, run);
    } else run = 0;
  }
  const postStall = samples.slice(25).filter((x) => x.stall).length;
  await ctxA.close();
  await ctxE.close();

  return JSON.stringify({
    room: ROOM,
    дупка_ms: holeTo - (250 * 8),
    кадриИзхвърлени: dropped,
    тиковеПредиДупката: beforeHole,
    тиковеВКрая: { A: last.ta, E: last.te },
    напредъкСледДупката: { A: last.ta - atEnd.ta, E: last.te - atEnd.te },
    подновяванеСледДупката_ms: resumedAt,
    скоростПредиДупката: +(rate(1, 7, "ta")).toFixed(2),
    скоростВъзстановяване: +(rate(19, 24, "ta")).toFixed(2),
    скоростОпашка: +(rate(25, 39, "ta")).toFixed(2),
    сталПробиВОпашката: postStall,
    максЗамразяванеСледДупката: maxFrozen,
    мъртъв: fin.A.dead || fin.E.dead,
    състояние: [fin.A.state, fin.E.state],
    разминаване: mismatch,
    краенХаш: [fin.A.hash, fin.E.hash],
  }, null, 1)
}
