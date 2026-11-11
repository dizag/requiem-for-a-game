/* _v9-work/probe-arch.js — ГАТЕЛ за G5 (ARCH_MAX, 2026-11-07).
   Доказва кой е вярният прочит на „релето самоизтрива огледа при 4+ стаи":
   глобалният ARCH е НАБЛЮДАТЕЛЕН пръстен (само /debug го чете), затворен
   на ARCH_MAX=3 стаи. Протоколът НЕ го пипа:
   - resume/catchup строят света от пер-стая r.arch, който умира с стаята;
   - отказът на мъртъв код е от `ended` (до 64 кода), не от ARCH.
   Ако някой рефакторинг върже отказа за капацитета на ARCH, това пада тук:
   A) 4 незастанали стаи -> всички избърсват, в архива остават ПОСЛЕДНИТЕ
      3 (най-старият е изтласкан — пръстенът работи);
   B) join към ПЪРВАТА (изтласкана от архива) стая в прозореца отказва
      честно — доказва, че капацитетът на огледа не е капацитет на отказа;
      мълчание или мълчалив нов свят са ЧЕРВЕНО (това е точно дефектът,
      който G4 заличи);
   C) create със същия код ПРАВИ нова стая — отказът е само за join/resume.
   Собствено реле на :8802. Пускане (cwd = проектната директория):
   node _v9-work/probe-arch.js */
"use strict";
process.env.PAC_ENDED_MS = "60000";   // константите се четат при require-а
process.env.PAC_ARCH = "3";           // зондирa пръстена, не стойността:
                                      // капачетата са env-ове (default 100)
const { WebSocket } = require("ws");
const { startServer } = require("../net-server.js");
const PORT = 8802;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const dbg = async () =>
  await (await fetch("http://127.0.0.1:" + PORT + "/debug")).json();
async function main() {
  const srv = await startServer(PORT);
  await sleep(250);
  // A: 4 стаи (> ARCH_MAX=3), всяка се закрива от единственото ѝ напускане
  const CODES = ["G5A", "G5B", "G5C", "G5D"];
  for (const code of CODES) {
    const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    await new Promise((r) => ws.on("open", r));
    ws.send(JSON.stringify({ t: "create", room: code, seed: 555, N: 2 }));
    await sleep(250);
    ws.close();
    await sleep(350);   // незастанала стая: close -> allGone -> wipe веднага
  }
  await sleep(400);
  const d1 = await dbg();
  const live = (d1.стаи || []).map((r) => r.стая);
  const arch = (d1.архив || []).map((a) => a.стая);
  console.log("стаи: [" + live + "] · архив: [" + arch + "]");
  if (live.length) failures.push("A: стаите не избърсаха: [" + live + "]");
  if (arch.join(",") !== "G5B,G5C,G5D")
    failures.push("A: архив = [" + arch + "], очаквахме пръстен " +
      "[G5B,G5C,G5D] — G5A трябваше да е изтласкан от ARCH_MAX=3");
  else console.log("A ПРАВ: пръстенът изтласка най-старата — дотук " +
    "огледът е с капацитет, въпросът е дали отказът оцелява без записа ѝ");

  // B: join към G5A — ВЕЧЕ ГО НЯМА в архива, но е в `ended`. Отказът ТРЯБВА
  // да дойде: доказва, че наблюдателният капацитет не държи протокола.
  const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
  await new Promise((r) => ws.on("open", r));
  const got = await new Promise((r) => {
    ws.on("message", (b) => { const m = JSON.parse(b.toString());
      if (m.t === "C") r(m); });
    setTimeout(() => r(null), 3000);
    ws.send(JSON.stringify({ t: "join", room: "G5A" }));
  });
  if (!got) failures.push("B: join към мъртъв код замълча — нито отказ, " +
    "нито бундъл: отказът трябва да е явен (без кърпи)");
  else if (!got.refused)
    failures.push("B: join към мъртъв код получи БУНДЪЛ (кърпа): " +
      JSON.stringify(got).slice(0, 160));
  else console.log("B ПРАВ: отказ въпреки изтласкания архив — „" +
    got.refused + "“");
  ws.close();
  await sleep(250);
  const d2 = await dbg();
  if ((d2.стаи || []).some((r) => r.стая === "G5A"))
    failures.push("B: мълчалив НОВ свят по мъртъв код (G5A е жива отново " +
      "след join) — точно дефектът от G4");

  // C: create със същия код = нова стая (отказът не бива да гори CREATE-а)
  const ws2 = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
  await new Promise((r) => ws2.on("open", r));
  ws2.send(JSON.stringify({ t: "create", room: "G5A", seed: 999, N: 2 }));
  await sleep(500);
  const d3 = await dbg();
  const revived = (d3.стаи || []).find((r) => r.стая === "G5A");
  if (!revived) failures.push("C: create по освободения код G5A не сработи");
  else if (revived.seed !== 999)
    failures.push("C: новата стая е с чужд seed " + revived.seed);
  else console.log("C ПРАВ: create по същия код вдига НОВА стая (seed 999)");
  ws2.close();

  console.log("\n" + (failures.length ? "PROBE FAIL — " + failures.join(" · ")
    : "PROBE PASS — огледът е пръстен с капацитет 3, отказът е върху ended " +
      "(64) и не зависи от него"));
  srv && srv.close();
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.log("PROBE FAIL (изключение): " +
  (e && e.stack || e)); process.exit(2); });
