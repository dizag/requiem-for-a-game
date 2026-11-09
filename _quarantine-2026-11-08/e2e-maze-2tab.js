// e2e-maze-2tab.js — ДВА таба с фиксирана карта през http
// (реалният път: синхр. XHR fetch на mazes/<файл>.txt + общ релей).
// Първо: PAC_PORT=8791 node net-server.js (свой релей, НЕ 8766!). После
// през Playwright: browser_run_code_unsafe(filename=e2e-maze-2tab.js)
// с пълния път. MAZE/DIM понастоящем сочат weave-50x70/50x70; за
// оригиналния pacman гейт ги върни на "pacman"/"28x31".
// ПРОВЕРЕНО 6 ное 2026 с weave: феч и от двата таба, еднакъв mapId
// (50x70:2603142424), 66 общи тика, 0 дивергенции.
// Проверки: и в двата таба картата е с ЕДНАКЪВ хаш (доказателство,
// че fetch-ът е минал и файлът е един и същ); после 16 s игра с кормило и
// сравнение на tickHash по ОБЩИ тикове — 0 дивергенции = синхрон.
async (page) => {
  const MAZE = "weave-50x70";          // или "pacman" — оригиналният гейт
  const DIM = "50x70";                 // очакван размер за фазата 0
  const URL = "http://127.0.0.1:8791/pacman-scroll-maze.html?maze=" + MAZE;
  const ROOM = "MAZE" + (Date.now() % 100000);
  const out = { стая: ROOM, дивергенции: null, бележки: [] };

  const vis = () => {
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
  };
  let A, B, ctxs = [];
  const br = page.context().browser();
  if (br) {
    const c1 = await br.newContext({}); const c2 = await br.newContext({});
    ctxs = [c1, c2];
    for (const c of ctxs) await c.addInitScript(`(${vis.toString()})()`);
    A = await c1.newPage(); B = await c2.newPage();
  } else {
    A = page; B = await page.context().newPage();
    await A.evaluate(vis); await B.evaluate(vis);
  }

  await A.goto(URL, { waitUntil: "domcontentloaded" });
  await B.goto(URL, { waitUntil: "domcontentloaded" });

  // ------- фаза 0: картата заредена и ЕДНАКВА у двата таба -------
  out.картаА = await A.evaluate(() => window.__PAC.maze());
  out.картаБ = await B.evaluate(() => window.__PAC.maze());
  out.статусНачаленА = await A.evaluate(() => document.getElementById("netstat")?.textContent || "");
  if (out.картаА !== out.картаБ || !out.картаА.startsWith(DIM + ":")) {
    out.бележки.push("КАРТИТЕ СЕ РАЗЛИЧАВАТ или не са " + DIM + " — fetch/линк е счупен");
    if (ctxs.length) for (const c of ctxs) await c.close();
    return JSON.stringify(out, null, 1);
  }

  // ------- фаза 1: двата таба влизат в една стая (join създава такъв) ----
  await A.evaluate(r => window.__PAC.net.open(r), ROOM);
  await B.evaluate(r => window.__PAC.net.open(r), ROOM);

  let play = false;
  for (let i = 0; i < 80; i++) {                    // до 20 s
    await B.waitForTimeout(250);
    const sa = await A.evaluate(() => window.__PAC.net.stat());
    const sb = await B.evaluate(() => window.__PAC.net.stat());
    if (sa && sb && sa.state === "play" && sb.state === "play" && sa.tick > 0 && sb.tick > 0) {
      play = true; break;
    }
    if (sa && sa.dead) { out.бележки.push("А мъртъв: " + (await A.evaluate(() => window.__PAC.net.stat()))); break; }
  }
  if (!play) {
    out.бележки.push("НЯМА СИНХРОНЕН СТАРТ и в двата таба");
    out.пробаА = await A.evaluate(() => window.__PAC.net.probe());
    out.пробаБ = await B.evaluate(() => window.__PAC.net.probe());
    if (ctxs.length) for (const c of ctxs) await c.close();
    return JSON.stringify(out, null, 1);
  }

  // ------- фаза 2: 16 s кормило + мостри hash по общи тикове -------
  const hA = new Map(), hB = new Map();
  let dead = null;
  for (let i = 0; i < 64; i++) {
    await A.evaluate(d => window.__PAC.net.tap(d), (i % 3) + 1);
    await B.evaluate(d => window.__PAC.net.tap(d), ((i + 1) % 3) + 1);
    await B.waitForTimeout(250);
    const pa = await A.evaluate(() => window.__PAC.net.probe());
    const pb = await B.evaluate(() => window.__PAC.net.probe());
    if (pa && pa.hist) for (const [t, h] of pa.hist) hA.set(t, h);
    if (pb && pb.hist) for (const [t, h] of pb.hist) hB.set(t, h);
    if (pa && pa.dead) { dead = { таб: "А", на: i }; break; }
    if (pb && pb.dead) { dead = { таб: "Б", на: i }; break; }
  }
  const общи = [...hA.keys()].filter(t => hB.has(t));
  const грешни = общи.filter(t => hA.get(t) !== hB.get(t));
  out.край = {
    стат: await A.evaluate(() => window.__PAC.net.stat()),
    стикБ: (await B.evaluate(() => window.__PAC.net.stat()))?.tick,
    общиТикове: общи.length,
    дивергенции: грешни.length,
    първаДивергенция: грешни.length ? грешни[0] : null,
    мъртъв: dead,
    статусКрайА: await A.evaluate(() => document.getElementById("netstat")?.textContent || ""),
    статусКрайБ: await B.evaluate(() => document.getElementById("netstat")?.textContent || "")
  };
  for (const c of ctxs) await c.close();
  return JSON.stringify(out, null, 1);
}
