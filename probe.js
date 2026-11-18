// probe.js — поглед към релето от терминала (без браузер).
// Употреба: node probe.js [CODE] [-n 40] [--drop IDX:БРОЙ]
//   node probe.js                  → оглед на всички стаи
//   node probe.js E2E-H12345       → само тази стая
//   node probe.js E2E-H12345 --drop 1:8  → пусни едностранна дупка към 1-вия
// Търси релето на PAC_PORT или 8766. /debug и /drop искат паролата на
// админа: PAC_ADMIN_PASS=… node probe.js (праща я като Basic auth).
"use strict";
const PORT = Number(process.env.PAC_PORT || 8766);
const PASS = process.env.PAC_ADMIN_PASS || "";
const HEADERS = PASS ? { Authorization: "Basic " +
  Buffer.from("admin:" + PASS, "utf8").toString("base64") } : {};
const args = process.argv.slice(2);
const room = args.find((a) => !a.startsWith("-"));
let n = 40;
const ni = args.indexOf("-n");
if (ni >= 0) n = Number(args[ni + 1]) || 40;
const di = args.indexOf("--drop");

async function get(path) {
  const r = await fetch("http://127.0.0.1:" + PORT + path, { headers: HEADERS });
  if (r.status === 401) throw new Error("HTTP 401 — нужна е PAC_ADMIN_PASS (или релето е без парола)");
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

(async () => {
  try {
    if (di >= 0) {
      const [to, cnt] = args[di + 1].split(":");
      const d = await get("/drop?room=" + encodeURIComponent(room || "DEFAULT") +
                          "&to=" + to + "&n=" + (cnt || 0));
      console.log("дупка → " + JSON.stringify(d));
    }
    const d = await get("/debug?room=" + encodeURIComponent(room || "") +
                        "&n=" + n);
    for (const r of d.стаи || []) {
      console.log("\n== " + r.стая + " seed=" + r.seed + " N=" + r.N +
                  " дупка=" + JSON.stringify(r.дупка));
      for (const p of r.играчи)
        console.log("   играч " + p.idx + ": приети=" + p.приети +
                    " препратени=" + p.препратени +
                    " изхв.към него=" + p.изхвърлени_за_него +
                    (p.готов ? "" : " (затворен)"));
      for (const k of (r.последниКадри || []).slice(-14))
        console.log("   #" + k.q + " " + k.t + " от" + k.от +
                    "→" + JSON.stringify(k.към) + " tk=" + (k.tk === undefined ? "-" : k.tk));
    }
    for (const r of d.архив || [])
      console.log("\n-- архив " + r.стая + ": " + r.кадри.length + " кадъра, последни: " +
                  JSON.stringify(r.кадри.slice(-6)));
    if (!(d.стаи || []).length && !(d.архив || []).length)
      console.log("празно: няма активни стаи (релето е на " + PORT + ")");
  } catch (e) {
    console.log("няма реле на порт " + PORT + ": " + e.message +
                " — пусни `node net-server.js`");
    process.exit(1);
  }
})();
