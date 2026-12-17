#!/usr/bin/env node
// analyze.cjs — the network log's report: node tools/netlog/analyze.cjs
// <netlog.jsonl> [netlog-client-*.json ...] [--json]. Per seat: the numbers,
// the evidence for each suspect, the verdict, and what LAG_CUT / D would
// have changed (verdict.cjs). The relay writes the JSONL with PAC_NETLOG; a
// page's __netlog.download() gives the client files.
"use strict";

const fs = require("fs");
const { analyze } = require("./verdict.cjs");

function readJsonl(path) {
  const out = [];
  for (const line of fs.readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch (e) { /* a torn last line */ }
  }
  return out;
}

function readClient(path) {
  const j = JSON.parse(fs.readFileSync(path, "utf8"));
  return Array.isArray(j.windows) ? j.windows : [];
}

const f = (x, u = "") => (x === null || x === undefined ? "—" : Math.round(x) + u);

function print(rep) {
  const L = [];
  L.push("LAG_CUT " + rep.relay.lagCutMs + " ms, D " + rep.relay.dly + " тика × " + rep.relay.tickMs + " ms");
  for (const s of rep.seats) {
    const n = s.n;
    L.push("");
    L.push("== стая " + s.room + ", седалка " + s.seat + (s.addr ? " (" + [s.addr.tr, s.addr.ip, s.addr.cc].filter(Boolean).join(", ") + ")" : ""));
    L.push("  cut: " + n.cuts + " (изоставане " + n.cutsLag + ", затворен сокет " + n.cutsClosed + ", в пауза " + n.cutsPaused +
           ") · епизоди изоставане ≥ 50 ms: " + n.lags + " · затваряния: " + n.drops);
    L.push("  сървър: " + n.secs + " s; gap p50(p95) " + f(n.gap95, " ms") + ", най-дълъг " + f(n.gapWorst, " ms") +
           "; late макс " + f(n.lateWorst, " ms") + "; изостава до " + n.behindWorst + " тика; праща " + f(n.sendTps50) + " тика/s");
    L.push("  RTT: p50 " + f(n.rtt50, " ms") + ", p95 " + f(n.rtt95, " ms") + " (" + n.rttN + (n.rttLost ? ", изгубени " + n.rttLost : "") + ")" +
           " · изходящ буфер: " + Math.round(n.bufShare * 100) + "% от секундите, макс " + n.bufWorst + " B");
    L.push("  клиент: " + n.cliN + " прозореца" + (n.cliLeftOut ? " (+" + n.cliLeftOut + " cut/пауза, пропуснати)" : "") + "; " + f(n.cliTps50) + " тика/s; бавен-без-чакане " + Math.round(n.slowFreeShare * 100) +
           "%; кадри>250ms " + Math.round(n.d250Share * 100) + "%; long tasks " + (n.ltKnown ? Math.round(n.ltShare * 100) + "%" : "—") +
           "; скрит " + Math.round(n.hidShare * 100) + "%");
    for (const [k, name] of [["up", "мрежа нагоре"], ["down", "мрежа надолу"], ["client", "клиент"], ["settings", "настройки"]])
      L.push("  " + (s.ev[k].length ? "✔ " : "· ") + name + ": " + (s.ev[k].join("; ") || "—"));
    const wl = Object.entries(s.whatIf.lagCut).map(([k, v]) => (k / 1000) + "s→" + v.cuts + (v.unknown ? " (" + v.unknown + " неизв.)" : "")).join("  ");
    L.push("  what-if LAG_CUT (колко епизода щяха да са cut; cut без връщане се брои за cut): " + wl);
    const wd = Object.entries(s.whatIf.dly).map(([k, v]) => "D" + k + "→" + (v === null ? "—" : Math.round(v * 100) + "%")).join("  ");
    L.push("  what-if D (дял закъснели > D×" + rep.relay.tickMs + " ms, по " + s.whatIf.basis + "): " + wd);
    if (s.missing.length) L.push("  липсва: " + s.missing.join("; "));
    L.push("  ПРИСЪДА: " + s.verdict);
  }
  return L.join("\n");
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const files = args.filter((a) => a !== "--json");
  if (!files.length) { console.error("употреба: node tools/netlog/analyze.cjs netlog.jsonl [netlog-client-*.json] [--json]"); process.exit(2); }
  const lines = readJsonl(files[0]);
  const clients = files.slice(1).flatMap(readClient);
  const rep = analyze(lines, clients);
  if (json) { for (const s of rep.seats) delete s.n.lates; console.log(JSON.stringify(rep, null, 1)); }
  else console.log(print(rep));
}

module.exports = { print, readJsonl };
