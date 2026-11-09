// e2e-lobby-2tab.js — НЕЕКСПЛОАТИРАНОТО от HANDOFF-lobby-plan: ръчен тест с
// ДВА ТАБА на живо през новия лоби-UI, < 25 s прозорец, един seed.
// Първо: PAC_PORT=8790 node net-server.js (чист релей). После през
// Playwright: browser_run_code_unsafe(filename=този файл).
async (page) => {
  const URL = "http://127.0.0.1:8790/pacman-scroll-maze.html";
  const out = { notes: [], times: {} };
  const t0 = Date.now();
  const vis = () => {
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
  };

  // два отделни контекста = два прозореца; fallback: две таба в един
  let A, B, ctxs = [];
  try {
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
  } catch (e) {
    out.notes.push("няма контексти: " + e.message);
    A = page; B = await page.context().newPage();
  }
  await A.goto(URL, { waitUntil: "domcontentloaded" });
  await B.goto(URL, { waitUntil: "domcontentloaded" });

  // ---------- ФАЗА 1: истинският UI-път (модал → МРЕЖА → списък) ----------
  await A.waitForSelector('#menu.show [data-x="rooms"]', { timeout: 10000 });
  await A.fill('#menuNick', 'ALICE');
  await A.click('[data-x="rooms"]');
  await A.waitForSelector('[data-x="create"]', { timeout: 10000 });
  await A.click('[data-x="create"]');                 // ALICE създава стаята
  out.times.createClick = Date.now() - t0;

  await B.waitForSelector('[data-x="rooms"]', { timeout: 10000 });
  await B.fill('#menuNick', 'BOB');
  await B.click('[data-x="rooms"]');
  let seen = false;
  for (let i = 0; i < 56; i++) {                      // до 14 s: чакаме реда
    if (await B.$('[data-code="ALICEМАЗЕ"]')) { seen = true; break; }
    await B.waitForTimeout(250);
  }
  out.times.roomVisibleToB = Date.now() - t0;
  if (!seen) {
    out.notes.push("Б НИКОГА не видя стаята в списъка");
    out.списъкБ = await B.evaluate(() => document.getElementById("menu").innerText.slice(0, 300));
    for (const c of ctxs) await c.close();
    return JSON.stringify(out, null, 1);
  }
  await B.click('[data-code="ALICEМАЗЕ"]', { timeout: 4000 });
  out.times.joinClick = Date.now() - t0;

  // изчакваме И ДВАТА да са в play (стаята е пълна → доStart веднага)
  let play = false;
  for (let i = 0; i < 60; i++) {
    await B.waitForTimeout(250);
    const sa = await A.evaluate(() => window.__PAC.net.stat());
    const sb = await B.evaluate(() => window.__PAC.net.stat());
    if (sa && sb && sa.state === "play" && sb.state === "play" && sa.tick > 0 && sb.tick > 0) {
      play = true; break;
    }
  }
  out.times.playAt = Date.now() - t0;
  out.под25s = (Date.now() - t0) < 25000;
  if (!play) {
    out.notes.push("НЯМА СТАРТ < 15 s след двете клика");
    out.статусА = await A.evaluate(() => document.getElementById("netstat").textContent);
    out.статусБ = await B.evaluate(() => document.getElementById("netstat").textContent);
    for (const c of ctxs) await c.close();
    return JSON.stringify(out, null, 1);
  }

  // един seed: и двата таба са готови — четем статусите СЕГА, преди играта
  // да ги презапише (таба 2 може да е на пауза и да изостане)
  out.статусА = await A.evaluate(() => document.getElementById("netstat").textContent);
  out.статусБ = await B.evaluate(() => document.getElementById("netstat").textContent);
  out.готовиВеднага = {
    A: await A.evaluate(() => window.__PAC.net.stat()),
    B: await B.evaluate(() => window.__PAC.net.stat())
  };

  // ---------- ФАЗА 2: 16 s игра с кормилло + мостри ownH по общи тикове ----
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
    if (pa && pa.dead) { dead = { таб: "А", на: i, проба: pa }; break; }
    if (pb && pb.dead) { dead = { таб: "Б", на: i, проба: pb }; break; }
  }
  const общи = [...hA.keys()].filter(t => hB.has(t));
  const грешни = общи.filter(t => hA.get(t) !== hB.get(t));
  out.край = {
    тикове: { A: (await A.evaluate(() => window.__PAC.net.stat()))?.tick,
              B: (await B.evaluate(() => window.__PAC.net.stat()))?.tick },
    общиТикове: общи.length,
    дивергенции: грешни.length,
    първаДивергенция: грешни.length ? грешни[0] : null,
    мъртъв: dead,
    статусКрайА: await A.evaluate(() => document.getElementById("netstat").textContent),
    статусКрайБ: await B.evaluate(() => document.getElementById("netstat").textContent)
  };
  for (const c of ctxs) await c.close();
  return JSON.stringify(out, null, 1);
}
